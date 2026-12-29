// Pure helpers for Gmail sync (no network, no secrets) so they can be unit tested.

export type GmailHeader = { name: string; value: string };
export type ContactEmail = { id: string; email: string; company_id: string | null; full_name: string };

/** Extracts lower-cased email addresses from a header like `"Jane Doe" <jane@x.com>, bob@y.com`. */
export function extractAddresses(header: string | undefined): string[] {
  if (!header) return [];
  const found = header.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  return [...new Set(found.map((a) => a.toLowerCase()))];
}

export function headerValue(headers: GmailHeader[] | undefined, name: string): string | undefined {
  const lower = name.toLowerCase();
  return headers?.find((h) => h.name.toLowerCase() === lower)?.value;
}

/** Gmail search query for messages to or from any of these addresses, optionally after and before a time. */
export function buildQuery(addresses: string[], afterEpochSeconds?: number, beforeEpochSeconds?: number): string {
  const list = addresses.map((a) => a.replace(/[^A-Za-z0-9._%+'@-]/g, "")).filter(Boolean).join(" OR ");
  const parts = [`{from:(${list}) to:(${list}) cc:(${list})}`];
  if (afterEpochSeconds) parts.push(`after:${Math.floor(afterEpochSeconds)}`);
  if (beforeEpochSeconds) parts.push(`before:${Math.floor(beforeEpochSeconds)}`);
  return parts.join(" ");
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type EmailActivity = {
  kind: "email";
  summary: string;
  link_url: string;
  occurred_at: string;
  contact_id: string;
  company_id: string | null;
  external_id: string;
};

/**
 * Turns one Gmail message (metadata only) into an activity for the matching contact.
 * Returns null when no saved contact is on the message.
 */
export function messageToActivity(
  message: { id: string; threadId: string; internalDate?: string; payload?: { headers?: GmailHeader[] } },
  ownEmail: string,
  contactsByEmail: Map<string, ContactEmail>,
): EmailActivity | null {
  const headers = message.payload?.headers;
  const from = extractAddresses(headerValue(headers, "From"));
  const to = [...extractAddresses(headerValue(headers, "To")), ...extractAddresses(headerValue(headers, "Cc"))];
  const outgoing = from.includes(ownEmail.toLowerCase());
  const candidates = outgoing ? to : from;
  const contact = candidates.map((a) => contactsByEmail.get(a)).find(Boolean);
  if (!contact) return null;

  const subject = (headerValue(headers, "Subject") ?? "").trim() || "(no subject)";
  const direction = outgoing ? `Email to ${contact.full_name}` : `Email from ${contact.full_name}`;
  const ms = Number(message.internalDate);
  return {
    kind: "email",
    summary: `${direction}: ${subject}`.slice(0, 1000),
    link_url: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(ownEmail)}#all/${encodeURIComponent(message.threadId)}`,
    occurred_at: new Date(Number.isFinite(ms) && ms > 0 ? ms : Date.now()).toISOString(),
    contact_id: contact.id,
    company_id: contact.company_id,
    external_id: `gmail:${message.id}`,
  };
}

// ---------------------------------------------------------------------------
// Contact suggestions: people the user actually corresponds with
// ---------------------------------------------------------------------------
export type Mailbox = { name: string; email: string };

/** Parses `"Doe, Jane" <jane@x.com>, bob@y.com` into name/email pairs. */
export function parseMailboxes(header: string | undefined): Mailbox[] {
  if (!header) return [];
  // Strangers write these headers. A very long one must not hold up the list: this is room for about 200 people.
  const text = header.slice(0, 100_000).replace(/\s+/g, " ").slice(0, 10_000);
  const out: Mailbox[] = [];
  const re = /(?:"([^"]*)"|([^,<>"]*?))\s*<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+\.[A-Za-z]{2,})/g;
  for (const m of text.matchAll(re)) {
    const email = (m[3] ?? m[4] ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) continue;
    const name = (m[1] ?? m[2] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    out.push({ email, name });
  }
  return out;
}

const AUTOMATED_LOCAL =
  /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|mailer-daemon|postmaster|bounces?|alerts?|news(letter)?|digest|marketing|updates?|automated|system|calendar-notification|jobalerts?|jobs-noreply|invitations?)([._+-]|$)/;
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "gmx.com", "yandex.com", "mail.com",
  "comcast.net", "att.net", "verizon.net", "sbcglobal.net", "bellsouth.net", "cox.net", "charter.net", "optonline.net", "earthlink.net",
]);

