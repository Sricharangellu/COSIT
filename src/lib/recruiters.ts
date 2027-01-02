// Finds the recruiters in a mailbox with fixed rules: no network, no AI, no I/O. The text of an email is only looked at here. It is never
// part of a result, so it cannot be stored or logged.
import { headerValue, isAutomatedAddress, isFreeMail, nameFromEmail, parseMailboxes, siteOf, type GmailHeader } from "@/lib/gmail-parse";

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
  /** Emails that may be opened, the newest first: from company addresses, and from private ones only if their own subject is about a job. */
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
  /** 0: kept from an earlier check (fromStored()). COSIT stores neither the number nor the subject; `lastAt` is then the time of that check. */
  count: number;
  lastAt: string;
  lastSubject: string;
  youReplied: boolean;
  /** None of their emails was opened, although that is allowed: a check opens only some. */
  unread: boolean;
};

const letters = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const words = (v: string) => v.split(/\s+/).filter(Boolean);
const siteOfEmail = (email: string) => siteOf(email.split("@")[1] ?? "");
/** Of many companies, so such a website or address does not say which company it is. */
const SHARED_SITE = new Set(["linkedin.com", "facebook.com", "onmicrosoft.com"]);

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
      const aboutJob = JOB_SUBJECT.test(subject);
      s.aboutJobs ||= aboutJob;
      if (outgoing) {
        s.written += 1;
        continue;
      }
      s.received += 1;
      if (auto) s.auto += 1;
      if (bulk) s.bulk += 1;
      if (!aboutJob && TRANSACTIONAL_SUBJECT.test(subject)) s.transactional += 1;
      if (!auto && (aboutJob || !isFreeMail(siteOfEmail(email)))) s.readable.push(m.id);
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
/** `unread`: their emails could be opened, but were not, because a check opens only some. That is no reason to leave someone out. */
export function senderClassifier(s: Sender, found: Found | null, unread = false): { kind: SenderKind; exclusion: ExclusionReason | null } {
  const out = (kind: SenderKind, exclusion: ExclusionReason | null = null) => ({ kind, exclusion });
  if (VOICE.test(s.email)) return out("google_voice", "google_voice");
  if (KNOWN_AUTOMATED.has(s.email)) return out("automated", "known_sender");
  if (isAutomatedAddress(s.email)) return out("automated", "address");
  const recruits = Boolean(found?.title && found.titleSource !== "sender_name" && isRecruiting(found.title));
  if (!s.written && s.received) {
    if (s.auto === s.received) return out("automated", "auto_submitted");
    if (s.transactional === s.received) return out("transactional", "transactional");
    // Staffing companies send through mailing tools too. Such a sender needs a recruiter's signature.
    if (s.bulk === s.received && !recruits && ((found && !unread) || !s.aboutJobs)) return out("automated", "bulk");
    if (found?.automated && !recruits) return out("automated", "content");
  }
  if (recruits) return out("recruiter");
  return out(s.aboutJobs || found?.titleSource === "sender_name" ? "potential" : "unknown");
}

