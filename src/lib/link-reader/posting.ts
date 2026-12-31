import { z } from "zod";
import type { EmploymentType, RateUnit, WorkMode } from "@/lib/domain";
import { readable } from "@/lib/gmail-parse";
import { parsePay } from "@/lib/job-import";
import { understand } from "@/lib/job-score";
import { jobSchema } from "@/lib/validation";

// Reads a job from the HTML of a page. No I/O and no AI. Strangers write these pages: everything read is plain text, cut to the
// limits of the database, and every expression here takes time that grows no faster than the page.

/** Values for the job form, as its fields hold them. A value that the page does not state is absent. */
export type JobDraft = {
  title: string;
  company_name: string;
  /** The page itself. No other link is taken from a page. */
  source_url: string;
  /** The name of the site, such as "Acme Careers". Not taken for the company. */
  source: string;
  reference_id: string;
  location: string;
  work_mode: WorkMode;
  employment_type: EmploymentType;
  /** Pay in words, in any currency. The numbers are there only for US dollars an hour or a year. */
  pay_note: string;
  salary_min: string;
  salary_max: string;
  salary_unit: RateUnit;
  posted_on: string;
  description: string;
  skills: string[];
  preferred_skills: string[];
  min_years: string;
};

/** What a posting should say, in the order of the form, with the words for "Found" and "Not found". The key is the field; pay is pay_note. */
export const PART_LABEL = {
  title: "title",
  company_name: "company",
  reference_id: "reference ID",
  location: "location",
  work_mode: "work mode",
  employment_type: "type",
  pay_note: "pay",
  skills: "required skills",
  preferred_skills: "preferred skills",
  min_years: "years of experience",
  posted_on: "date posted",
  description: "description",
} as const satisfies Partial<Record<keyof JobDraft, string>>;
export type DraftPart = keyof typeof PART_LABEL;

/** "posting": data about one job. "page": only the page's title and summary. "several": a list of jobs, none chosen. "none": no job. */
export type Found = "posting" | "page" | "several" | "none";

type Json = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------
const ENTITIES = new Map(
  Object.entries({
    nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·",
    hellip: "…", trade: "™", reg: "®", copy: "©", euro: "€", pound: "£", yen: "¥", deg: "°", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ntilde: "ñ",
    auml: "ä", ouml: "ö", uuml: "ü", szlig: "ß", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", Eacute: "É",
  }),
);
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES.get(name) ?? ENTITIES.get(name.toLowerCase()) ?? all;
    const code = decimal ? Number(decimal) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

const HIDDEN = /<(?:(script|style|template)(?=[\s/>])|!--)/gi;
const CLOSING: Record<string, RegExp> = { script: /<\/script/gi, style: /<\/style/gi, template: /<\/template/gi, title: /<\/title/gi };
/** Where the closing tag starts, or -1. */
function closingOf(name: string, html: string, from: number): number {
  const close = CLOSING[name];
  close.lastIndex = from;
  return close.exec(html)?.index ?? -1;
}

/** Without scripts, styles and comments. One that never ends hides the rest, as in a browser. */
function visible(html: string): string {
  let out = "";
  let at = 0;
  HIDDEN.lastIndex = 0;
  for (let m = HIDDEN.exec(html); m; m = HIDDEN.exec(html)) {
    out += html.slice(at, m.index);
    const end = m[1] ? closingOf(m[1].toLowerCase(), html, HIDDEN.lastIndex) : html.indexOf("-->", HIDDEN.lastIndex);
    if (end < 0) return out;
    at = HIDDEN.lastIndex = m[1] ? end : end + 3;
  }
  return out + html.slice(at);
}

