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
  const out: Mailbox[] = [];
  const re = /(?:"([^"]*)"|([^,<>"]*?))\s*<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+\.[A-Za-z]{2,})/g;
  for (const m of header.matchAll(re)) {
    const email = (m[3] ?? m[4] ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) continue;
    const name = (m[1] ?? m[2] ?? "").replace(/\s+/g, " ").trim();
    out.push({ email, name });
  }
  return out;
}

const AUTOMATED_LOCAL =
  /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|mailer-daemon|postmaster|bounces?|alerts?|news(letter)?|digest|marketing|updates?|automated|system|calendar-notification|jobalerts?|jobs-noreply|invitations?)([._+-]|$)/;
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "gmx.com", "yandex.com", "mail.com",
]);

const AUTOMATED_ANYWHERE = /(no-?reply|do-?not-?reply|donotreply|noreply|mailer-daemon|bounce)/;
const AUTOMATED_ROLE =
  /^(security|account|accounts|verify|verification|billing|receipts?|orders?|shipping|support|help|info|hello|team|admin|service|services|feedback|press|privacy|legal|payments?|statements?|reminders?|community|events?|webinars?)([._+-]|$)/;
const AUTOMATED_SUBDOMAIN = /^(account|accounts|mail|email|e|em|news|notify|notifications?|alerts?|bounce|mailer|marketing|info|updates?|reply|txn|send)\./;

export function isAutomatedAddress(email: string): boolean {
  const [local = "", domain = ""] = email.split("@");
  if (AUTOMATED_LOCAL.test(local) || AUTOMATED_ANYWHERE.test(local) || AUTOMATED_ROLE.test(local)) return true;
  if (AUTOMATED_SUBDOMAIN.test(domain) && domain.split(".").length > 2) return true;
  return /(^|\.)(bounce|mailer|email|e|em|mail|news|notifications?)\.[^.]+\.[a-z]+$/.test(domain) && local.length > 20;
}

/** "acme-staffing.com" -> "Acme Staffing"; free-mail domains give null. */
export function companyFromDomain(email: string): string | null {
  const domain = email.split("@")[1] ?? "";
  if (!domain || FREE_MAIL.has(domain)) return null;
  const parts = domain.split(".");
  const sld = parts.length >= 3 && parts.at(-2)!.length <= 3 ? parts.at(-3) : parts.at(-2);
  if (!sld) return null;
  return sld
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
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
  company: string | null;
  count: number;
  lastAt: string;
  lastSubject: string;
  youReplied: boolean;
};

/**
 * Ranks the people the user exchanges email with. Skips the user, saved contacts,
 * automated senders and bulk mail (List-Unsubscribe). People the user wrote to rank higher.
 */
export function suggestContacts(
  messages: { internalDate?: string; payload?: { headers?: GmailHeader[] } }[],
  ownEmail: string,
  existing: Set<string>,
  limit = 30,
): ContactSuggestion[] {
  const own = ownEmail.toLowerCase();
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
      if (p.email === own || existing.has(p.email) || isAutomatedAddress(p.email)) continue;
      const cur = byEmail.get(p.email);
      const name = p.name && !p.name.includes("@") ? p.name : "";
      if (!cur) {
        byEmail.set(p.email, {
          email: p.email,
          name: name || nameFromEmail(p.email),
          company: companyFromDomain(p.email),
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
      company: s.company,
      count: s.count,
      lastAt: s.lastAt,
      lastSubject: s.lastSubject,
      youReplied: s.youReplied,
    }));
}