/** Whether to open this sender's emails at all. Which ones: Sender.readable. */
export function mayOpen(s: Sender): boolean {
  return s.readable.length > 0 && !senderClassifier(s, null).exclusion;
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

/**
 * Person and title in a sender's name, without the company: "SSI People - Priya Nair", "Raj Patel ABC Staff", "Sammie Recruiter". The name is
 * empty when only a company or a team writes. A title alone, such as "Senior Recruiter", stays a name for the user to correct.
 */
function splitSenderName(s: Pick<Sender, "email" | "senderName">): { name: string; title: string | null } {
  // Without "(she/her)" and "Rita (Ritu) Verma". Nobody's name has more than a dozen words.
  const clean = s.senderName.replace(/_[^\s_]*\d[^\s_]*/g, " ").replace(/\([^()]*\/[^()]*\)/g, " ").replace(/\([^()]*\)(?=\s*\p{L})/gu, " ").replace(/,\s*(?=(inc|llc|ltd|corp)\b)/gi, " ");
  const raw = words(clean).slice(0, 12).join(" ");
  const address = words(s.email.split("@")[0]!.replace(/[^\p{L}]+/gu, " ")).map(letters);
  const local = address.join("");
  const inAddress = (w: string) => address.includes(letters(w)) || (letters(w).length >= 3 && local.includes(letters(w)));
  // With a word of the address, such as john@johnsmith.com, it holds the person.
  const isCompany = (v: string) => !words(v).some(inAddress) && (isSite(v, s.email) || (words(v).length > 2 && COMPANY_WORD.test(v)));
  let title: string | null = null;
  const read = (part: string) => {
    if (isCompany(part)) return;
    if (isTitle(part)) {
      title ??= part;
      return;
    }
    let all = words(part);
    // "Raj Patel ABC Staff": the company begins after two names, or after the last one that is in the address.
    const named = all.findLastIndex(inAddress) + 1;
    for (let n = Math.max(1, named); n < all.length; n++) {
      const rest = all.slice(n).join(" ");
      if (isCompany(rest) && (n >= 2 || (isSite(rest, s.email) && all.length > 2))) all = all.slice(0, n);
    }
    // "Clifyx Recruiting" is a team.
    for (let n = 1; n < all.length; n++) if (isCompany(all.slice(0, n).join(" ")) && all.slice(n).every((w) => TITLE_WORD.has(w.toLowerCase()))) all = [];
    if (all.every((w) => TITLE_WORD.has(w.toLowerCase()))) return;
    // "Ana Lima Talent Acquisition", with the longest title.
    const at = all.findIndex((_, n) => n > 0 && isTitle(all.slice(n).join(" ")));
    if (at > 0) title ??= all.slice(at).join(" ");
    return (at > 0 ? all.slice(0, at) : all).join(" ");
  };
  /** Of several parts only one is the person: the one in the address, otherwise the first. */
  const person = (parts: string[]) => parts.find((v) => words(v).some(inAddress)) ?? parts[0];
  const names = raw.split(/\s+[-–—@]\s+|\s*[|()]\s*|\s+(?:at|from)\s+/i).filter(Boolean).flatMap((part) => {
    const parts = part.split(/\s*,\s*/).filter(Boolean).flatMap((v) => read(v) ?? []);
    // "Verma, Rita" is one person, also "De Souza, Maria" of mdesouza@. "Raj Patel, Zenith Global" is not.
    const [last = "", first = ""] = parts;
    return parts.length === 2 && (words(last).length === 1 || (words(first).length === 1 && local.startsWith(letters(first)[0]!) && local.endsWith(letters(last)))) ? [parts.join(", ")] : (person(parts) ?? []);
  });
  const name = person(names);
  if (!name && title && !isCompany(raw)) return { name: nameNormalizer(raw), title: null };
  return { name: nameNormalizer(name ?? ""), title };
}

// ---------------------------------------------------------------------------
// The text of an email
// ---------------------------------------------------------------------------
const QUOTE = /^(>|-{2,}\s*(original|forwarded) message|_{10,}$|from:\s.*@)/i;
const CLOSING = /^((many |kind |best |warm |with )*(thanks|thank you|regards|wishes)|best|cheers|sincerely|respectfully)\b[^a-z]*([a-z]+ ?){0,3}[,.!-]*$/i;
const isClosing = (line: string) => line.length <= 40 && CLOSING.test(line);
/** Below this the job is described, not the sender. */
const JOB_BLOCK = /^((job|role|location|duration|position|rate|visa|skills|experience|requirements?|responsibilities|qualifications)\b[^:]{0,20}:|job (description|title|summary)\b|(requirements|responsibilities|qualifications)$)/i;
const CLIENT = /\b(clients?|customers?|implementation partner|prime vendor|end[- ]user)\b/i;
const PROGRAM = /\b(this is an automated|automatically generated|(do not|don't) reply to this|unmonitored (mailbox|inbox|address))\b/i;
const WEB = /\S*(@|www\.|https?:)\S*/gi;
const PHONE = /\+?\(?\d[\d\s().-]{8,18}\d/;
const COMPANY_WORD = /\s(inc|incorporated|llc|l\.l\.c|ltd|corp|corporation|technologies|technology|solutions|staffing|consulting|systems|group|services|infotech|software|partners)\.?$/i;

/** Only what this person wrote, without the emails quoted below it. */
function ownLines(text: string): string[] {
  const lines = text.slice(0, 50_000).split(/\r?\n/).map((l) => l.slice(0, 300).replace(/[*\s]+/g, " ").trim());
  const quoted = lines.findIndex((l, i) => {
    const next = lines.slice(i + 1, i + 4);
    return QUOTE.test(l) || (/^from:/i.test(l) && next.some((n) => /^(sent|date|to|subject):/i.test(n))) || (/^on\b.*\d/i.test(l) && /\bwrote:$/i.test(`${l} ${next[0] ?? ""}`.trim()));
  });
  return (quoted < 0 ? lines : lines.slice(0, quoted)).filter(Boolean);
}

const segments = (line: string) => line.split(/\s*[|•·,;]\s*|\s+[-–—]\s+/).map((v) => v.trim()).filter(Boolean);
const isCapital = (w: string) => /^[\p{Lu}\p{N}]/u.test(w);
/** "SSI People", "Tata Consultancy Services": capitals, and few words. */
const looksLikeCompany = (v: string) => v.length <= 80 && words(v).length <= 6 && words(v).every((w) => isCapital(w) || /^(of|and|&|the)$/.test(w)) && isCapital(v) && !isTitle(v) && !CLIENT.test(v);

type Who = { name: string; parts: Set<string>; local: string; inAddress: (v: string) => boolean };
/** Read once per email: the words of the sender's name and address. */
function whoWrote(s: Pick<Sender, "email" | "senderName">): Who {
  const local = s.email.split("@")[0]!;
  const { name } = splitSenderName(s);
  const joined = letters(local);
  return { name, local: joined, inAddress: (v) => words(v).some((w) => letters(w).length >= 3 && joined.includes(letters(w))), parts: new Set([...name.split(/[\s,()]+/), ...local.split(/[^\p{L}]+/u)].map(letters).filter((w) => w.length > 1)) };
}

/**
 * Whether these words are the sender's name. Every word must be part of the name or address they write from. `signed`: the place shows that it
 * is a signature, so one more name may stand there: "Sammie Jones" of sammie@.
 */
function isSenderName(v: string, { parts, local }: Who, signed: boolean): boolean {
  const all = words(v);
  if (!all.length || all.length > 4 || v.length > 60 || !all.every((w) => /^\p{L}[\p{L}.'’-]*$/u.test(w))) return false;
  const own = all.filter((w) => parts.has(letters(w)));
  if (own.length === all.length) return true;
  if (letters(v) === local) return true; // Rita Verma of ritaverma@
  const others = all.filter((w) => !own.includes(w));
  if (others.every((w) => letters(w).length === 1)) return own.length > 0; // Rita M. Verma
  // "Maria" signs as Maria De Souza.
  return signed && own.length > 0 && (others.length === 1 || own.includes(all[0]!)) && all.every(isCapital) && !JOB_SUBJECT.test(v) && !COMPANY_WORD.test(v);
}

/** The number in "Direct: 555-010-7150 x12", but not in "Call my doctor: 555-010-7150". */
function phoneIn(part: string): string | null {
  const text = part.replace(WEB, "").replace(/\b(e|e-?mail)\s*:\s*$/i, "");
  const phone = PHONE.exec(text);
  const rest = phone ? letters(text.replace(phone[0], "").replace(/\b(ext|x)\b[.:]?\s*-?\s*\d*|\bx\d+/i, "")) : "";
  return phone && /^(direct|desk|office|work|phone|ph|tel|telephone|cell|cellphone|mobile|mob|contact|whatsapp|m|p|o|c|d|t)?(number|no|line)?$/.test(rest) ? formatPhone(phone[0]) : null;
}

export function formatPhone(raw: string): string | null {
  if (/^\s*(19|20)\d\d-\d\d-\d\d/.test(raw)) return null; // a date
  const digits = raw.replace(/\D/g, "");
  const us = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (us.length === 10 && !raw.trim().startsWith("+9")) return `(${us.slice(0, 3)}) ${us.slice(3, 6)}-${us.slice(6)}`;
  return raw.trim().startsWith("+") && digits.length >= 11 && digits.length <= 15 ? `+${digits}` : null;
}

/** "Genesis10 Consulting Services, Inc." -> "Genesis10" */
function withoutCompanyWords(company: string): string {
  let name = company;
  for (let i = 0; i < 4; i++) name = name.replace(COMPANY_WORD, "").replace(/,$/, "");
  return name;
}

/** Whether these words are exactly the name in the address: "SSI People" and ssipeople.com. */
function isSite(v: string, email: string): boolean {
  const site = siteOfEmail(email);
  const label = letters(site.split(".")[0] ?? "");
  return !isFreeMail(site) && label.length >= 2 && (letters(v) === label || letters(withoutCompanyWords(v)) === label);
}

/** Whether a company's name belongs to the address: "SSI People" and ssipeople.com, "Tata Consultancy Services" and tcs.com. */
function fitsSite(company: string, email: string): boolean {
  const site = siteOfEmail(email);
  if (isFreeMail(site)) return false;
  const label = letters(site.split(".")[0] ?? "");
  const name = letters(company);
  const initials = letters(words(company).map((w) => w[0]).join(""));
  if (label.length < 2 || name.length < 2) return false;
  return name === label || letters(withoutCompanyWords(company)) === label || (name.length >= 5 && label.startsWith(name)) || (label.length >= 3 && initials === label);
}

/**
 * Reads name, title, company and phone from one email. Only what clearly belongs to the sender counts, because the result is stored: a
 * client that the email names is not their company, and an ordinary sentence is nothing at all.
 */
export function contactExtractor(text: string, s: Pick<Sender, "email" | "senderName">): Found {
  const lines = ownLines(text);
  const who = whoWrote(s);
  const found: Found = { name: null, title: null, titleSource: null, company: null, companySource: null, phone: null, automated: lines.some((l) => PROGRAM.test(l)) };

  // The signature begins with the name, or below "Thanks," with a title.
  const nameIn = (i: number) =>
    segments(lines[i]!).find((v) => isSenderName(v, who, (i > 0 && isClosing(lines[i - 1]!)) || segments(`${lines[i]} | ${lines[i + 1] ?? ""}`).some(isTitle)));
  /** "Mary Wells" next to or above a title. */
  const isSomeoneElse = (line: string, next = "") => {
    const [name = "", ...rest] = segments(line);
    return /^\p{Lu}[\p{L}.'’-]*( \p{Lu}[\p{L}.'’-]*){1,2}$/u.test(name) && !isTitle(name) && !COMPANY_WORD.test(name) && !fitsSite(name, s.email) && !isSenderName(name, who, true) && [...rest, ...segments(next)].some(isTitle);
  };
  // Rather the line with a word of the address: in "Raj Patel Zenith Global" the last words are the company.
  const signed = lines.flatMap((l, i) => (l.length <= 150 && nameIn(i) ? [i] : []));
  let start = signed.findLast((i) => who.inAddress(nameIn(i)!)) ?? signed.at(-1) ?? -1;
  if (start >= 0) found.name = nameNormalizer(nameIn(start)!);
  else {
    // Below "Thanks," also without a recognized name. A name there that is not the sender's belongs to someone else, unless a team writes.
    const closing = lines.findLastIndex(isClosing);
    const next = lines[closing + 1] ?? "";
    const titled = lines.slice(closing + 1, closing + 5).some((l) => segments(l).some(isTitle));
    start = closing >= 0 && titled && (!who.name || isTitle(segments(next)[0] ?? "")) ? closing + 1 : lines.length;
  }
  const below = lines.slice(start, start + 10);
  // Directly below a full name, a name can also be the company: "Raj Patel, Zenith Global, Technical Recruiter".
  const firstTitle = below.findIndex((l) => segments(l).some(isTitle));
  const mayBeCompany = (i: number) => words(found.name ?? "").length > 1 && i <= firstTitle;
  const stop = below.findIndex((l, i) => JOB_BLOCK.test(l) || (i > 0 && (isClosing(l) || (!mayBeCompany(i) && isSomeoneElse(l, below[i + 1])))));
  const signature = stop < 0 ? below : below.slice(0, stop);

  let nearest = found.name ? 0 : -1; // the last line with the name or the title
  signature.forEach((line, i) => {
    for (const part of segments(line)) {
      if (!found.title && i <= 3 && isTitle(part)) {
        [found.title, found.titleSource] = [part, "signature"];
        nearest = i;
      }
      found.phone ??= phoneIn(part);
    }
  });
  const companies = signature.flatMap((line, i) =>
    CLIENT.test(line) ? [] : [...segments(line), ...(segments(line).some(isTitle) ? [] : [line])].map((v) => ({ i, name: v.replace(WEB, "").replace(/^(company|employer)\s*:\s*/i, "").trim() })).filter((c) => looksLikeCompany(c.name) && !isSenderName(c.name, who, false)),
  );
  // A name that fits the address counts anywhere in the signature, another one only right below a recognized title.
  const company = companies.find((c) => fitsSite(c.name, s.email)) ?? companies.find((c) => found.title && (found.name || !who.name) && COMPANY_WORD.test(c.name) && c.i >= nearest && c.i <= nearest + 1);
  if (company) [found.company, found.companySource] = [company.name, "signature"];

  for (const line of lines) {
    if (found.company && found.title) break;
    const intro = /\b(my name is|I am|I'm|I’m|myself|this is)\s+(.{2,160})/i.exec(line);
    const said = intro?.[2]!.split(/[.!?]\s+(?=\p{Lu})/u)[0] ?? "";
    const role = /^(?:[\p{L}.'’ -]{2,40},\s*(?:an?|the)?|(?:an?|the))\s*\b([\w ./&-]{4,60}?)\s+(?:with|at|from|for|of)\b/iu.exec(said)?.[1];
    const isRole = Boolean(role && isTitle(role)) && !/this is/i.test(intro![1]!);
    if (!isRole && !isSenderName(words(said)[0]?.replace(/,$/, "") ?? "", who, false)) continue;
    if (!found.title && isRole) [found.title, found.titleSource] = [role!, "text"];
    const employer = /^(.*?)\b(?:with|at|from|of|representing)\s+([\p{Lu}\p{N}][\p{L}\p{N}&.'-]*(?: [\p{Lu}\p{N}&][\p{L}\p{N}&.'-]*){0,4})/u.exec(said);
    const name = employer?.[2]!.replace(/[.']+$/, "") ?? "";
    const forJob = /^\s+(requirement|role|position|project|job|opening)/i.test(said.slice(employer?.[0].length ?? 0));
    // Another name than in the address counts only right after the sender's name or title: "Raj from X", not "Raj, hiring for X".
    const direct = (employer?.[1] ?? "").split(/,|\band\b/).map((v) => v.trim().replace(/^(an?|the)\s+/i, "")).filter(Boolean).every((v) => isSenderName(v, who, false) || isTitle(v));
    if (!found.company && name && looksLikeCompany(name) && (fitsSite(name, s.email) || (COMPANY_WORD.test(name) && direct && !forJob))) [found.company, found.companySource] = [name, "text"];
  }
  // The company's name anywhere in the text, exactly as in the address.
  if (!found.company) {
    const label = letters(siteOfEmail(s.email).split(".")[0] ?? "");
    const all = isFreeMail(siteOfEmail(s.email)) || label.length < 4 ? [] : words(lines.join(" ").slice(0, 20_000).replace(WEB, " "));
    for (let i = 0; i < all.length && !found.company; i++) {
      for (let n = 1; n <= 4 && i + n <= all.length; n++) {
        const name = all.slice(i, i + n).join(" ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
        if (isCapital(name) && letters(name) === label) [found.company, found.companySource] = [name, "text"];
      }
    }
  }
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
  return isFreeMail(site) || SHARED_SITE.has(site) ? null : site;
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

type WithCompany = { email: string; exclusion: ExclusionReason | null; company: string | null; companySource: CompanySource | null };
const domainOf = (email: string) => email.split("@")[1] ?? "";

/** Whether a name may be passed on to colleagues. Anyone can sign with any name, so it must belong to the address (fitsSite()) or share its beginning: "Quantum Peak Technologies" and quantumpeakit.com. */
function namesSite(company: string, email: string): boolean {
  const site = siteOfEmail(email);
  if (isFreeMail(site) || SHARED_SITE.has(site)) return false;
  const label = letters(site.split(".")[0] ?? "");
  const name = letters(withoutCompanyWords(company));
  return fitsSite(company, email) || (Math.min(name.length, label.length) >= 4 && (label.startsWith(name) || name.startsWith(label)));
}

/** Someone without a company gets the one that colleagues at exactly the same domain sign with, if they all sign with the same. */
function withColleagues<T extends WithCompany>(list: T[]): T[] {
  const signed = new Map<string, string | null>(); // null: different names
  for (const s of list) {
    if (s.exclusion || !s.company || s.companySource !== "signature" || !namesSite(s.company, s.email)) continue;
    const domain = domainOf(s.email);
    const other = signed.get(domain);
    signed.set(domain, other === undefined || (other && letters(other) === letters(s.company)) ? (other ?? s.company) : null);
  }
  return list.map((s) => {
    const company = s.exclusion || s.company ? null : signed.get(domainOf(s.email));
    return company ? { ...s, company, companySource: "known_domain" } : s;
  });
}

const ownWords = (s: WithCompany) => s.companySource === "signature" || s.companySource === "text";
/** Said by the emails of one period, not by the address, so they do not undo what was read before. */
const ONE_PERIOD: readonly (ExclusionReason | null)[] = ["auto_submitted", "bulk", "transactional"];

function mergePerson(o: Suggestion, s: Suggestion): Suggestion {
  const seen = { count: s.count, lastAt: s.lastAt, lastSubject: s.lastSubject, youReplied: s.youReplied, unread: s.unread };
  const known = (o.title && o.titleSource !== "sender_name") || o.phone || ownWords(o);
  // The other address of this person gets these details: see mergeChecks().
  if (s.exclusion === "duplicate" && known && (!o.exclusion || o.exclusion === "duplicate")) return { ...o, ...seen, exclusion: "duplicate" };
  if (s.exclusion) return !o.exclusion && ONE_PERIOD.includes(s.exclusion) && known ? { ...o, ...seen } : s;
  // These two can come from an opened text, so they stay until a text is opened again. Any other reason is checked anew each time.
  if (o.exclusion && o.exclusion !== "duplicate") return (o.exclusion === "content" || o.exclusion === "bulk") && s.unread ? { ...o, ...seen } : s;
  const title = s.title && (s.titleSource !== "sender_name" || !o.title) ? s : o;
  const company = !ownWords(s) && ownWords(o) ? o : s;
  const kind = ORDER[o.kind] < ORDER[s.kind] ? o : s;
  const read = (s.title && s.titleSource !== "sender_name") || s.phone || ownWords(s);
  return {
    ...s, name: read ? (s.name ?? o.name) : (o.name ?? s.name), kind: kind.kind, confidence: kind.confidence, title: title.title, titleSource: title.titleSource,
    company: company.company, companySource: company.companySource, phone: s.phone ?? o.phone,
  };
}

/**
 * The people in `found` with what earlier checks (`old`) read about them: nothing found now never replaces something known. A company that someone's
 * own emails do not name is worked out again each time, also from colleagues found earlier, so that a renamed company or a wrong guess does not stay.
 * That happens when the person is found again, not for the rest of `old`.
 */
export function mergeChecks(old: Suggestion[], found: Suggestion[]): Suggestion[] {
  const before = new Map(old.map((s) => [s.email, s]));
  const merged = found.map((s) => {
    const o = before.get(s.email);
    before.delete(s.email);
    const m = o ? mergePerson(o, s) : s;
    const guess = !ownWords(m) && m.companySource !== "saved_company" && !KNOWN_DOMAINS.has(siteOfEmail(m.email));
    return guess ? { ...m, company: null, companySource: null } : m;
  });
  for (const d of merged.filter((m) => m.exclusion === "duplicate")) {
    const i = merged.findIndex((m) => !m.exclusion && samePerson(m, d));
    if (i >= 0) merged[i] = mergePerson({ ...d, exclusion: null }, merged[i]!);
  }
  return withColleagues([...merged, ...before.values()]).slice(0, merged.length);
}

// ---------------------------------------------------------------------------
// Duplicates and order
// ---------------------------------------------------------------------------
export const samePerson = (a: { name: string | null; email: string | null; company?: string | null; phone: string | null }, b: typeof a) => {
  if (!a.name || !b.name || letters(a.name) !== letters(b.name) || words(a.name).length < 2) return false;
  const [x, y] = [siteOfEmail(a.email ?? ""), siteOfEmail(b.email ?? "")];
  const phones = [a.phone, b.phone].map((p) => p?.replace(/\D/g, "").slice(-10));
  return (Boolean(x) && x === y && !isFreeMail(x)) || (Boolean(phones[0]) && phones[0] === phones[1]) || Boolean(a.company && b.company && letters(a.company) === letters(b.company));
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
      const base = { email: s.email, senderName: s.senderName, count: s.count, lastAt: s.lastAt, lastSubject: s.lastSubject, youReplied: s.written > 0, unread: false };
      const nothing = { name: null, title: null, titleSource: null, company: null, companySource: null };
      if (VOICE.test(s.email)) {
        // <own number>.<their number>.<code>
        const phone = formatPhone(s.senderName) ?? formatPhone(s.email.split(".")[1] ?? "");
        return { ...base, ...nothing, phone, kind: "google_voice", exclusion: "google_voice", confidence: 95 };
      }
      const read = s.readable.flatMap((id) => (texts.has(id) ? [contactExtractor(texts.get(id)!, s)] : []));
      const unread = read.length === 0 && mayOpen(s);
      const split = splitSenderName(s);
      const titled = read.find((f) => f.titleSource === "signature") ?? read.find((f) => f.title);
      const signed = read.map((f) => f.name).filter((n) => n !== null).sort((a, b) => words(b).length - words(a).length)[0];
      const found: Found = {
        // A signature with only the first name does not shorten a full name, but one with two names ends "Raj Patel Zenith Global".
        name: signed && (words(signed).length >= words(split.name).length || (words(signed).length > 1 && split.name.startsWith(`${signed} `))) ? signed : split.name || nameFromEmail(s.email),
        title: titled?.title ?? split.title,
        titleSource: titled?.titleSource ?? (split.title ? "sender_name" : null),
        ...companyResolver(s.email, read, saved),
        phone: read.find((f) => f.phone)?.phone ?? null,
        automated: read.length > 0 && read.every((f) => f.automated),
      };
      const { kind, exclusion } = senderClassifier(s, found, unread);
      if (exclusion) return { ...base, ...nothing, phone: null, kind, exclusion, confidence: ["bulk", "content", "transactional"].includes(exclusion) ? 80 : 95 };
      const confidence =
        { recruiter: 65, potential: 35, unknown: 10 }[kind as "recruiter" | "potential" | "unknown"] + (signed ? 10 : 0) + (found.company ? 10 : 0) + (found.phone ? 5 : 0) + (s.written ? 10 : 0);
      return { ...base, unread, kind, exclusion, confidence, name: found.name!.slice(0, 120).toWellFormed(), title: found.title, titleSource: found.titleSource, company: found.company, companySource: found.companySource, phone: found.phone };
    });
  return suggestionRanker(contactDeduplicator(suggestionRanker(withColleagues(list)), contacts));
}
