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
const SENT_TO_CLIENT: ReadonlySet<SubmissionStatus> = new Set([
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
 * Returns the ids of the submissions that conflict, or an empty array.
 */
export function findDuplicateSubmissions<T extends SubmissionLike>(submissions: T[]): T[] {
  const sent = submissions.filter((s) => SENT_TO_CLIENT.has(s.status));
  return sent.length > 1 ? sent : [];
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
  /** Share of sent submissions that reached at least an interview. */
  interviewRate: number | null;
  /** Share of interviews that reached at least an offer. */
  offerRate: number | null;
};

const REACHED_INTERVIEW: ReadonlySet<SubmissionStatus> = new Set(["interviewing", "offer", "accepted"]);
const REACHED_OFFER: ReadonlySet<SubmissionStatus> = new Set(["offer", "accepted"]);

export function pipelineStats(submissions: { status: SubmissionStatus }[]): PipelineStats {
  const byStatus = Object.fromEntries(SUBMISSION_STATUSES.map((s) => [s, 0])) as Record<
    SubmissionStatus,
    number
  >;
  let sent = 0;
  let interviews = 0;
  let offers = 0;
  for (const { status } of submissions) {
    byStatus[status] += 1;
    if (SENT_TO_CLIENT.has(status) || status === "rejected") sent += 1;
    if (REACHED_INTERVIEW.has(status)) interviews += 1;
    if (REACHED_OFFER.has(status)) offers += 1;
  }
  const active = submissions.filter(
    (s) => !CLOSED_STATUSES.includes(s.status) && s.status !== "accepted",
  ).length;
  return {
    total: submissions.length,
    byStatus,
    active,
    interviewRate: sent > 0 ? interviews / sent : null,
    offerRate: interviews > 0 ? offers / interviews : null,
  };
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

export function taskState(task: TaskLike, now: Date = new Date()): "done" | "overdue" | "today" | "upcoming" | "someday" {
  if (task.completed_at) return "done";
  if (!task.due_at) return "someday";
  const due = new Date(task.due_at);
  if (due.getTime() < now.getTime()) {
    return sameDay(due, now) ? "today" : "overdue";
  }
  return sameDay(due, now) ? "today" : "upcoming";
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

/** Contacts you have not spoken to in a while are worth a check-in. */
export function needsFollowUp(lastContactedAt: string | null, now: Date = new Date(), days = 14): boolean {
  if (!lastContactedAt) return true;
  return now.getTime() - new Date(lastContactedAt).getTime() > days * 24 * 60 * 60 * 1000;
}