const AUTOMATED_ANYWHERE = /(no-?reply|do-?not-?reply|donotreply|noreply|mailer-daemon|bounce)/;
const AUTOMATED_ROLE =
  /^(security|account|accounts|verify|verification|billing|receipts?|orders?|shipping|support|help|info|hello|welcome|copilot|team|admin|service|services|feedback|press|privacy|legal|payments?|statements?|reminders?|community|events?|webinars?)([._+-]|$)/;
const AUTOMATED_SUBDOMAIN = /^(account|accounts|mail|email|e|em|news|notify|notifications?|alerts?|bounce|mailer|marketing|info|updates?|reply|txn|send)\./;

export function isAutomatedAddress(email: string): boolean {
  const [local = "", domain = ""] = email.split("@");
  if (AUTOMATED_LOCAL.test(local) || AUTOMATED_ANYWHERE.test(local) || AUTOMATED_ROLE.test(local)) return true;
  if (AUTOMATED_SUBDOMAIN.test(domain) && domain.split(".").length > 2) return true;
  return /(^|\.)(bounce|mailer|email|e|em|mail|news|notifications?)\.[^.]+\.[a-z]+$/.test(domain) && local.length > 20;
}

/** Pages of many companies, so such a website does not say which company it is. */
const SHARED_SITE = new Set(["linkedin.com", "facebook.com"]);
/** Writes to its users under a person's name. Suggested only when the user wrote to them. */
const SERVICE = /(^|\.)supabase\.(com|io)$/;
/** Texts forwarded by Google Voice: the address stands for a phone number, not for a person at Google. */
const FORWARDED_TEXT = /@txt\.voice\.google\.com$/;

/** "mail.tek-systems.co.uk" -> "tek-systems.co.uk" */
function siteOf(domain: string): string {
  const parts = domain.split(".");
  return parts.slice(parts.length >= 3 && /^(co|com|net|org|ac|gov)$/.test(parts.at(-2)!) ? -3 : -2).join(".");
}

const COMPANY_WORD =
  /^(.{3,}?)(incorporated|inc|llc|corp|infotech|technologies|technology|tech|solutions|systems|consulting|consultants|staffing|recruiting|recruitment|resources|services|software|people|talent|partners|group|global)$/;
/** Words that only look like a name with one of the words above. */
const ONE_WORD = new Set(["biotech", "fintech", "edtech"]);

/** "brightstaffinginc" -> ["bright", "staffing", "inc"] */
function splitWords(word: string): string[] {
  const m = ONE_WORD.has(word) ? null : COMPANY_WORD.exec(word);
  return m ? [...splitWords(m[1]!), m[2]!] : [word];
}

/** "acme-staffing.com" -> "Acme Staffing", "ssipeople.com" -> "SSI People"; free-mail domains give null. A guess the user can correct. */
export function companyFromDomain(email: string): string | null {
  const domain = email.split("@")[1] ?? "";
  if (!domain || FREE_MAIL.has(domain)) return null;
  const words = siteOf(domain).split(".")[0]!.split(/[-_]/).filter(Boolean);
  return (
    words
      .flatMap((word) => {
        const parts = splitWords(word);
        // Three letters before such a word are mostly an abbreviation.
        return parts.map((p, i) => (i === 0 && parts.length > 1 && /^[a-z]{3}$/.test(p) ? p.toUpperCase() : p[0]!.toUpperCase() + p.slice(1)));
      })
      .join(" ") || null
  );
}

export type SavedCompany = { name: string; website: string | null };

/** The names of saved companies by their website, without websites that many share. */
function companiesBySite(companies: SavedCompany[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { name, website } of companies) {
    const host = website && URL.canParse(website) ? new URL(website).hostname : "";
    const site = siteOf(host);
    if (host && !FREE_MAIL.has(site) && !SHARED_SITE.has(site) && !names.has(site)) names.set(site, name);
  }
  return names;
}

