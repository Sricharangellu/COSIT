import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GmailLimitError, decryptToken, getAccessToken, getMessageMeta, getMessageText, listMessageIds, type GmailMessageMeta } from "@/lib/gmail";
import { codeOf } from "@/lib/log";
import { maybe, must } from "@/lib/query";
import {
  buildQuery,
  chunk,
  messageToActivity,
  type ContactEmail,
  type EmailActivity,
} from "@/lib/gmail-parse";
import { collectSenders, findRecruiters, mayOpen, type SavedCompany, type SavedContact, type Suggestion } from "@/lib/recruiters";

/**
 * One press of the button reads about this many emails, and starts no further batch after MAX_MS.
 * Google allows each person 6,000 units a minute. Reading an email costs 20 and a page of a search 5, so this leaves
 * a third for searches. A scan for suggestions costs as much: both within a minute reach the limit (GmailLimitError).
 */
const MAX_READS = 200;
const MAX_MS = 20_000;
/** Emails read at the same time, and saved before the next ones. */
const BATCH = 20;
const IDS_PER_LOOKUP = 100;
const FIRST_SYNC_DAYS = 90;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ADDRESSES_PER_QUERY = 20;
const SUGGESTION_SCAN = 200;
/** Emails opened to find a signature: at most this many, and per person. With the scan this stays below Google's limit. */
const MAX_TEXTS = 60;
const TEXTS_EACH = 2;

/** Our own database refused to save, so the message must not blame Gmail. */
export class SaveError extends Error {
  override name = "SaveError";
  readonly code: string;
  constructor(error: unknown) {
    const code = codeOf(error);
    super(`Could not save (${code})`);
    this.code = code;
  }
}

export type GmailConnection = { google_email: string; refresh_token_enc: string; last_synced_at: string | null };

export async function loadConnection(supabase: SupabaseClient, userId: string) {
  const result = await supabase
    .from("gmail_connections")
    .select("google_email, refresh_token_enc, last_synced_at")
    .eq("user_id", userId)
    .maybeSingle<GmailConnection>();
  return maybe(result);
}

export async function accessTokenFor(conn: GmailConnection) {
  return getAccessToken(decryptToken(conn.refresh_token_enc));
}

async function fetchMetas(accessToken: string, ids: string[]): Promise<GmailMessageMeta[]> {
  const out: GmailMessageMeta[] = [];
  for (const batch of chunk(ids, BATCH)) out.push(...(await Promise.all(batch.map((id) => getMessageMeta(accessToken, id)))));
  return out;
}

/** The ids of these messages that are not logged yet, or lost their contact when it was deleted, in the same order. */
async function notLogged(supabase: SupabaseClient, userId: string, ids: string[]): Promise<string[]> {
  const logged = new Set<string>();
  for (const batch of chunk(ids, IDS_PER_LOOKUP)) {
    const saved = await supabase.from("activities").select("external_id").eq("user_id", userId).not("contact_id", "is", null).in("external_id", batch.map((id) => `gmail:${id}`));
    for (const a of must<{ external_id: string }[]>(saved)) logged.add(a.external_id);
  }
  return ids.filter((id) => !logged.has(`gmail:${id}`));
}

export type SyncContact = ContactEmail & { gmail_read_at: string | null };

/**
 * Logs emails exchanged with the given contacts as activities, and saves for each contact up to when its emails are read
 * (gmail_read_at). Stops after MAX_READS or MAX_MS, or at Google's limit; the next call, a minute later, continues there.
 * `readUntil` is the time up to which everyone's emails are read, or null when some are left.
 */
