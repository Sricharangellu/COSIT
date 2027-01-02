import { z } from "zod";
import { CLOSED_STATUSES, SENT_TO_CLIENT, SUBMISSION_STATUSES, type RtrStatus, type SubmissionStatus } from "@/lib/domain";

// One active submission per job and vendor, and exceptions with a reason. No I/O here. The database enforces the same rule with
// guard_active_submission() in supabase/migrations/20261230000000_submission_integrity.sql; keep them in sync.

export const isActive = (s: { status: SubmissionStatus }) => !CLOSED_STATUSES.includes(s.status);
export const ACTIVE_STATUSES = SUBMISSION_STATUSES.filter((status) => isActive({ status }));

export type RouteRow = { id: string; status: SubmissionStatus; vendor_id: string | null; created_at: string };

/** Newest first. The times are compared as the text the database gave, which is finer than a Date. */
const newestFirst = (a: RouteRow, b: RouteRow) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0);

/** The others that took the same way to the job: the same vendor, or also without one. Active ones first, each group newest first. */
export function onRoute<T extends RouteRow>(rows: T[], next: { id?: string; vendor_id: string | null }): T[] {
  const same = rows.filter((r) => r.id !== next.id && r.vendor_id === next.vendor_id).sort(newestFirst);
  return [...same.filter(isActive), ...same.filter((r) => !isActive(r))];
}

/** The newest active one on the same route; else the newest closed one; else null. */
export function sameRoute<T extends RouteRow>(rows: T[], next: { id?: string; vendor_id: string | null }): { kind: "active" | "closed"; row: T } | null {
  const row = onRoute(rows, next)[0];
  return row ? { kind: isActive(row) ? "active" : "closed", row } : null;
}

export type RtrRow = Pick<RouteRow, "status" | "vendor_id"> & { rtr: RtrStatus; rtr_expires_on: string | null };
type Holder = RtrRow & { id: string; vendor: { name: string } | null };

/** A signed right to represent that still counts. `today`: YYYY-MM-DD in the person's time zone. The last day counts too. */
const inForce = (s: RtrRow, today: string) => isActive(s) && s.vendor_id !== null && s.rtr === "signed" && (!s.rtr_expires_on || s.rtr_expires_on >= today);
/** How far the vendor got to represent the person: not at all, asked, signed. */
const rtrLevel = (s: RtrRow, today: string) => (inForce(s, today) ? 2 : isActive(s) && s.vendor_id !== null && s.rtr === "pending" ? 1 : 0);

/** The others that took another way to the same job and hold a signed RTR, or sent the person already. */
export const rtrHolders = <T extends Holder>(rows: T[], next: { id?: string; vendor_id: string | null }, today: string): T[] =>
  rows.filter((r) => r.id !== next.id && r.vendor_id !== next.vendor_id && (SENT_TO_CLIENT.has(r.status) || inForce(r, today)));

/** Whether this save takes the vendor a step further: RTR pending, RTR signed, or sent. Also with another vendor, and when it opens again. */
export function rtrStep(next: RtrRow, before: RtrRow | undefined, today: string): "pending" | "signed" | "sent" | null {
  if (SENT_TO_CLIENT.has(next.status) && !(before && SENT_TO_CLIENT.has(before.status))) return "sent";
  const [to, from] = [rtrLevel(next, today), before && before.vendor_id === next.vendor_id ? rtrLevel(before, today) : 0];
  return to > from ? (to === 2 ? "signed" : "pending") : null;
}

const WHY = {
  pending: "If this vendor sends you too, you arrive twice, and many clients reject that. Decide before you sign.",
  signed: "If this vendor sends you too, you arrive twice, and many clients reject that.",
  sent: "Many clients reject candidates who arrive twice.",
};
/** One way of writing it: the answer is compared line by line. */
const oneLine = (name: string) => name.replace(/\s+/g, " ").trim();
/** What one of rtrHolders() has, in words. */
export const holds = (r: Holder, day: (value: string) => string): string => {
  const who = r.vendor ? oneLine(r.vendor.name) : "Another vendor";
  if (SENT_TO_CLIENT.has(r.status)) return r.vendor_id ? `${who} already sent you to this job.` : "You already applied directly to this job.";
  return `${who} has your signed right to represent (RTR) for this job${r.rtr_expires_on ? ` until ${day(r.rtr_expires_on)}` : ", without an end date"}.`;
};

/**
 * What to ask when a second vendor gets the RTR for a job, one line for each vendor and one with the reason, which differs for each step: a yes
 * to one step is no yes to the next. null: nothing to ask. Ask, never block.
 */
