import { CLOSED_STATUSES, SUBMISSION_STATUS_LABEL, type EmploymentType, type JobStatus, type RateUnit, type SubmissionStatus, type WorkMode } from "@/lib/domain";
import { dayKey, localToIso } from "@/lib/timezone";

// Personal job search. No I/O here. Mirrors supabase/migrations/20261227000000_job_search.sql and
// 20261228000000_job_intake.sql and 20261229000000_resume_files.sql; keep them in sync.

/** Before applying. Once a submission is sent, its status is the stage. */
export const JOB_STAGES = ["discovered", "analyzing", "qualified", "approved", "skipped"] as const;
export type JobStage = (typeof JOB_STAGES)[number];
export const JOB_STAGE_LABEL: Record<JobStage, string> = {
  discovered: "Discovered",
  analyzing: "Analyzing",
  qualified: "Qualified",
  approved: "Approved",
  skipped: "Skipped",
};

/** Levels a job title can state. Mirrors the check on search_preferences.levels. */
export const LEVELS = ["junior", "senior", "staff", "principal", "manager"] as const;
export type SeniorityLevel = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<SeniorityLevel, string> = { junior: "Junior", senior: "Senior or lead", staff: "Staff", principal: "Principal", manager: "Manager" };

export const RESUME_KINDS = ["master", "role", "job"] as const;
export type ResumeKind = (typeof RESUME_KINDS)[number];
export const RESUME_KIND_LABEL: Record<ResumeKind, string> = { master: "Master", role: "For a role", job: "For one job" };
export const MAX_RESUME_BYTES = 1_048_576;

export const FACT_KINDS = ["skill", "experience", "project", "education", "certification", "achievement", "other"] as const;
export type FactKind = (typeof FACT_KINDS)[number];
export const FACT_KIND_LABEL: Record<FactKind, string> = {
  skill: "Skill",
  experience: "Experience",
  project: "Project",
  education: "Education",
  certification: "Certificate",
  achievement: "Achievement",
  other: "Other",
};

