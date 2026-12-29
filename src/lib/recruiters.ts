// Finds the recruiters in a mailbox with fixed rules: no network, no AI, no I/O. The text of an email is only looked at here. It is never
// part of a result, so it cannot be stored or logged.
import { FREE_MAIL, headerValue, isAutomatedAddress, nameFromEmail, parseMailboxes, siteOf, type GmailHeader } from "@/lib/gmail-parse";

export type MailMessage = { id: string; internalDate?: string; payload?: { headers?: GmailHeader[] } };
export type SavedCompany = { name: string; website: string | null };
export type SavedContact = { email: string | null; full_name: string; phone: string | null };

/** Mirrors gmail_suggestions.kind. */
export type SenderKind = "recruiter" | "potential" | "unknown" | "automated" | "transactional" | "google_voice";
/** Mirrors gmail_suggestions.exclusion_reason. */
export type ExclusionReason = "known_sender" | "address" | "auto_submitted" | "bulk" | "transactional" | "content" | "google_voice" | "duplicate" | "contact";
export type CompanySource = "signature" | "text" | "known_domain" | "saved_company";
export type TitleSource = "signature" | "text" | "sender_name";

/** One address and what its emails say about it. */
export type Sender = {
  email: string;
  senderName: string;
  count: number;
  /** Emails the user sent to this address. */
  written: number;
  /** Of the emails received: sent by a program, sent to a list, about an account or an order, about a job. */
  received: number;
  auto: number;
  bulk: number;
  transactional: number;
  aboutJobs: boolean;
  lastAt: string;
  lastSubject: string;
  /** Emails a person may have written, the newest first. */
  readable: string[];
};

export type Found = {
  name: string | null;
  title: string | null;
  titleSource: TitleSource | null;
  company: string | null;
  companySource: CompanySource | null;
  phone: string | null;
  /** The text says that a program wrote it. */
  automated: boolean;
};

export type Suggestion = {
  email: string;
  senderName: string;
  kind: SenderKind;
  exclusion: ExclusionReason | null;
  confidence: number;
  name: string | null;
  title: string | null;
  titleSource: TitleSource | null;
  company: string | null;
  companySource: CompanySource | null;
  phone: string | null;
  count: number;
  lastAt: string;
  lastSubject: string;
  youReplied: boolean;
};

const letters = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const words = (v: string) => v.split(/\s+/).filter(Boolean);
const siteOfEmail = (email: string) => siteOf(email.split("@")[1] ?? "");
/** Pages of many companies, so such a website does not say which company it is. */
const SHARED_SITE = new Set(["linkedin.com", "facebook.com"]);

// ---------------------------------------------------------------------------
// Senders
// ---------------------------------------------------------------------------
const JOB_SUBJECT =
  /\b(jobs?|roles?|positions?|openings?|opportunit(y|ies)|requirements?|resume|c2c|w2|corp[- ]to[- ]corp|contract|hiring|interview|submission|rtr|right to represent|candidates?|onsite|hybrid|remote|engineer|developer|analyst|architect|consultant|administrator|tester|scientist|recruit\w*)\b/i;
