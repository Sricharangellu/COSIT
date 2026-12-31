import { CLOSED_STATUSES, type SubmissionStatus } from "@/lib/domain";
import { statusLabel } from "@/lib/stages";
import type { INTERVIEW_KINDS, INTERVIEW_STATUSES } from "@/lib/recruiting";

// Interviews of one person's submissions. No I/O here. The database enforces the rules with guard_step() and advance_submission() in
// supabase/migrations/20261225000000_recruiting.sql; keep them in sync.

export type InterviewKind = (typeof INTERVIEW_KINDS)[number];
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];
export type Interview = {
  id: string;
  starts_at: string;
  kind: InterviewKind;
  interviewer: string | null;
  round: string | null;
  status: InterviewStatus;
  notes: string | null;
  updated_at: string;
};

/** The words the timeline uses too. */
export const INTERVIEW_RESULT_LABEL: Record<InterviewStatus, string> = { scheduled: "Scheduled", completed: "Completed", cancelled: "Cancelled", no_show: "Missed" };

/** Why a submission cannot get a new interview now, or null. Mirrors guard_step(). */
export function noInterviewReason(status: SubmissionStatus): string | null {
  if (status === "prospect") return "Interviews need a submission that was sent. Set its status to Submitted first.";
  if (status === "accepted" || CLOSED_STATUSES.includes(status))
    return `This submission is closed (${statusLabel(status)}), so it cannot get a new interview. Change its status first.`;
  return null;
}

/** A moment as the value of a datetime-local field: "2027-01-05T14:30". */
export function localValue(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(value));
  const n = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${n("year").padStart(4, "0")}-${n("month")}-${n("day")}T${n("hour")}:${n("minute")}`;
}

const DAY = 86_400_000;
const INVALID = { error: "Enter a valid date and time" };

/**
 * Reads the value of a datetime-local field in the person's zone. `before` is the saved moment: an unchanged field keeps it exactly.
 * An hour that the clocks skip is refused. Of an hour that comes twice, it is the first one.
 */
export function interviewTime(value: string, timeZone: string, before?: string): { iso: string; error?: undefined } | { iso?: undefined; error: string } {
  if (before && value === localValue(before, timeZone)) return { iso: before };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return INVALID;
  const wall = Date.parse(`${value}Z`);
  // A date such as February 30 becomes another one. A year such as 0202 is a slip.
  if (Number.isNaN(wall) || new Date(wall).toISOString().slice(0, 16) !== value || value < "2000") return INVALID;
  // The clock on the wall the day before and after gives both possible distances from UTC.
  const moments = [wall - DAY, wall + DAY]
    .map((near) => wall - (Date.parse(`${localValue(new Date(near).toISOString(), timeZone)}Z`) - near))
    .filter((moment) => localValue(new Date(moment).toISOString(), timeZone) === value);
  return moments.length ? { iso: new Date(Math.min(...moments)).toISOString() } : { error: "This time does not exist: the clocks go forward then. Choose another time." };
}

/** "Jan 5, 2:30 PM CST" */
export function showInterviewTime(value: string, timeZone: string): string {
  const date = new Date(value);
  const year = (d: Date) => d.toLocaleString("en-US", { year: "numeric", timeZone });
  return date.toLocaleString("en-US", {
    timeZone, month: "short", day: "numeric", year: year(date) === year(new Date()) ? undefined : "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}
