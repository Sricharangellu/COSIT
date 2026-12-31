import { COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import { STAGE_LABEL, type Stage } from "@/lib/stages";

/** One row of search_all() in supabase/migrations. `found_in` is empty when the title or the names show the match. `total` counts the group. */
export type SearchHit = {
  kind: "job" | "submission" | "company" | "contact";
  id: string;
  title: string;
  detail: string;
  found_in: string | null;
  /** The stage of a submission, or the type of a company. */
  stage: string | null;
  total: number;
};
export type SearchAnswer = { hits: SearchHit[] } | { failed: true };

export const SEARCH_LENGTH = 100;

/** What was typed, as it is searched for. Not the empty character and half an emoji: the database cannot store them. */
export function searchText(typed: unknown): string {
  if (typeof typed !== "string") return "";
  return typed.replace(/[\0\s]+/g, " ").trimStart().slice(0, SEARCH_LENGTH).replace(/\p{Cs}/gu, "").trimEnd();
}

/** Two characters, counted as the database counts them. */
export const longEnough = (q: string) => [...q].length >= 2;

const PAGE = { job: "jobs", submission: "submissions", company: "companies", contact: "contacts" } as const;
export const hitHref = (hit: SearchHit) => `/app/${PAGE[hit.kind]}/${hit.id}`;

const GROUPS = [
  { key: "jobs", title: "Jobs", has: (h: SearchHit) => h.kind === "job" },
  { key: "submissions", title: "Submissions", has: (h: SearchHit) => h.kind === "submission" },
  { key: "vendors", title: "Vendors", has: (h: SearchHit) => h.kind === "company" && h.stage === "vendor" },
  { key: "companies", title: "Companies", has: (h: SearchHit) => h.kind === "company" && h.stage !== "vendor" },
  { key: "contacts", title: "Recruiters and contacts", has: (h: SearchHit) => h.kind === "contact" },
] as const;
export type SearchGroup = { key: (typeof GROUPS)[number]["key"]; title: string; total: number; hits: SearchHit[] };

/** Only the groups that have hits, in the order of the screen. */
export function groupHits(hits: SearchHit[]): SearchGroup[] {
  return GROUPS.map(({ key, title, has }) => {
    const own = hits.filter(has);
    return { key, title, total: own[0]?.total ?? 0, hits: own };
  }).filter((g) => g.hits.length > 0);
}
export const totalOf = (groups: SearchGroup[]) => groups.reduce((sum, g) => sum + g.total, 0);

/** The line below the title. */
export function hitLine({ kind, detail, stage }: SearchHit): string {
  const extra = kind === "submission" ? STAGE_LABEL[stage as Stage] : kind === "company" && stage !== "vendor" ? COMPANY_KIND_LABEL[stage as CompanyKind] : null;
  return [detail, extra].filter(Boolean).join(" · ");
}

const FOUND_IN: Record<string, string> = {
  "Reference ID": "the reference ID", Location: "the location", Link: "a link", Description: "the description", Email: "the email address",
  Phone: "the phone number", Confirmation: "the confirmation number", Notes: "the notes",
};
/** Where the match is, when the row does not show it. */
export function foundIn({ found_in }: SearchHit): string | null {
  return !found_in || found_in === "Stage" ? null : `Found in ${FOUND_IN[found_in] ?? "the details"}`;
}

/** Splits a text at the words that were searched for, to make them bold. */
export function markParts(text: string, q: string): { text: string; match: boolean }[] {
  const words = q.split(" ").filter(Boolean).toSorted((a, b) => b.length - a.length).map((w) => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  if (!words.length) return [{ text, match: false }];
  // split() puts what the brackets caught at every second place.
  return text.split(new RegExp(`(${words.join("|")})`, "i")).map((part, i) => ({ text: part, match: i % 2 === 1 })).filter((p) => p.text);
}

/** The page with all results. `more`: groups to show in full. `at`: where to go on the page. */
export function searchHref(q: string, { more = [], at }: { more?: string[]; at?: string } = {}): string {
  const query = new URLSearchParams({ q, ...(more.length ? { more: more.join(",") } : {}) });
  return `/app/search?${query}${at ? `#${at}` : ""}`;
}
