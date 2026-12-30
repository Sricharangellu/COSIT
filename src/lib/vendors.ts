import type { BadgeTone } from "@/components/ui";
import { emailKey, phoneKey } from "@/lib/crm";
import type { CompanyKind } from "@/lib/domain";
import type { Activity, Company, CompanyListRow, Contact } from "@/lib/types";

// Vendors, other companies and the people there. No I/O here.

export type Relationship = NonNullable<Company["relationship"]>;
/** Mirrors the check on companies.relationship. Empty in the database: not set. */
export const RELATIONSHIPS = ["active", "preferred", "paused", "avoid"] as const satisfies readonly Relationship[];
export const RELATIONSHIP_LABEL: Record<Relationship, string> = { active: "Active", preferred: "Preferred", paused: "Paused", avoid: "Do not use" };
export const RELATIONSHIP_TONE: Record<Relationship, BadgeTone> = { active: "slate", preferred: "green", paused: "amber", avoid: "amber" };

/** The tabs of the list. */
export const COMPANY_KIND_PLURAL: Record<CompanyKind, string> = { vendor: "Vendors", client: "End clients", employer: "Direct employers" };

/** "1 submission", "2 submissions". */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const staying = (whose: string, parts: string[]) => (parts.length ? `${whose} ${parts.join(", ")} and history stay.` : `${whose} history stays.`);
const stillOpen = (n: number) => (n ? ` ${count(n, "submission")} ${n === 1 ? "is" : "are"} still open.` : "");

export function archiveCompanyQuestion(c: Pick<CompanyListRow, "name" | "kind" | "submission_count" | "open_submission_count" | "recruiter_count">, jobs: number): string {
  const vendor = c.kind === "vendor";
  const parts = [
    c.submission_count ? count(c.submission_count, "submission") : "",
    jobs ? count(jobs, "job") : "",
    c.recruiter_count ? count(c.recruiter_count, vendor ? "recruiter" : "contact") : "",
  ].filter(Boolean);
  return `Archive ${c.name}? It leaves the ${vendor ? "vendor" : "company"} lists and pickers. ${staying("Its", parts)}${stillOpen(c.open_submission_count)}`;
}

export function archiveContactQuestion(name: string, submissions: number, open: number): string {
  return `Archive ${name}? This person leaves the contact lists and pickers. ${staying("Their", submissions ? [count(submissions, "submission")] : [])}${stillOpen(open)}`;
}

// ---- the same person twice ----------------------------------------------------------------------------------------
type Person = Partial<Pick<Contact, "full_name" | "email" | "phone">>;
const words = (name: string) => name.trim().split(/\s+/);
const nameKey = (name: string | undefined) => (name ? words(name).join(" ").toLowerCase() : null);

/** Why two contacts may be the same person, the surest reason first. Never enough to merge them. */
export function contactReasons(next: Person, saved: Person): string[] {
  const same = (key: (p: Person) => string | null) => key(next) !== null && key(next) === key(saved);
  return [
    ...(same((p) => emailKey(p.email ?? null)) ? ["same email"] : []),
    ...(same((p) => phoneKey(p.phone ?? null)) ? ["same phone"] : []),
    ...(same((p) => nameKey(p.full_name)) ? ["same name"] : []),
  ];
}

/** An or() filter for contacts that could be this person. contactReasons() decides. Null: nothing to compare. */
export function contactFilter(next: Person): string | null {
  // Regular expressions, because `*` in a like pattern means "any text" to PostgREST. Capitals do not count.
  const literal = (text: string) => text.replace(/[\\^$.|?*+()[\]{}-]/g, "\\$&");
  const matches = (column: string, pattern: string) => `${column}.imatch."${pattern.replace(/[\\"]/g, "\\$&")}"`;
  const phone = phoneKey(next.phone ?? null);
  const parts = [
    ...(next.email?.trim() ? [matches("email", `^${literal(next.email.trim())}$`)] : []),
    ...(phone ? [matches("phone", phone.split("").join("\\D*"))] : []),
    ...(next.full_name?.trim() ? [matches("full_name", `^\\s*${words(next.full_name).map(literal).join("\\s+")}\\s*$`)] : []),
  ];
  return parts.length ? parts.join(",") : null;
}

// ---- where a person worked before ---------------------------------------------------------------------------------
type Named = { id: string; name: string };
/** The words of note_company_change() in supabase/migrations, which writes a note on the old company at every change. */
const MOVED = / (moved from .+ to .+|no longer works at .+)\.$/;

/** The latest move first. */
export function earlierCompanies(now: string | null, notes: (Pick<Activity, "kind" | "summary" | "occurred_at"> & { company: Named | null })[]): (Named & { until: string })[] {
  const found = new Map<string, Named & { until: string }>();
  for (const n of notes.toSorted((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))) {
    if (n.kind === "note" && n.company && MOVED.test(n.summary) && !found.has(n.company.id)) found.set(n.company.id, { ...n.company, until: n.occurred_at });
  }
  return [...found.values()].filter((c) => c.id !== now);
}

// ---- submissions --------------------------------------------------------------------------------------------------
/** The same words as submissionMarks() on the job page. `number` is that of submission_list. */
export function submissionMark(number: number | null, exception: boolean): string | null {
  const n = number ?? 1;
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const numbered = n > 1 ? `${n}${(!teen && { 1: "st", 2: "nd", 3: "rd" }[n % 10]) || "th"} submission` : null;
  return exception ? ["Exception", numbered].filter(Boolean).join(": ") : numbered;
}