export function rtrQuestion(rows: Holder[], next: RtrRow & { id?: string }, before: RtrRow | undefined, today: string, day: (value: string) => string): string[] | null {
  const step = rtrStep(next, before, today);
  // Who sent the person already is a question of its own when this one is being sent.
  const found = step ? rtrHolders(rows, next, today).filter((r) => step !== "sent" || !SENT_TO_CLIENT.has(r.status)) : [];
  return step && found.length ? [...new Set(found.map((r) => holds(r, day))), WHY[step]] : null;
}

export const duplicateReasonSchema = z
  .string()
  .trim()
  .min(1, "Write a reason, or cancel.")
  .min(3, "Write at least 3 characters")
  .max(500, "Must be 500 characters or fewer");

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && { 1: "st", 2: "nd", 3: "rd" }[n % 10]) || "th"}`;
}

/** "2nd submission", "Exception: 2nd submission" or "Exception". `number`: which one it is through the same vendor. The first has no mark. */
export function submissionMark(number: number | null, exception: boolean): string | null {
  const numbered = (number ?? 1) > 1 ? `${ordinal(number!)} submission` : null;
  return exception ? ["Exception", numbered].filter(Boolean).join(": ") : numbered;
}

/** What to call the later submissions of one job through the same vendor. The first one has no mark. `rows`: all submissions of the job. */
export function submissionMarks(rows: (RouteRow & { duplicate_reason: string | null })[]): Map<string, string> {
  const marks = new Map<string, string>();
  const count = new Map<string | null, number>();
  for (const s of rows.toSorted(newestFirst).reverse()) {
    const n = (count.get(s.vendor_id) ?? 0) + 1;
    count.set(s.vendor_id, n);
    const mark = submissionMark(n, Boolean(s.duplicate_reason));
    if (mark) marks.set(s.id, mark);
  }
  return marks;
}

/** The name of every vendor, once however often it was used. `direct` stands for an application without one. */
export function routeNames(rows: { vendor_id: string | null; vendor: { name: string } | null }[], direct: string): string[] {
  return [...new Map(rows.map((r) => [r.vendor_id, r.vendor?.name ?? direct])).values()];
}

/**
 * The first submission of the job through the same vendor, for an exception or a new attempt that came later. null: this is the first one.
 * Without a vendor only what was recorded counts: a direct application looks the same as one whose vendor was deleted.
 */
export function firstOnRoute<T extends RouteRow & { duplicate_of: string | null }>(rows: T[], s: T): T | null {
  if (s.vendor_id !== null) return onRoute(rows, s).filter((r) => newestFirst(s, r) < 0).sort(newestFirst).at(-1) ?? null;
  let first: T | null = null;
  const seen = new Set([s.id]);
  for (let next = s.duplicate_of; next && !seen.has(next); next = first?.duplicate_of ?? null) {
    const found = rows.find((r) => r.id === next);
    if (!found) break;
    seen.add(next);
    first = found;
  }
  return first;
}

/** The page of a submission. `from`: the address of the list it is opened from, with its filters. "Back" on the page then goes there. */
export const submissionHref = (s: { id: string; job_id?: string }, from?: string) => `/app/submissions/${s.id}${from ? `?from=${encodeURIComponent(from)}` : ""}`;

const LISTS: Record<string, string> = {
  "": "Dashboard", "/submissions": "Submissions", "/pipeline": "Pipeline", "/today": "Today", "/tasks": "Tasks", "/jobs": "Jobs",
  "/companies": "Companies", "/contacts": "Contacts", "/search": "Search",
};
const RECORDS: Record<string, string> = { "/companies": "Vendor", "/contacts": "Contact", "/jobs": "Job" };

/** The way back that `from` of submissionHref() names. The address can hold anything, so only pages of COSIT itself count. */
export function backTo(from: unknown): { href: string; label: string } | null {
  if (typeof from !== "string" || from.length > 4000) return null;
  const parts = /^\/app(\/[a-z]+)?(\/[0-9a-f-]{36})?(\?[^#\\\s]*)?$/.exec(from);
  if (!parts) return null;
  const labels = parts[2] ? RECORDS : LISTS;
  const page = parts[1] ?? "";
  if (!parts[2] && page === "/companies" && /[?&]kind=(in:)?vendor(&|$)/.test(from)) return { href: from, label: "Vendors" };
  return Object.hasOwn(labels, page) ? { href: from, label: labels[page]! } : null;
}