const TRANSACTIONAL_SUBJECT =
  /\b(your|the) ([\w'-]+ ){0,4}(project|account|subscription|payment|invoice|order|trial|plan|password|receipt|statement|database|package|appointment)\b.*\b(paused|expir\w+|suspend\w+|deleted|removed|renew\w*|due|failed|received|confirmed|shipped|deliver\w+|ready|reset|changed|updated|created|restored|inactive|cancel\w+)\b|\b(verify your|confirm your email|password reset|security alert|receipt for|order confirmation|(sign|log)[- ]?in (code|alert)|verification code)\b/i;

/** Everyone the user exchanged email with. */
export function collectSenders(messages: MailMessage[], ownEmail: string): Sender[] {
  const own = ownEmail.toLowerCase();
  const senders = new Map<string, Sender>();
  const newestFirst = [...messages].sort((a, b) => Number(b.internalDate ?? 0) - Number(a.internalDate ?? 0));
  for (const m of newestFirst) {
    const headers = m.payload?.headers;
    const from = parseMailboxes(headerValue(headers, "From"));
    const outgoing = from.some((f) => f.email === own);
    const people = outgoing ? [...parseMailboxes(headerValue(headers, "To")), ...parseMailboxes(headerValue(headers, "Cc"))] : from;
    const subject = (headerValue(headers, "Subject") ?? "").trim().slice(0, 300);
    const auto = /^auto-/i.test((headerValue(headers, "Auto-Submitted") ?? "").trim());
    const bulk = Boolean(headerValue(headers, "List-Unsubscribe")) || /^(bulk|list|junk)$/i.test((headerValue(headers, "Precedence") ?? "").trim());
    const ms = Number(m.internalDate);
    for (const { email, name } of new Map(people.map((p) => [p.email, p])).values()) {
      if (email === own) continue;
      let s = senders.get(email);
      if (!s) {
        const lastAt = new Date(Number.isFinite(ms) && ms > 0 ? ms : 0).toISOString();
        s = { email, senderName: "", count: 0, written: 0, received: 0, auto: 0, bulk: 0, transactional: 0, aboutJobs: false, lastAt, lastSubject: subject || "(no subject)", readable: [] };
        senders.set(email, s);
      }
      if (!s.senderName && !name.includes("@")) s.senderName = name;
      s.count += 1;
      s.aboutJobs ||= JOB_SUBJECT.test(subject);
      if (outgoing) {
        s.written += 1;
        continue;
      }
      s.received += 1;
      if (auto) s.auto += 1;
      if (bulk) s.bulk += 1;
      if (TRANSACTIONAL_SUBJECT.test(subject)) s.transactional += 1;
      if (!auto) s.readable.push(m.id);
    }
  }
  return [...senders.values()];
}

/** Senders that look like people, but are programs. Single addresses: colleagues at the same company stay. */
const KNOWN_AUTOMATED = new Set(["copilot@optimhire.ai", "welcome@supabase.com", "ant.wilson@supabase.com"]);
const VOICE = /@txt\.voice\.google\.com$/;

/**
 * What a sender is. Called with the headers alone, which decides whose emails are opened at all, and again with what their text said.
 * Never judges by the domain alone.
 */
export function senderClassifier(s: Sender, found: Found | null): { kind: SenderKind; exclusion: ExclusionReason | null } {
  const out = (kind: SenderKind, exclusion: ExclusionReason | null = null) => ({ kind, exclusion });
  if (VOICE.test(s.email)) return out("google_voice", "google_voice");
  if (KNOWN_AUTOMATED.has(s.email)) return out("automated", "known_sender");
  if (isAutomatedAddress(s.email)) return out("automated", "address");
  const recruits = Boolean(found?.title && found.titleSource !== "sender_name" && (isRecruiting(found.title) || s.aboutJobs));
  if (!s.written && s.received) {
    if (s.auto === s.received) return out("automated", "auto_submitted");
    if (s.transactional === s.received) return out("transactional", "transactional");
    // Staffing companies send through mailing tools too. Such a sender needs a recruiter's signature.
    if (s.bulk === s.received && !recruits && (found || !s.aboutJobs)) return out("automated", "bulk");
    if (found?.automated && !recruits) return out("automated", "content");
  }
  if (recruits) return out("recruiter");
  return out(s.aboutJobs || found?.titleSource === "sender_name" ? "potential" : "unknown");
}

/** Private people's emails stay closed: only company addresses and emails about jobs are opened. */
export function mayOpen(s: Sender): boolean {
  return s.readable.length > 0 && !senderClassifier(s, null).exclusion && (s.aboutJobs || !FREE_MAIL.has(siteOfEmail(s.email)));
}

// ---------------------------------------------------------------------------
// Names and titles
// ---------------------------------------------------------------------------
const PARTICLES = new Set(["van", "von", "der", "den", "de", "del", "della", "da", "di", "dos", "la", "le", "bin", "al", "el", "y"]);

/** Drops labels such as "_JAN2021", starts each name with a capital, and keeps every part of the name. */
export function nameNormalizer(raw: string): string {
  const clean = raw.replace(/_[^\s_]*\d[^\s_]*/g, " ").replace(/[_\s]+/g, " ").trim();
  const shouting = clean === clean.toUpperCase();
  return clean
    .split(" ")
    .map((w, i, all) => {
      if (shouting && /^\p{L}{3,}$/u.test(w)) return w[0]! + w.slice(1).toLowerCase();
      return i > 0 && i < all.length - 1 && PARTICLES.has(w) ? w : w.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    })
    .join(" ");
}

const ROLE = new Set(["recruiter", "sourcer", "manager", "specialist", "consultant", "partner", "coordinator", "executive", "director", "lead", "president", "generalist", "founder", "head", "vp", "associate", "officer"]);
const TITLE_WORD = new Set([
  ...ROLE, "senior", "sr", "junior", "jr", "principal", "technical", "tech", "it", "us", "usa", "bench", "corporate", "assistant", "deputy", "chief", "vice", "global", "regional",
  "national", "delivery", "hr", "human", "resource", "resources", "talent", "acquisition", "staffing", "recruitment", "recruiting", "sales", "account", "accounts", "business",
  "development", "client", "hiring", "team", "vendor", "relationship", "relations", "operations", "of", "and", "the",
]);

/** Whether the whole text is a title such as "Senior Technical Recruiter". */
function isTitle(text: string): boolean {
  const all = words(text.toLowerCase().replace(/[.,&/()–-]/g, " "));
  if (!all.length || all.length > 8 || !all.every((w) => TITLE_WORD.has(w))) return false;
  if (all.length === 1) return all[0] === "recruiter" || all[0] === "sourcer";
  return all.some((w) => ROLE.has(w)) || all.join(" ").includes("talent acquisition");
}
const isRecruiting = (title: string) => /\b(recruit\w*|sourcer|talent|staffing|hr|human resources|hiring)\b/i.test(title);

/** "Sammie Recruiter" -> Sammie, Recruiter. A title alone, such as "Senior Recruiter", stays a name for the user to correct. */
function splitSenderName(raw: string): { name: string; title: string | null } {
  const all = words(raw.replace(/_[^\s_]*\d[^\s_]*/g, " ").replace(/\s-\s/g, " ").replace(/[_\s,|()–]+/g, " "));
  let at = all.length;
  while (at > 0 && isTitle(all.slice(at - 1).join(" "))) at -= 1;
  // The loop needs a title at every step, but "Talent Acquisition" is one only as a whole.
  for (let i = 0; i < at; i++) if (isTitle(all.slice(i).join(" "))) at = i;
  if (at === all.length || at === 0) return { name: nameNormalizer(raw), title: null };
  return { name: nameNormalizer(all.slice(0, at).join(" ")), title: all.slice(at).join(" ") };
}

// ---------------------------------------------------------------------------
// The text of an email
// ---------------------------------------------------------------------------
const QUOTE = /^(>|-{2,}\s*(original|forwarded) message|_{10,}$|from:\s.*@)/i;
const CLOSING = /^((many |kind |best |warm |with )*(thanks|thank you|regards|wishes)|best|cheers|sincerely|respectfully)\b[^a-z]*([a-z]+ ?){0,3}[,.!-]*$/i;
const PROGRAM = /\b(this is an automated|automatically generated|(do not|don't) reply to this|unmonitored (mailbox|inbox|address))\b/i;
const WEB = /\S*(@|www\.|https?:)\S*/gi;
const PHONE = /\+?\(?\d[\d\s().-]{8,18}\d/;
const COMPANY_WORD = /\s(inc|incorporated|llc|l\.l\.c|ltd|corp|corporation|technologies|technology|solutions|staffing|consulting|systems|group|services|infotech|software|partners)\.?$/i;

/** Only what this person wrote, without the emails quoted below it. */
function ownLines(text: string): string[] {
  const lines = text.slice(0, 50_000).split(/\r?\n/).map((l) => l.slice(0, 300).replace(/[*\s]+/g, " ").trim());
  const end = lines.findIndex((l, i) => i > 0 && (QUOTE.test(l) || (/^on\b.*\d/i.test(l) && /\bwrote:$/i.test(`${l} ${lines[i + 1] ?? ""}`.trim()))));
  return (end < 0 ? lines : lines.slice(0, end)).filter(Boolean);
}

const segments = (line: string) => line.split(/\s*[|•·,;]\s*|\s+[-–—]\s+/).map((v) => v.trim()).filter(Boolean);
const looksLikeName = (v: string) => /^[\p{L}][\p{L}.'’-]*( [\p{L}][\p{L}.'’-]*){0,3}$/u.test(v) && v.length <= 60 && !isTitle(v) && !CLOSING.test(v) && !/^(hi|hello|hey|dear|this|i|my|it|please|call|contact|from|to|thanks|thank)\b/i.test(v);

export function formatPhone(raw: string): string | null {
  if (/^\s*(19|20)\d\d-\d\d-\d\d/.test(raw)) return null; // a date
  const digits = raw.replace(/\D/g, "");
  const us = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (us.length === 10 && !raw.trim().startsWith("+9")) return `(${us.slice(0, 3)}) ${us.slice(3, 6)}-${us.slice(6)}`;
  return raw.trim().startsWith("+") && digits.length >= 11 && digits.length <= 15 ? `+${digits}` : null;
}

/** Whether a company's name belongs to the address: "SSI People" and ssipeople.com, "Tata Consultancy Services" and tcs.com. */
function fitsSite(company: string, email: string): boolean {
  const site = siteOfEmail(email);
  if (FREE_MAIL.has(site)) return false;
  const label = letters(site.split(".")[0] ?? "");
  const name = letters(company);
  const initials = letters(words(company).map((w) => w[0]).join(""));
  if (label.length < 2 || name.length < 2) return false;
  return name === label || letters(company.replace(COMPANY_WORD, "")) === label || (label.length >= 4 && name.startsWith(label)) || (name.length >= 4 && label.startsWith(name)) || (label.length >= 3 && initials === label);
}

/** Reads name, title, company and phone from one email. A client that the email names is not the sender's company. */
export function contactExtractor(text: string, s: Pick<Sender, "email" | "senderName">): Found {
  const lines = ownLines(text);
  const found: Found = { name: null, title: null, titleSource: null, company: null, companySource: null, phone: null, automated: lines.some((l) => PROGRAM.test(l)) };
  const known = letters(`${s.senderName}${s.email.split("@")[0]}`);
  const isSender = (v: string) => looksLikeName(v) && words(v).some((w) => letters(w).length >= 3 && known.includes(letters(w)));

  let start = lines.findLastIndex((l) => segments(l).some(isSender));
  if (start >= 0) found.name = nameNormalizer(segments(lines[start]!).find(isSender)!);
  else {
    const closing = lines.findLastIndex((l) => CLOSING.test(l));
    start = closing < 0 ? lines.length : closing + 1;
  }
  const signature = lines.slice(start, start + 12);
  for (const line of signature) {
    if (/\bclients?\b\s*[:-]/i.test(line)) continue;
    for (const part of segments(line)) {
      if (!found.title && part.length <= 120 && isTitle(part)) [found.title, found.titleSource] = [part, "signature"];
      const phone = PHONE.exec(part);
      if (!found.phone && phone && !/\bfax\b|^f\s*[:.]/i.test(part)) found.phone = formatPhone(phone[0]);
    }
    const names = [line, ...segments(line)].map((v) => v.replace(WEB, "").replace(/^(company|employer)\s*:\s*/i, "").trim());
    const company = names.find((v) => v.length <= 80 && !isTitle(v) && !PHONE.test(v) && letters(v) !== letters(found.name ?? "") && /^[\p{Lu}\p{N}]/u.test(v) && fitsSite(v, s.email));
    const other = names.slice(1).find((v) => v.length <= 80 && !isTitle(v) && COMPANY_WORD.test(v) && /^[\p{Lu}\p{N}]/u.test(v) && words(v).length <= 6);
    if (company && found.companySource !== "signature") [found.company, found.companySource] = [company, "signature"];
    else if (other && !found.company) [found.company, found.companySource] = [other, "text"];
  }
  // A company in the signature that does not fit the address counts as well, once no other line fits better.
  if (found.company) found.companySource = "signature";

  for (const line of lines) {
    if (found.company && found.title) break;
    const intro = /\b(?:I am|I'm|I’m|this is|my name is|myself)\s+(.{2,160})/i.exec(line)?.[1]?.split(/[.!?]\s+(?=\p{Lu})/u)[0];
    if (!intro) continue;
    const role = /\b(?:an?|the)\s+([\w ./&-]{4,60}?)\s+(?:with|at|from|for|of)\b/i.exec(` ${intro}`)?.[1];
    if (!found.title && role && isTitle(role)) [found.title, found.titleSource] = [role, "text"];
    const employer = /\b(?:with|at|from|of|representing)\s+([\p{Lu}\p{N}][\p{L}\p{N}&.'-]*(?: [\p{Lu}\p{N}&][\p{L}\p{N}&.'-]*){0,4})/u.exec(intro)?.[1]?.replace(/[.']+$/, "");
    if (!found.company && employer && (fitsSite(employer, s.email) || COMPANY_WORD.test(employer))) [found.company, found.companySource] = [employer, "text"];
  }
  if (!found.company) {
    const label = letters(siteOfEmail(s.email).split(".")[0] ?? "");
    const all = FREE_MAIL.has(siteOfEmail(s.email)) || label.length < 4 ? [] : words(lines.join(" ").slice(0, 20_000).replace(WEB, " "));
    for (let i = 0; i < all.length && !found.company; i++) {
      if (!/^[\p{Lu}\p{N}]/u.test(all[i]!)) continue;
      for (let n = 1; n <= 4 && i + n <= all.length; n++) {
        const name = all.slice(i, i + n).join(" ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
        if (letters(name) === label) [found.company, found.companySource] = [name, "text"];
      }
    }
  }
  if (found.company) found.company = found.company.slice(0, 160);
  return found;
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------
/** Checked by hand. Add a company only when its name is certain. */
const KNOWN_DOMAINS = new Map([["clifyx.com", "Clifyx"], ["genesis10.com", "Genesis10"]]);

export function siteOfWebsite(website: string | null): string | null {
  if (!website || !URL.canParse(website)) return null;
  const site = siteOf(new URL(website).hostname);
  return FREE_MAIL.has(site) || SHARED_SITE.has(site) ? null : site;
}

/** Signature, then text, then checked websites, then saved companies. Otherwise nothing: the address alone does not prove a name. */
export function companyResolver(email: string, texts: Found[], saved: Map<string, string>): Pick<Found, "company" | "companySource"> {
  const said = texts.find((f) => f.companySource === "signature") ?? texts.find((f) => f.company);
  if (said) return { company: said.company, companySource: said.companySource };
  const site = siteOfEmail(email);
  const known = KNOWN_DOMAINS.get(site);
  if (known) return { company: known, companySource: "known_domain" };
  const own = saved.get(site);
  return own ? { company: own, companySource: "saved_company" } : { company: null, companySource: null };
}

// ---------------------------------------------------------------------------
// Duplicates and order
// ---------------------------------------------------------------------------
const samePerson = (a: { name: string | null; email: string | null; company?: string | null; phone: string | null }, b: typeof a) => {
  if (!a.name || !b.name || letters(a.name) !== letters(b.name) || words(a.name).length < 2) return false;
  const [x, y] = [siteOfEmail(a.email ?? ""), siteOfEmail(b.email ?? "")];
  const phones = [a.phone, b.phone].map((p) => p?.replace(/\D/g, "").slice(-10));
  return (Boolean(x) && x === y && !FREE_MAIL.has(x)) || (Boolean(phones[0]) && phones[0] === phones[1]) || Boolean(a.company && b.company && letters(a.company) === letters(b.company));
};

/** Marks people who are contacts already, and the less used addresses of one person. Expects the best first. */
export function contactDeduplicator(list: Suggestion[], contacts: SavedContact[]): Suggestion[] {
  const kept: Suggestion[] = [];
  return list.map((s) => {
    if (s.exclusion) return s;
    if (contacts.some((c) => samePerson(s, { name: c.full_name, email: c.email, phone: c.phone }))) return { ...s, exclusion: "contact" };
    const first = kept.find((k) => samePerson(k, s));
    if (!first) {
      const copy = { ...s };
      kept.push(copy);
      return copy;
    }
    if (!first.title) [first.title, first.titleSource] = [s.title, s.titleSource];
    if (!first.company) [first.company, first.companySource] = [s.company, s.companySource];
    first.phone ??= s.phone;
    first.youReplied ||= s.youReplied;
    return { ...s, exclusion: "duplicate" };
  });
}

const ORDER: Record<SenderKind, number> = { recruiter: 0, potential: 1, unknown: 2, automated: 3, transactional: 3, google_voice: 3 };

/** Recruiters first, then those the user wrote to, then the surest, then the latest. */
export function suggestionRanker(list: Suggestion[]): Suggestion[] {
  return [...list].sort(
    (a, b) => ORDER[a.kind] - ORDER[b.kind] || Number(b.youReplied) - Number(a.youReplied) || b.confidence - a.confidence || b.count - a.count || b.lastAt.localeCompare(a.lastAt),
  );
}

// ---------------------------------------------------------------------------
// All together
// ---------------------------------------------------------------------------
/** Everyone who wrote, each with a decision and where it comes from. `texts` holds the opened emails by their id. */
export function findRecruiters(senders: Sender[], texts: Map<string, string>, contacts: SavedContact[], companies: SavedCompany[]): Suggestion[] {
  const saved = new Map<string, string>();
  for (const { name, website } of companies) {
    const site = siteOfWebsite(website);
    if (site && !saved.has(site)) saved.set(site, name);
  }
  const existing = new Set(contacts.map((c) => c.email?.trim().toLowerCase()));

  const list = senders
    .filter((s) => !existing.has(s.email))
    .map((s): Suggestion => {
      const base = { email: s.email, senderName: s.senderName, count: s.count, lastAt: s.lastAt, lastSubject: s.lastSubject, youReplied: s.written > 0 };
      const nothing = { name: null, title: null, titleSource: null, company: null, companySource: null };
      if (VOICE.test(s.email)) {
        // <own number>.<their number>.<code>
        const phone = formatPhone(s.senderName) ?? formatPhone(s.email.split(".")[1] ?? "");
        return { ...base, ...nothing, phone, kind: "google_voice", exclusion: "google_voice", confidence: 95 };
      }
      const read = s.readable.flatMap((id) => (texts.has(id) ? [contactExtractor(texts.get(id)!, s)] : []));
      const split = splitSenderName(s.senderName);
      const titled = read.find((f) => f.titleSource === "signature") ?? read.find((f) => f.title);
      const signed = read.map((f) => f.name).filter((n) => n !== null).sort((a, b) => words(b).length - words(a).length)[0];
      const found: Found = {
        // A signature with only the first name does not shorten a full name.
        name: signed && words(signed).length >= words(split.name).length ? signed : split.name || nameFromEmail(s.email),
        title: titled?.title ?? split.title,
        titleSource: titled?.titleSource ?? (split.title ? "sender_name" : null),
        ...companyResolver(s.email, read, saved),
        phone: read.find((f) => f.phone)?.phone ?? null,
        automated: read.length > 0 && read.every((f) => f.automated),
      };
      const { kind, exclusion } = senderClassifier(s, found);
      if (exclusion) return { ...base, ...nothing, phone: null, kind, exclusion, confidence: ["bulk", "content", "transactional"].includes(exclusion) ? 80 : 95 };
      const confidence =
        { recruiter: 65, potential: 35, unknown: 10 }[kind as "recruiter" | "potential" | "unknown"] + (signed ? 10 : 0) + (found.company ? 10 : 0) + (found.phone ? 5 : 0) + (s.written ? 10 : 0);
      return { ...base, kind, exclusion, confidence, name: found.name!.slice(0, 120), title: found.title, titleSource: found.titleSource, company: found.company, companySource: found.companySource, phone: found.phone };
    });
  return suggestionRanker(contactDeduplicator(suggestionRanker(list), contacts));
}
