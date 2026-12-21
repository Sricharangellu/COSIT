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

/** Gmail search query for messages to or from any of these addresses, optionally after a time. */
export function buildQuery(addresses: string[], afterEpochSeconds?: number): string {
  const list = addresses.map((a) => a.replace(/[^A-Za-z0-9._%+'@-]/g, "")).filter(Boolean).join(" OR ");
  const parts = [`{from:(${list}) to:(${list}) cc:(${list})}`];
  if (afterEpochSeconds) parts.push(`after:${Math.floor(afterEpochSeconds)}`);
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