export const QUESTION_KINDS = ["technical", "coding", "system_design", "ai_ml", "llm", "behavioral", "other"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export type Resume = {
  id: string;
  name: string;
  kind: ResumeKind;
  target_role: string | null;
  job_id: string | null;
  reason: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Never changes once saved. */
export type ResumeVersion = {
  id: string;
  resume_id: string;
  number: number;
  based_on: string | null;
  change_note: string;
  content: string | null;
  file_name: string | null;
  file_type: "pdf" | "docx" | null;
  file_size: number | null;
  file_sha256: string | null;
  created_at: string;
};

/** Counts as true only when `confirmed_at` is set. */
export type ProfileFact = {
  id: string;
  kind: FactKind;
  title: string;
  details: string | null;
  skills: string[];
  years: number | null;
  evidence: string | null;
  origin: "person" | "ai";
  confirmed_at: string | null;
};

/** Empty means "no preference given". */
export type SearchPreferences = {
  roles: string[];
  locations: string[];
  work_modes: WorkMode[];
  employment_types: EmploymentType[];
  min_pay: number | null;
  pay_unit: RateUnit;
  minutes_per_day: number | null;
  follow_up_days: number;
  weights: Partial<Record<string, number>>;
  years_experience: number | null;
  levels: SeniorityLevel[];
};

export type JobEvent = { id: number; job_id: string; submission_id: string | null; created_at: string } & (
  | { kind: "stage"; old_value: JobStage | null; new_value: JobStage }
  | { kind: "status"; old_value: SubmissionStatus | null; new_value: SubmissionStatus }
  | { kind: "resume"; old_value: string | null; new_value: string | null }
);

export type InterviewQuestion = {
  id: string;
  interview_id: string;
  kind: QuestionKind;
  question: string;
  answer: string | null;
  asked: boolean;
};

// ---------------------------------------------------------------------------
// Days, as YYYY-MM-DD in the person's time zone
// ---------------------------------------------------------------------------
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The Monday of that day's week. */
export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
/** The instant a day begins in a zone. */
export const dayStart = (day: string, timeZone: string) => localToIso(`${day}T00:00`, timeZone);

// ---------------------------------------------------------------------------
// How the search is going
// ---------------------------------------------------------------------------
export type JobLike = { id: string; stage: JobStage; status: JobStatus };
export type ApplicationLike = { id: string; job_id: string; status: SubmissionStatus; submitted_at: string | null };

const OPEN_STEPS: SubmissionStatus[] = ["prospect", "submitted", "screening", "interviewing", "offer", "accepted"];
const isClosed = (status: SubmissionStatus) => CLOSED_STATUSES.includes(status);
const reached = (status: SubmissionStatus, step: SubmissionStatus) => OPEN_STEPS.indexOf(status) >= OPEN_STEPS.indexOf(step);

/**
 * How far an application got. For a closed one, the step it was at when it closed. `events` newest first.
 * A step set by mistake and set back does not count.
 */
export function furthestStep(app: ApplicationLike, events: JobEvent[]): SubmissionStatus {
  if (!isClosed(app.status)) return app.status;
  const closing = events.find((e) => e.kind === "status" && e.submission_id === app.id && isClosed(e.new_value) && e.old_value && !isClosed(e.old_value));
  return closing?.kind === "status" && closing.old_value ? closing.old_value : app.submitted_at ? "submitted" : "prospect";
}

export function reachedStats(jobs: JobLike[], apps: ApplicationLike[], events: JobEvent[]) {
  const sent = apps.filter((a) => a.submitted_at);
  const appliedTo = new Set(sent.map((a) => a.job_id));
  const skippedLate = new Set(
    events.filter((e) => e.kind === "stage" && e.new_value === "skipped" && (e.old_value === "qualified" || e.old_value === "approved")).map((e) => e.job_id),
  );
  const steps = sent.map((a) => ({ status: a.status, step: furthestStep(a, events) }));
  const interviews = steps.filter((s) => reached(s.step, "interviewing")).length;
  const offers = steps.filter((s) => reached(s.step, "offer")).length;
  return {
    discovered: jobs.length,
    qualified: jobs.filter(
      (j) => j.stage === "qualified" || j.stage === "approved" || appliedTo.has(j.id) || (j.stage === "skipped" && skippedLate.has(j.id)),
    ).length,
    sent: sent.length,
    waiting: openJobs(jobs, apps).filter((j) => j.stage === "qualified" || j.stage === "approved").length,
    replies: steps.filter((s) => reached(s.step, "screening") || s.status === "rejected").length,
    interviewing: apps.filter((a) => a.status === "interviewing").length,
    interviewRate: sent.length ? interviews / sent.length : null,
    offerRate: interviews ? offers / interviews : null,
  };
}

/** Open jobs without a sent application. Only these still have a stage of their own. */
export function openJobs<T extends JobLike>(jobs: T[], apps: ApplicationLike[]): T[] {
  const appliedTo = new Set(apps.filter((a) => a.submitted_at).map((a) => a.job_id));
  return jobs.filter((j) => j.status === "open" && !appliedTo.has(j.id));
}

export type Week = { start: string; sent: number; interviews: number };

/** The last `count` weeks, oldest first, starting on Mondays. `events` newest first. */
export function weeklyTrend(apps: ApplicationLike[], events: JobEvent[], now: Date, timeZone: string, count = 8): Week[] {
  const last = weekStart(dayKey(now, timeZone));
  const weeks: Week[] = Array.from({ length: count }, (_, i) => ({ start: addDays(last, 7 * (i - count + 1)), sent: 0, interviews: 0 }));
  const weekOf = (iso: string) => weeks.find((w) => w.start === weekStart(dayKey(new Date(iso), timeZone)));
  for (const app of apps) {
    if (!app.submitted_at) continue;
    const sentWeek = weekOf(app.submitted_at);
    if (sentWeek) sentWeek.sent += 1;
    if (!reached(furthestStep(app, events), "interviewing")) continue;
    // The newest time it entered the interview step from an earlier one.
    const entered = events.find(
      (e) =>
        e.kind === "status" && e.submission_id === app.id && !isClosed(e.new_value) && reached(e.new_value, "interviewing") &&
        !(e.old_value && !isClosed(e.old_value) && reached(e.old_value, "interviewing")) && !(e.old_value && isClosed(e.old_value)),
    );
    const week = entered && weekOf(entered.created_at);
    if (week) week.interviews += 1;
  }
  return weeks;
}

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------
/** The day an application needs a follow-up: the date the person chose, or some days after it was sent without news. */
export function followUpDay(app: ApplicationLike & { follow_up_on: string | null }, days: number, timeZone: string): string | null {
  if (isClosed(app.status) || app.status === "accepted" || app.status === "prospect") return null;
  if (app.follow_up_on) return app.follow_up_on;
  if (app.status !== "submitted" || !app.submitted_at) return null;
  return addDays(dayKey(new Date(app.submitted_at), timeZone), days);
}

/**
 * What to save for "Date sent" and "Confirmed on". A new day is saved as noon in the person's zone, and today as now.
 * No day given: the day already saved, else today. Not sent means neither date.
 */
export function sentDates(
  { status, sent_on, confirmed_on }: { status: SubmissionStatus; sent_on: string | null; confirmed_on: string | null },
  before: string | null,
  now: Date,
  timeZone: string,
): { submitted_at: string | null; confirmed_on: string | null } | { field: "sent_on" | "confirmed_on"; error: string } {
  const today = dayKey(now, timeZone);
  const dayBefore = before && dayKey(new Date(before), timeZone);
  if (status === "prospect") {
    // Setting it back corrects a mistake, and the form still holds the old dates then.
    if (sent_on && sent_on !== dayBefore) return { field: "sent_on", error: "A prospect was not sent yet. Change the status too, or leave the date empty." };
    if (confirmed_on && !before) return { field: "confirmed_on", error: "A prospect was not sent yet. Change the status too, or leave the date empty." };
    return { submitted_at: null, confirmed_on: null };
  }
  if (sent_on && sent_on > today) return { field: "sent_on", error: "The date sent cannot be in the future" };
  if (confirmed_on && confirmed_on > today) return { field: "confirmed_on", error: "The confirmation cannot be in the future" };
  const submitted_at =
    sent_on && sent_on !== dayBefore ? (sent_on === today ? now.toISOString() : localToIso(`${sent_on}T12:00`, timeZone)) : (before ?? (status === "withdrawn" ? null : now.toISOString()));
  if (confirmed_on && !submitted_at) return { field: "confirmed_on", error: "Enter the date sent too" };
  if (confirmed_on && submitted_at && confirmed_on < dayKey(new Date(submitted_at), timeZone))
    return { field: "confirmed_on", error: "The confirmation cannot be before the date sent" };
  return { submitted_at, confirmed_on };
}

/** One line of a job's history. A resume version is an id, so that the page can link it. */
export function describeEvent(e: JobEvent): (string | { version: string })[] {
  if (e.kind === "stage")
    return [e.old_value === null ? "Job added" : `Stage changed from ${JOB_STAGE_LABEL[e.old_value]} to ${JOB_STAGE_LABEL[e.new_value]}`];
  if (e.kind === "status")
    return [
      e.old_value === null
        ? `Application added as ${SUBMISSION_STATUS_LABEL[e.new_value]}`
        : `Status changed from ${SUBMISSION_STATUS_LABEL[e.old_value]} to ${SUBMISSION_STATUS_LABEL[e.new_value]}`,
    ];
  if (e.old_value && e.new_value) return ["Resume changed from ", { version: e.old_value }, " to ", { version: e.new_value }];
  return e.new_value ? ["Resume chosen: ", { version: e.new_value }] : ["Resume removed: ", { version: e.old_value! }];
}

/** Minutes each kind of work takes. Rough guesses, shown to the person as "about". */
export const MINUTES = { reply: 10, interview: 10, follow_up: 5, approve: 5, apply: 20, review: 5 } as const;
export type WorkKind = keyof typeof MINUTES;
const ORDER: WorkKind[] = ["reply", "interview", "follow_up", "approve", "apply", "review"];

export type WorkItem = { key: string; kind: WorkKind; title: string; detail: string | null; href: string; overdue: boolean; recordId: string; source: "email" | "application" | "task" | "job" };

/**
 * Fills the time budget in order of importance. Overdue work always comes in, so it can go over the budget.
 * Something that does not fit is left for later, and a shorter item after it may still fit.
 */
export function planDay(items: WorkItem[], budget: number | null): { now: WorkItem[]; later: WorkItem[]; minutes: number } {
  const sorted = [...items].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || Number(b.overdue) - Number(a.overdue));
  const cost = (xs: WorkItem[]) => xs.reduce((sum, x) => sum + MINUTES[x.kind], 0);
  if (budget === null) return { now: sorted, later: [], minutes: cost(sorted) };
  let used = cost(sorted.filter((x) => x.overdue));
  const now: WorkItem[] = [];
  const later: WorkItem[] = [];
  for (const item of sorted) {
    if (item.overdue) now.push(item);
    else if (used + MINUTES[item.kind] <= budget) {
      used += MINUTES[item.kind];
      now.push(item);
    } else later.push(item);
  }
  return { now, later, minutes: used };
}

/** What was done, from what was recorded today. */
export function doneToday(events: JobEvent[], tasksDone: number, logged: number) {
  const status = events.filter((e) => e.kind === "status");
  const wasSent = (e: (typeof status)[number]) => (e.old_value === null || e.old_value === "prospect") && e.new_value !== "prospect" && e.new_value !== "withdrawn";
  return {
    added: events.filter((e) => e.kind === "stage" && e.old_value === null).length,
    sent: new Set(status.filter(wasSent).map((e) => e.submission_id)).size,
    moved: events.filter((e) => e.kind !== "resume" && e.old_value !== null && !(e.kind === "status" && wasSent(e))).length,
    tasksDone,
    logged,
  };
}