export async function logEmailsFor(
  supabase: SupabaseClient,
  userId: string,
  conn: GmailConnection,
  accessToken: string,
  contacts: SyncContact[],
  startedAt: number,
): Promise<{ added: number; readUntil: number | null }> {
  const firstTime = startedAt - FIRST_SYNC_DAYS * DAY;
  // Emails can turn up a little late, so the last day is read again next time.
  const finished = startedAt - DAY;
  const deadline = Date.now() + MAX_MS;

  const byEmail = new Map<string, SyncContact>();
  const since = new Map<string, number>();
  for (const c of contacts) {
    const e = c.email.trim().toLowerCase();
    if (!e || e === conn.google_email) continue;
    if (!byEmail.has(e)) byEmail.set(e, c);
    since.set(e, Math.min(since.get(e) ?? Infinity, c.gmail_read_at ? Date.parse(c.gmail_read_at) : firstTime));
  }
  // Who waited longest comes first, after those a previous call stopped at within the last day.
  const turn = (start: number) => (start > finished ? 0 : start);
  const starts = [...new Set(since.values())].sort((a, b) => turn(a) - turn(b));
  const groups = starts.flatMap((start) =>
    chunk([...since.keys()].filter((e) => since.get(e) === start), ADDRESSES_PER_QUERY).map((addresses) => ({ start, addresses })),
  );

  let added = 0;
  let reads = 0;
  let oldest = finished;
  const enough = () => reads >= MAX_READS || Date.now() > deadline;
  try {
    for (const { start, addresses } of groups) {
      if (enough()) {
        // With very many contacts one call cannot search for all. Those an earlier press finished within the hour can wait.
        if (start > finished || start < finished - HOUR) return { added, readUntil: null };
        oldest = Math.min(oldest, start);
        continue;
      }
      const group = contacts.filter((c) => addresses.includes(c.email.trim().toLowerCase()));
      const seen = new Set<string>();
      let newest = 0;
      const readBatch = async (batch: string[]) => {
        const metas = await fetchMetas(accessToken, batch);
        added += await save(supabase, userId, metas.map((m) => messageToActivity(m, conn.google_email, byEmail)));
        reads += batch.length;
        for (const m of metas) {
          seen.add(m.id);
          newest = Math.max(newest, Number(m.internalDate) || 0);
        }
      };
      /**
       * Saves how far this group got, so that emails not worth logging are not read again. Gmail's order is no promise, so
       * it searches again up to there. A few emails it had not read are read now; with more, it tries half the time.
       */
      const keepPlace = async () => {
        // A second earlier, because another email can have the same time.
        for (let until = newest - 1000; until > start && Date.now() < deadline + MAX_MS; until = start + (until - start) / 2) {
          const found = await listMessageIds(accessToken, buildQuery(addresses, start / 1000, until / 1000 + 1), Infinity);
          const missed = await notLogged(supabase, userId, found.filter((id) => !seen.has(id)));
          if (missed.length > BATCH) continue;
          if (missed.length) await readBatch(missed);
          await markRead(supabase, userId, conn, group, until);
          return;
        }
      };

      // Oldest first, so that little is left before the place it gets to.
      const ids = (await listMessageIds(accessToken, buildQuery(addresses, start / 1000), Infinity)).reverse();
      const batches = chunk(await notLogged(supabase, userId, ids), BATCH);
      let done = 0;
      try {
        // One always, however slow the search was.
        while (done < batches.length && (done === 0 || !enough())) {
          await readBatch(batches[done++]!);
          // Halfway as well: after Google's limit is reached, this search would be refused.
          if (done * BATCH === MAX_READS / 2 && done < batches.length) await keepPlace();
        }
      } catch (e) {
        await keepPlace().catch(() => {}); // the first problem is the one to report
        throw e;
      }
      if (done < batches.length) {
        await keepPlace();
        return { added, readUntil: null };
      }
      if (!(await markRead(supabase, userId, conn, group, finished))) return { added, readUntil: null };
    }
    return { added, readUntil: oldest + DAY };
  } catch (e) {
    if (e instanceof GmailLimitError) return { added, readUntil: null };
    throw e;
  }
}

async function save(supabase: SupabaseClient, userId: string, activities: (EmailActivity | null)[]): Promise<number> {
  const rows = activities.filter((a) => a !== null).map((a) => ({ ...a, user_id: userId }));
  if (!rows.length) return 0;
  const { data, error } = await supabase
    .from("activities")
    .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true })
    .select("external_id");
  if (error) throw new SaveError(error);
  const added = new Set(data.map((a) => a.external_id as string));
  return added.size + (await linkAgain(supabase, userId, rows.filter((r) => !added.has(r.external_id))));
}

/** Emails that stayed with a company when their contact was deleted belong to the contact again. Returns how many. */
async function linkAgain(supabase: SupabaseClient, userId: string, rows: EmailActivity[]): Promise<number> {
  let linked = 0;
  for (const id of new Set(rows.map((r) => r.contact_id))) {
    const own = rows.filter((r) => r.contact_id === id);
    const last = own.map((r) => r.occurred_at).sort().at(-1)!;
    // The database does this for new entries only. First, because linked emails are not looked at again.
    const contact = await supabase.from("contacts").update({ last_contacted_at: last }).eq("id", id).or(`last_contacted_at.is.null,last_contacted_at.lt.${last}`);
    if (contact.error) throw new SaveError(contact.error);
    const { data, error } = await supabase
      .from("activities")
      .update({ contact_id: id })
      .eq("user_id", userId)
      .is("contact_id", null)
      .in("external_id", own.map((r) => r.external_id))
      .select("id");
    if (error) throw new SaveError(error);
    linked += data.length;
  }
  return linked;
}

/**
 * Only where the address is still the one that was read: someone may have changed it meanwhile. Returns false, and saves
 * nothing, when another mailbox was connected meanwhile.
 */
async function markRead(supabase: SupabaseClient, userId: string, conn: GmailConnection, group: SyncContact[], until: number): Promise<boolean> {
  if ((await loadConnection(supabase, userId))?.google_email !== conn.google_email) return false;
  const { error } = await supabase
    .from("contacts")
    .update({ gmail_read_at: new Date(until).toISOString() })
    .in("id", group.map((c) => c.id))
    .in("email", group.map((c) => c.email));
  if (error) throw new SaveError(error);
  return true;
}

