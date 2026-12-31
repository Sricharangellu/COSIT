import { z } from "zod";
import { CLOSED_STATUSES, SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/domain";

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

/** What to call the later submissions of one job through the same vendor. The first one has no mark. `rows`: all submissions of the job. */
export function submissionMarks(rows: (RouteRow & { duplicate_reason: string | null })[]): Map<string, string> {
  const marks = new Map<string, string>();
  const count = new Map<string | null, number>();
  for (const s of rows.toSorted(newestFirst).reverse()) {
    const n = (count.get(s.vendor_id) ?? 0) + 1;
    count.set(s.vendor_id, n);
    const numbered = n > 1 ? `${ordinal(n)} submission` : null;
    if (s.duplicate_reason) marks.set(s.id, numbered ? `Exception: ${numbered}` : "Exception");
    else if (numbered) marks.set(s.id, numbered);
  }
  return marks;
}

/** The name of every vendor, once however often it was used. `direct` stands for an application without one. */
export function routeNames(rows: { vendor_id: string | null; vendor: { name: string } | null }[], direct: string): string[] {
  return [...new Map(rows.map((r) => [r.vendor_id, r.vendor?.name ?? direct])).values()];
}

/** Where a submission is shown. */
export const submissionHref = (s: { id: string; job_id: string }) => `/app/jobs/${s.job_id}#submission-${s.id}`;
