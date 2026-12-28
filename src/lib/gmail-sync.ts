import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken, getAccessToken, getMessageMeta, listMessageIds, type GmailMessageMeta } from "@/lib/gmail";
import { codeOf } from "@/lib/log";
import { maybe, must } from "@/lib/query";
import {
  buildQuery,
  chunk,
  messageToActivity,
  suggestContacts,
  type ContactEmail,
  type ContactSuggestion,
} from "@/lib/gmail-parse";

const MAX_MESSAGES = 300;
const ADDRESSES_PER_QUERY = 20;
const SUGGESTION_SCAN = 200;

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
  for (const batch of chunk(ids, 20)) out.push(...(await Promise.all(batch.map((id) => getMessageMeta(accessToken, id)))));
  return out;
}

/** Logs emails exchanged with the given contacts since `sinceEpoch` as activities. Returns how many were new. */
export async function logEmailsFor(
  supabase: SupabaseClient,
  userId: string,
  conn: GmailConnection,
  accessToken: string,
  contacts: ContactEmail[],
  sinceEpoch: number,
): Promise<number> {
  const byEmail = new Map<string, ContactEmail>();
  for (const c of contacts) {
    const e = c.email.trim().toLowerCase();
    if (e && e !== conn.google_email && !byEmail.has(e)) byEmail.set(e, c);
  }
  if (byEmail.size === 0) return 0;

  const ids = new Set<string>();
  for (const group of chunk([...byEmail.keys()], ADDRESSES_PER_QUERY)) {
    if (ids.size >= MAX_MESSAGES) break;
    for (const id of await listMessageIds(accessToken, buildQuery(group, sinceEpoch), MAX_MESSAGES - ids.size)) ids.add(id);
  }

  const rows = [];
  for (const m of await fetchMetas(accessToken, [...ids])) {
    const row = messageToActivity(m, conn.google_email, byEmail);
    if (row) rows.push({ ...row, user_id: userId });
  }
  if (rows.length === 0) return 0;
  const { data, error } = await supabase
    .from("activities")
    .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new SaveError(error);
  return data?.length ?? 0;
}

/** People from the last 90 days of mail who are not saved contacts yet. Nothing here is stored. */
export async function contactSuggestions(
  supabase: SupabaseClient,
  conn: GmailConnection,
): Promise<ContactSuggestion[]> {
  const accessToken = await accessTokenFor(conn);
  const [contacts, ids] = await Promise.all([
    supabase.from("contacts").select("email").not("email", "is", null),
    listMessageIds(accessToken, "newer_than:90d -category:promotions -category:social -category:forums -in:chats", SUGGESTION_SCAN),
  ]);
  const existing = new Set(must(contacts).map((c: { email: string }) => c.email.trim().toLowerCase()));
  const metas = await fetchMetas(accessToken, ids);
  return suggestContacts(metas, conn.google_email, existing);
}