/**
 * Checks the mail of a period (null: all time) for people who are not contacts yet. `more`: the period has emails older than those checked. Opens the text only of emails from company addresses or about jobs,
 * and keeps none of it.
 */
export async function contactSuggestions(conn: GmailConnection, contacts: SavedContact[], companies: SavedCompany[], period: { start: number; end: number } | null): Promise<{ found: Suggestion[]; more: boolean }> {
  const accessToken = await accessTokenFor(conn);
  // Whole seconds, a little wider than the period. The exact time of each email decides below.
  const dates = period ? `after:${Math.floor(period.start / 1000) - 1} before:${Math.ceil(period.end / 1000)} ` : "";
  const listed = await listMessageIds(accessToken, `${dates}-category:promotions -category:social -category:forums -in:chats`, SUGGESTION_SCAN + 1);
  const ids = listed.slice(0, SUGGESTION_SCAN);
  const metas = (await fetchMetas(accessToken, ids)).filter((m) => !period || (Number(m.internalDate) >= period.start && Number(m.internalDate) < period.end));
  const saved = new Set(contacts.map((c) => c.email?.trim().toLowerCase()));
  const senders = collectSenders(metas, conn.google_email).filter((s) => !saved.has(s.email));
  // First the newest email of everyone, then the one before. Whoever wrote about jobs goes first.
  const open = senders.filter(mayOpen).sort((a, b) => Number(b.aboutJobs) - Number(a.aboutJobs));
  const read = [...new Set(Array.from({ length: TEXTS_EACH }, (_, n) => open.flatMap((s) => s.readable.slice(n, n + 1))).flat())].slice(0, MAX_TEXTS);
  const texts = new Map<string, string>();
  for (const batch of chunk(read, BATCH)) for (const [id, text] of await Promise.all(batch.map(async (id) => [id, await getMessageText(accessToken, id)] as const))) texts.set(id, text);
  return { found: findRecruiters(senders, texts, contacts, companies), more: listed.length > ids.length };
}

/**
 * Keeps what a check found, one row per person. People of other periods stay until syncGmail() removes what is older than 90 days. The subject of the last email is only shown, not stored. Returns false, and stores nothing, when
 * another mailbox was connected during the check.
 */
export async function storeSuggestions(supabase: SupabaseClient, userId: string, conn: GmailConnection, found: Suggestion[]): Promise<boolean> {
  if ((await loadConnection(supabase, userId))?.google_email !== conn.google_email) return false;
  const processed_at = new Date().toISOString();
  // Always in the same order, so that two checks at once do not block each other.
  const sorted = [...found].sort((a, b) => (a.email < b.email ? -1 : 1));
  // What an earlier check read in someone's email is better than nothing found now.
  const fromSite = (s: Suggestion) => s.companySource === "known_domain" || s.companySource === "saved_company";
  const nothing = (s: Suggestion) => s.unread || (!s.exclusion && !s.title && (!s.company || fromSite(s)) && !s.phone);
  const batches = [false, true].flatMap((keepOld) => chunk(sorted.filter((s) => nothing(s) === keepOld), IDS_PER_LOOKUP).map((people) => ({ people, keepOld })));
  for (const { people, keepOld } of batches) {
    const rows = people.map((s) => ({
      user_id: userId,
      email: s.email,
      sender_name: s.senderName || null,
      kind: s.kind,
      exclusion_reason: s.exclusion,
      confidence: s.confidence,
      full_name: s.name,
      title: s.title,
      title_source: s.titleSource,
      company: s.company,
      company_source: s.companySource,
      phone: s.phone,
      processed_at,
    }));
    const { error } = await supabase.from("gmail_suggestions").upsert(rows, { onConflict: "user_id,email", ignoreDuplicates: keepOld });
    if (error) throw new SaveError(error);
    if (!keepOld) continue;
    // The older result stays, as one that this check saw, and gets the company that is known now.
    const seen = await supabase.from("gmail_suggestions").update({ processed_at }).eq("user_id", userId).in("email", people.map((s) => s.email));
    if (seen.error) throw new SaveError(seen.error);
    const known = people.filter((s) => s.company && fromSite(s));
    for (const s of new Map(known.map((s) => [`${s.companySource} ${s.company}`, s])).values()) {
      const emails = known.filter((k) => k.company === s.company && k.companySource === s.companySource).map((k) => k.email);
      const { error } = await supabase.from("gmail_suggestions").update({ company: s.company, company_source: s.companySource }).eq("user_id", userId).in("email", emails).is("company", null).is("exclusion_reason", null);
      if (error) throw new SaveError(error);
    }
  }
  return true;
}
