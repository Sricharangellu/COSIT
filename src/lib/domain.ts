import { dayKey } from "@/lib/timezone";

// Pure domain logic and shared types. No I/O here, so it is easy to unit test.

export const COMPANY_KINDS = ["vendor", "client", "employer"] as const;
export type CompanyKind = (typeof COMPANY_KINDS)[number];
export const COMPANY_KIND_LABEL: Record<CompanyKind, string> = {
  vendor: "Staffing vendor",
  client: "End client",
  employer: "Direct employer",
};

export const EMPLOYMENT_TYPES = ["contract", "contract_to_hire", "full_time", "part_time"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  contract: "Contract",
  contract_to_hire: "Contract to hire",
  full_time: "Full time",
  part_time: "Part time",
};

export const WORK_MODES = ["onsite", "hybrid", "remote"] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const WORK_MODE_LABEL: Record<WorkMode, string> = {
  onsite: "Onsite",
  hybrid: "Hybrid",
  remote: "Remote",
};

export const JOB_STATUSES = ["open", "on_hold", "closed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  open: "Open",
  on_hold: "On hold",
  closed: "Closed",
};

export const SUBMISSION_STATUSES = [
  "prospect",
  "submitted",
  "screening",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export const SUBMISSION_STATUS_LABEL: Record<SubmissionStatus, string> = {
  prospect: "Prospect",
  submitted: "Submitted",
  screening: "Screening",
  interviewing: "Interviewing",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};
/** Columns shown on the pipeline board, in order. */
export const PIPELINE_COLUMNS: SubmissionStatus[] = [
  "prospect",
  "submitted",
  "screening",
  "interviewing",
  "offer",
  "accepted",
];
export const CLOSED_STATUSES: SubmissionStatus[] = ["rejected", "withdrawn"];

/** Statuses meaning the candidate's profile has actually gone to the client via this vendor. */
export const SENT_TO_CLIENT: ReadonlySet<SubmissionStatus> = new Set([
  "submitted",
  "screening",
  "interviewing",
  "offer",
  "accepted",
]);

export const RATE_UNITS = ["hourly", "annual"] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

export const RTR_STATUSES = ["not_requested", "pending", "signed", "declined"] as const;
export type RtrStatus = (typeof RTR_STATUSES)[number];
export const RTR_LABEL: Record<RtrStatus, string> = {
  not_requested: "Not requested",
  pending: "Pending",
  signed: "Signed",
  declined: "Declined",
};

export const ACTIVITY_KINDS = ["note", "call", "email", "meeting"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  note: "Note",
  call: "Call",
  email: "Email",
  meeting: "Meeting",
};

export type SubmissionLike = {
  id: string;
  status: SubmissionStatus;
  vendor_id: string | null;
};

/**
 * A duplicate submission is when the same job (same end client) has been sent to the
 * client by more than one route. Clients often reject candidates who arrive twice.
 * An exception through the same vendor is no second route. Returns the submissions that conflict, or an empty array.
 */
export function findDuplicateSubmissions<T extends SubmissionLike>(submissions: T[]): T[] {
  const sent = submissions.filter((s) => SENT_TO_CLIENT.has(s.status));
  return new Set(sent.map((s) => s.vendor_id)).size > 1 ? sent : [];
}

/**
 * Before moving a submission into a "sent to client" status, warn if another route
 * for the same job has already been sent.
 */
export function wouldDuplicate<T extends SubmissionLike>(
  submissions: T[],
  submissionId: string,
  nextStatus: SubmissionStatus,
): T | null {
  if (!SENT_TO_CLIENT.has(nextStatus)) return null;
  return submissions.find((s) => s.id !== submissionId && SENT_TO_CLIENT.has(s.status)) ?? null;
}

export type PipelineStats = {
  total: number;
  byStatus: Record<SubmissionStatus, number>;
  active: number;
};

/** Counts by current status. No rates: a rejected submission does not say whether there was an interview first. */
export function pipelineStats(submissions: { status: SubmissionStatus }[]): PipelineStats {
  const byStatus = Object.fromEntries(SUBMISSION_STATUSES.map((s) => [s, 0])) as Record<
    SubmissionStatus,
    number
  >;
  for (const { status } of submissions) byStatus[status] += 1;
  const active = submissions.filter(
    (s) => !CLOSED_STATUSES.includes(s.status) && s.status !== "accepted",
  ).length;
  return { total: submissions.length, byStatus, active };
}

/** The submission that got furthest. A closed one only when no other is left. */
export function furthestSubmission<T extends { status: SubmissionStatus }>(submissions: T[]): T | undefined {
  const order: SubmissionStatus[] = ["withdrawn", "rejected", ...PIPELINE_COLUMNS];
  return submissions.toSorted((a, b) => order.indexOf(b.status) - order.indexOf(a.status))[0];
}

/**
 * A PostgREST `or` filter for rows with this text in any of the columns. Every character counts as typed, except `*`:
 * PostgREST reads it as "any text" and cannot escape it, so here it matches any one character.
 */
export function containsText(columns: string[], text: string): string {
  const pattern = `%${text.replace(/[%_\\]/g, "\\$&").replaceAll("*", "_")}%`;
  const quoted = `"${pattern.replace(/[\\"]/g, "\\$&")}"`;
  return columns.map((c) => `${c}.ilike.${quoted}`).join(",");
}

export function formatRate(rate: number | string | null, unit: RateUnit = "hourly"): string {
  if (rate === null || rate === "") return "—";
  const n = typeof rate === "string" ? Number(rate) : rate;
  if (!Number.isFinite(n)) return "—";
  const money = n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: unit === "hourly" ? 2 : 0,
  });
  return unit === "hourly" ? `${money}/hr` : `${money}/yr`;
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

export type TaskLike = { due_at: string | null; completed_at: string | null };

export function taskState(
  task: TaskLike,
  now: Date = new Date(),
  timeZone?: string,
): "done" | "overdue" | "today" | "upcoming" | "someday" {
  if (task.completed_at) return "done";
  if (!task.due_at) return "someday";
  const due = new Date(task.due_at);
  if (dayKey(due, timeZone) === dayKey(now, timeZone)) return "today";
  return due.getTime() < now.getTime() ? "overdue" : "upcoming";
}

/** Contacts you have not spoken to in a while are worth a check-in. */
export function needsFollowUp(lastContactedAt: string | null, now: Date = new Date(), days = 14): boolean {
  if (!lastContactedAt) return true;
  return now.getTime() - new Date(lastContactedAt).getTime() > days * 24 * 60 * 60 * 1000;
}