const TITLE =
  /^(.*?[^\s,|(–-])[\s,|(–-]+((?:(?:senior|sr\.?|lead|technical|tech|it|us|bench)\s+)*(?:recruiter|account manager|talent acquisition(?: specialist| manager)?|hiring manager))\)?$/i;
const ONLY_TITLE = /^(senior|sr\.?|lead|technical|tech|it|us|bench)(\s|$)/i;
const PARTICLES = new Set(["van", "von", "der", "den", "de", "del", "della", "da", "di", "dos", "la", "le", "bin", "al", "el", "y"]);

/** "Sammie Recruiter" -> Sammie, Recruiter. Drops labels such as "_JAN2021" and starts each name with a capital. */
export function splitName(from: string): { name: string; title: string | null } {
  const clean = from.replace(/_[^\s_]*\d[^\s_]*/g, " ").replace(/[_\s]+/g, " ").trim();
  const found = TITLE.exec(clean);
  // "Senior Recruiter" is a title without a name. It stays as it is, for the user to correct.
  const [, person = clean, title = null] = found && !ONLY_TITLE.test(found[1]!) ? found : [];
  const name = person
    .split(" ")
    .map((w, i, all) => (i > 0 && i < all.length - 1 && PARTICLES.has(w) ? w : w.replace(/^\p{Ll}/u, (c) => c.toUpperCase())))
    .join(" ");
  return { name, title };
}

/** "jane.doe" -> "Jane Doe", used when an email has no display name. */
export function nameFromEmail(email: string): string {
  const local = (email.split("@")[0] ?? "").replace(/\d+/g, " ");
  const words = local.split(/[._+\s-]+/).filter((w) => w.length > 1);
  return words.length ? words.map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(" ") : email;
}

export type ContactSuggestion = {
  email: string;
  name: string;
  title: string | null;
  company: string | null;
  count: number;
  lastAt: string;
  lastSubject: string;
  youReplied: boolean;
};

/**
 * Ranks the people the user exchanges email with. Skips the user, saved contacts,
 * automated senders and bulk mail (List-Unsubscribe). People the user wrote to rank higher.
 * A saved company with the same website gives its name.
 */
export function suggestContacts(
  messages: { internalDate?: string; payload?: { headers?: GmailHeader[] } }[],
  ownEmail: string,
  existing: Set<string>,
  companies: SavedCompany[] = [],
  limit = 30,
): ContactSuggestion[] {
  const own = ownEmail.toLowerCase();
  const saved = companiesBySite(companies);
  const byEmail = new Map<string, ContactSuggestion & { score: number }>();
  for (const m of messages) {
    const headers = m.payload?.headers;
    const from = parseMailboxes(headerValue(headers, "From"));
    const outgoing = from.some((f) => f.email === own);
    if (!outgoing && headerValue(headers, "List-Unsubscribe")) continue; // newsletters, job alerts
    const people = outgoing
      ? [...parseMailboxes(headerValue(headers, "To")), ...parseMailboxes(headerValue(headers, "Cc"))]
      : from;
    const ms = Number(m.internalDate);
    const at = new Date(Number.isFinite(ms) && ms > 0 ? ms : 0).toISOString();
    const subject = (headerValue(headers, "Subject") ?? "").trim() || "(no subject)";
    for (const p of people) {
      if (p.email === own || existing.has(p.email) || isAutomatedAddress(p.email) || FORWARDED_TEXT.test(p.email)) continue;
      const domain = p.email.split("@")[1]!;
      if (!outgoing && SERVICE.test(domain) && !byEmail.has(p.email)) continue;
      const cur = byEmail.get(p.email);
      const { name, title } = splitName(p.name.includes("@") ? "" : p.name);
      if (!cur) {
        byEmail.set(p.email, {
          email: p.email,
          name: name || nameFromEmail(p.email),
          title,
          company: saved.get(siteOf(domain)) ?? companyFromDomain(p.email),
          count: 1,
          lastAt: at,
          lastSubject: subject,
          youReplied: outgoing,
          score: outgoing ? 3 : 1,
        });
      } else {
        cur.count += 1;
        cur.score += outgoing ? 3 : 1;
        cur.youReplied ||= outgoing;
        if (name && cur.name === nameFromEmail(p.email)) cur.name = name;
        cur.title ??= title;
        if (at > cur.lastAt) {
          cur.lastAt = at;
          cur.lastSubject = subject;
        }
      }
    }
  }
  return [...byEmail.values()]
    .sort((a, b) => b.score - a.score || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit)
    .map((s) => ({
      email: s.email,
      name: s.name,
      title: s.title,
      company: s.company,
      count: s.count,
      lastAt: s.lastAt,
      lastSubject: s.lastSubject,
      youReplied: s.youReplied,
    }));
}
