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
// Addresses and names. src/lib/recruiters.ts decides who is suggested.
// ---------------------------------------------------------------------------
/** Without characters that nobody sees and that the database refuses. */
export const readable = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").toWellFormed();

export type Mailbox = { name: string; email: string };

/** Parses `"Doe, Jane" <jane@x.com>, bob@y.com` into name/email pairs. */
export function parseMailboxes(header: string | undefined): Mailbox[] {
  if (!header) return [];
  // Strangers write these headers. A very long one must not hold up the list: this is room for about 200 people.
  const text = readable(header.slice(0, 100_000)).replace(/\s+/g, " ").slice(0, 10_000);
  const out: Mailbox[] = [];
  // With lengths, because without them the time grows with the square of a long name.
  const re = /(?:"([^"]{0,500})"|([^,<>"]{0,500}?)) ?<([^<>\s@]{1,100}@[^<>\s]{1,253})>|([^\s,<>"@]{1,100}@[^\s,<>"]{1,253}\.[A-Za-z]{2,24})/g;
  for (const m of text.matchAll(re)) {
    const email = (m[3] ?? m[4] ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) continue;
    const name = (m[1] ?? m[2] ?? "").replace(/\s+/g, " ").trim().slice(0, 200).toWellFormed();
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
  "web.de", "t-online.de", "freenet.de", "free.fr", "orange.fr", "wanadoo.fr", "laposte.net", "libero.it", "qq.com", "163.com", "126.com", "naver.com", "hey.com", "pm.me",
]);
/** The same providers in other countries, such as yahoo.co.in. */
const FREE_MAIL_ANYWHERE = /^(yahoo|ymail|rocketmail|hotmail|outlook|live|gmx|rediffmail|zohomail|protonmail|proton|tutanota|fastmail|yandex|aol)\.[a-z.]+$/;
/** Whether anyone can have an address there, so that it says nothing about a company. Expects siteOf(). */
export const isFreeMail = (site: string) => FREE_MAIL.has(site) || FREE_MAIL_ANYWHERE.test(site);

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

/** "mail.tek-systems.co.uk" -> "tek-systems.co.uk" */
export function siteOf(domain: string): string {
  const parts = domain.split(".");
  return parts.slice(parts.length >= 3 && /^(co|com|net|org|ac|gov)$/.test(parts.at(-2)!) ? -3 : -2).join(".");
}

/** "jane.doe" -> "Jane Doe", used when an email has no display name. */
export function nameFromEmail(email: string): string {
  const local = (email.split("@")[0] ?? "").replace(/\d+/g, " ");
  const words = local.split(/[._+\s-]+/).filter((w) => w.length > 1);
  return words.length ? words.map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(" ") : email;
}

type Part = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: Part[] };

/** Cuts out everything between an opening and a closing tag, such as styles. */
function without(html: string, tag: string): string {
  const open = new RegExp(`<${tag}(?=[\\s>])`, "gi");
  const close = new RegExp(`</${tag}>`, "gi");
  let out = "";
  let at = 0;
  for (let start = open.exec(html); start; start = open.exec(html)) {
    out += html.slice(at, start.index);
    close.lastIndex = start.index;
    if (!close.exec(html)) return out;
    at = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(at);
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", rsquo: "’", bull: "•", middot: "·" };

function htmlToText(html: string): string {
  return ["style", "script", "head"]
    .reduce(without, html.slice(0, 200_000))
    .replace(/[\r\n]+/g, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/td|\/h[1-6])\b[^<>]*>/gi, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&(#\d{1,6}|[a-z]{2,8});/gi, (all, e: string) => {
      const code = e.startsWith("#") ? Number(e.slice(1)) : 0;
      return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : (ENTITIES[e.toLowerCase()] ?? all);
    });
}

/** The readable text of an email, without attachments: the plain version, or else the HTML one without its tags. */
export function textOf(payload: Part | undefined): string {
  const all: Part[] = [];
  const collect = (part: Part | undefined, depth: number) => {
    if (!part || depth > 10) return;
    if (part.body?.data && !part.filename) all.push(part);
    part.parts?.forEach((p) => collect(p, depth + 1));
  };
  collect(payload, 0);
  const read = (type: string) => all.filter((p) => p.mimeType === type).map((p) => Buffer.from(p.body!.data!.slice(0, 300_000), "base64url").toString("utf8")).join("\n");
  const plain = read("text/plain").slice(0, 200_000);
  return readable(plain.trim() ? plain : htmlToText(read("text/html")));
}