const HAS_TAGS = /<[a-z!/]/i;
/** Text with its paragraphs. HTML that was escaped once more, as some job sites do, is read too. */
function plainText(value: string): string {
  let text = value.slice(0, 200_000);
  if (!HAS_TAGS.test(text) && /&lt;\/?[a-z]/i.test(text)) text = decode(text);
  if (HAS_TAGS.test(text))
    text = visible(text)
      .replace(/\s+/g, " ")
      .replace(/<(?:br|\/?(?:p|div|li|ul|ol|tr|section|h[1-6]))(?=[\s/>])[^<>]*>/gi, "\n")
      .replace(/<[a-z/!][^<>]*>/gi, "");
  return readable(decode(text))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).toWellFormed().trimEnd()}…`);
/** One line of text. Objects, lists and true or false are not text. */
const line = (value: unknown, max: number) =>
  typeof value === "string" ? cut(plainText(value.slice(0, 5000)).replace(/\s+/g, " "), max) : typeof value === "number" && Number.isFinite(value) ? String(value) : "";

// ---------------------------------------------------------------------------
// The parts of the page that are read
// ---------------------------------------------------------------------------
const MAX_TAG = 10_000;
/** Goes to the end of a tag. A ">" inside a quoted value does not end it. */
function tagAt(html: string, start: number): { text: string; end: number } {
  const limit = Math.min(html.length, start + MAX_TAG);
  let quote = "";
  let before = "";
  for (let i = start; i < limit; i += 1) {
    const c = html[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === ">") return { text: html.slice(start, i), end: i + 1 };
    else if ((c === '"' || c === "'") && before === "=") quote = c;
    if (c > " ") before = c;
  }
  return { text: "", end: limit };
}
function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, name, a, b, c] of tag.matchAll(/([a-z][a-z:-]{0,29})\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    const key = name.toLowerCase();
    if (!out.has(key)) out.set(key, a ?? b ?? c ?? "");
  }
  return out;
}

function parse(text: string): unknown {
  // The second try is for line breaks inside a text, a common mistake.
  for (const tried of [text, text.replace(/[\u0000-\u001f]+/g, " ")]) {
    try {
      return JSON.parse(tried);
    } catch {}
  }
  return null;
}

const MAX_BLOCKS = 50;
const META = new Set(["og:title", "og:site_name", "og:description", "description"]);
function partsOf(html: string): { linked: unknown[]; meta: Map<string, string>; title: string } {
  const linked: unknown[] = [];
  const meta = new Map<string, string>();
  let title = "";
  const open = /<(?:(script|style|template|title|meta)(?=[\s/>])|!--)/gi;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    if (!m[1]) {
      const end = html.indexOf("-->", open.lastIndex);
      if (end < 0) break;
      open.lastIndex = end + 3;
      continue;
    }
    const name = m[1].toLowerCase();
    const tag = tagAt(html, m.index);
    open.lastIndex = tag.end;
    if (name === "meta") {
      const found = attributes(tag.text);
      const key = (found.get("property") ?? found.get("name") ?? "").toLowerCase();
      if (META.has(key) && !meta.has(key)) meta.set(key, found.get("content") ?? "");
      continue;
    }
    const end = closingOf(name, html, tag.end);
    if (end < 0) break;
    open.lastIndex = end;
    if (name === "title") title ||= html.slice(tag.end, end);
    else if (name === "script" && linked.length < MAX_BLOCKS && /^\s*application\/ld\+json/i.test(attributes(tag.text).get("type") ?? "")) linked.push(parse(html.slice(tag.end, end)));
  }
  return { linked, meta, title };
}

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const objectOf = (value: unknown): Json => listOf(value).find(isObject) ?? {};

const MAX_POSTINGS = 50;
/** The job postings, also inside a list or a graph. Not deeper than anyone writes them. */
function postingsIn(data: unknown[]): Json[] {
  const out: Json[] = [];
  let level = data;
  for (let depth = 0; depth < 8 && level.length; depth += 1) {
    const next: unknown[] = [];
    for (const node of level) {
      if (Array.isArray(node)) for (const child of node) next.push(child);
      else if (isObject(node)) {
        if (listOf(node["@type"]).some((t) => typeof t === "string" && /^(?:https?:\/\/schema\.org\/)?JobPosting$/.test(t))) {
          if (out.push(node) >= MAX_POSTINGS) return out;
        } else for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) if (node[key]) next.push(node[key]);
      }
    }
    level = next;
  }
  return out;
}

// ---------------------------------------------------------------------------
// One posting
// ---------------------------------------------------------------------------
const nameIn = (value: unknown, max: number) => {
  const first = listOf(value)[0];
  return isObject(first) ? line(first.name, max) : line(first, max);
};

function locationOf(value: unknown): string {
  const all = new Set<string>();
  for (const place of listOf(value).slice(0, 100)) {
    const address = isObject(place) ? (listOf(place.address)[0] ?? place.name) : place;
    const parts = isObject(address) ? [line(address.addressLocality, 80), line(address.addressRegion, 80), nameIn(address.addressCountry, 80)] : [line(address, 120)];
    const text = [...new Set(parts.filter(Boolean))].join(", ");
    if (text) all.add(text);
  }
  const places = [...all];
  if (places.join("; ").length <= 120) return places.join("; ");
  let kept = places.length - 1;
  while (kept > 1 && places.slice(0, kept).join("; ").length > 105) kept -= 1;
  return places.length > 1 ? `${cut(places.slice(0, kept).join("; "), 105)} and ${places.length - kept} more` : cut(places[0], 120);
}

const letters = (value: unknown) => (typeof value === "string" ? value.slice(0, 200).toLowerCase().replace(/[^a-z]/g, "") : "");
const MODES = new Map<string, WorkMode>([["telecommute", "remote"], ["remote", "remote"], ["hybrid", "hybrid"], ["onsite", "onsite"]]);
const TYPES = new Map<string, EmploymentType>([
  ["fulltime", "full_time"], ["parttime", "part_time"], ["contractor", "contract"], ["contract", "contract"],
  ["contracttohire", "contract_to_hire"], ["temptohire", "contract_to_hire"],
]);
/** The one value that is stated. Two different ones, such as full time or contract, are for the person to choose. */
function theOne<T>(known: Map<string, T>, value: unknown): T | undefined {
  const words = listOf(value).slice(0, 20).flatMap((v) => (typeof v === "string" ? v.slice(0, 500).split(/[,;|]/) : []));
  const all = new Set(words.map((w) => known.get(letters(w))).filter((v) => v !== undefined));
  return all.size === 1 ? [...all][0] : undefined;
}

const UNITS = new Map([["hour", "hour"], ["hourly", "hour"], ["year", "year"], ["yearly", "year"], ["annual", "year"], ["annually", "year"], ["month", "month"], ["monthly", "month"], ["week", "week"], ["weekly", "week"], ["day", "day"], ["daily", "day"]]);
const amount = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\s?\$?\s?\d[\d,]{0,15}(?:\.\d{1,4})?\s?$/.test(value) ? Number(value.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};
type Pay = Pick<Partial<JobDraft>, "pay_note" | "salary_min" | "salary_max" | "salary_unit">;

/** Numbers for US dollars an hour or a year in a likely size. Anything else stays in words, and nothing is converted. */
function payOf(posting: Json): Pay {
  const base = listOf(posting.baseSalary)[0];
  const pay = objectOf(base);
  const inner = isObject(base) ? listOf(pay.value)[0] : base;
  const range = isObject(inner) ? inner : pay;
  const currency = (line(pay.currency, 20) || line(range.currency, 20) || line(posting.salaryCurrency, 20)).toUpperCase();
  const unit = UNITS.get(letters(range.unitText ?? pay.unitText));
  const single = isObject(inner) ? inner.value : inner;
  const min = amount(range.minValue) ?? amount(single);
  const max = amount(range.maxValue) ?? amount(single);
  if (min === null && max === null) {
    const words = typeof single === "string" ? line(single, 200) : "";
    if (!/[1-9]/.test(words)) return {};
    const note = [words.toUpperCase().includes(currency) ? "" : currency, words, unit ? `per ${unit}` : ""].filter(Boolean).join(" ");
    const read = parsePay(note);
    return { pay_note: note, ...(read && { salary_min: String(read.min), salary_max: String(read.max), salary_unit: read.unit }) };
  }
  const numbers = [...new Set([min, max])].flatMap((n) => (n === null ? [] : [n.toLocaleString("en-US")]));
  const words = min === null ? `up to ${numbers[0]}` : max === null ? `from ${numbers[0]}` : numbers.join(" to ");
  const note = cut([currency, words, unit ? `per ${unit}` : ""].filter(Boolean).join(" "), 300);
  const likely = [min, max].every((n) => n === null || (unit === "hour" ? n < 1000 : n >= 10_000 && n < 100_000_000));
  if (currency !== "USD" || (unit !== "hour" && unit !== "year") || !likely || (min !== null && max !== null && min > max)) return { pay_note: note };
  return { pay_note: note, ...(min !== null && { salary_min: String(min) }), ...(max !== null && { salary_max: String(max) }), salary_unit: unit === "hour" ? "hourly" : "annual" };
}

function referenceOf(value: unknown): string {
  const first = listOf(value)[0];
  const id = isObject(first) ? line(first.value, 120) : line(first, 120);
  return /^https?:/i.test(id) ? "" : id;
}

/** Without what is empty, so that an unknown value is absent. */
function stated(all: { [K in keyof JobDraft]?: JobDraft[K] | "" | undefined }): Partial<JobDraft> {
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined && v.length > 0)) as Partial<JobDraft>;
}

function fieldsOf(posting: Json): Partial<JobDraft> {
  const day = typeof posting.datePosted === "string" ? posting.datePosted.trim().slice(0, 10) : "";
  const months = objectOf(posting.experienceRequirements).monthsOfExperience;
  const years = (amount(months) ?? 0) / 12;
  return stated({
    title: line(posting.title, 160),
    company_name: nameIn(posting.hiringOrganization, 160),
    reference_id: referenceOf(posting.identifier),
    location: locationOf(posting.jobLocation),
    work_mode: theOne(MODES, posting.jobLocationType),
    employment_type: theOne(TYPES, posting.employmentType),
    ...payOf(posting),
    posted_on: z.iso.date().safeParse(day).success ? day : "",
    description: typeof posting.description === "string" ? cut(plainText(posting.description), 20_000) : "",
    min_years: years > 0 && years <= 60 ? String(Math.round(years * 10) / 10) : "",
  });
}

/** The one posting this page is about. A list of jobs gives several, unless the address says which one is meant. */
function choose(postings: Json[], page: URL): Partial<JobDraft> | "several" | null {
  const linkOf = (p: Json) => {
    const link = p.url ?? p["@id"];
    return typeof link === "string" && link.length <= 2000 && URL.canParse(link, page) ? new URL(link, page) : null;
  };
  const inAddress = new Set(`${page.pathname}${page.search}`.toLowerCase().split(/[/?&=]/).filter(Boolean));
  const ways: ((p: Json, fields: Partial<JobDraft>) => boolean)[] = [
    () => true,
    (p) => {
      const link = linkOf(p);
      return link !== null && link.host === page.host && link.pathname === page.pathname && link.search === page.search;
    },
    (_, fields) => fields.reference_id !== undefined && inAddress.has(fields.reference_id.toLowerCase()),
  ];
  const read = postings.map((posting) => ({ posting, fields: fieldsOf(posting) }));
  for (const way of ways) {
    const left = new Map(read.filter((r) => way(r.posting, r.fields)).map((r) => [JSON.stringify(r.fields), r.fields]));
    if (left.size === 1) return [...left.values()][0];
  }
  return postings.length ? "several" : null;
}

/** Titles of pages that stand in the way of a posting. */
const NOT_A_JOB =
  /^(?:(?:please )?(?:sign|log)[ -]?in(?: to\b| page\b| required\b| ?[-|–—:·!.,]| ?$)|access denied|(?:403 )?forbidden|just a moment|attention required|are you (?:a )?human|security check ?$|verify(?:ing)? you are human|page not found|not found|error(?: \d| ?$)|40[134]\b)/i;

/**
 * What a page says about a job, and which parts it does not state (keys of PART_LABEL). First its JobPosting data, then its title
 * and summary. Nothing is guessed: a value that is unclear is missing.
 */
export function readPosting(html: string, url: URL): { fields: Partial<JobDraft>; missing: DraftPart[]; found: Found } {
  const { linked, meta, title } = partsOf(html);
  const chosen = choose(postingsIn(linked), url);
  const link = jobSchema.shape.source_url.safeParse(url.href);
  const about = stated({
    source_url: link.success && link.data ? link.data : "",
    source: line(meta.get("og:site_name"), 120),
  });
  let fields: Partial<JobDraft> = about;
  let found: Found = chosen === "several" ? "several" : "none";
  if (chosen !== "several") {
    const pageTitle = line(meta.get("og:title"), 160) || line(title, 160);
    const page: Partial<JobDraft> =
      pageTitle && !NOT_A_JOB.test(pageTitle)
        ? stated({ title: pageTitle, description: cut(plainText(meta.get("og:description") || meta.get("description") || ""), 20_000) })
        : {};
    if (chosen) found = "posting";
    else if (page.title) found = "page";
    fields = { ...about, ...page, ...chosen };
    const read = understand(fields.description ?? "");
    fields = {
      ...stated({ skills: read.required, preferred_skills: read.preferred, min_years: read.years ? String(read.years) : "" }),
      ...fields,
    };
  }
  return { fields, missing: (Object.keys(PART_LABEL) as DraftPart[]).filter((part) => fields[part] === undefined), found };
}
