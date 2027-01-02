import type { INTERVIEW_STATUSES } from "@/lib/recruiting";
import { RTR_LABEL, formatRate, type ActivityKind, type RateUnit, type RtrStatus } from "@/lib/domain";
import { statusLabel, unsentStage } from "@/lib/stages";
import { JOB_STAGE_LABEL, type JobEvent } from "@/lib/job-search";
import { submissionHref } from "@/lib/submission-rules";
import type { Activity } from "@/lib/types";

// What happened to a job or a submission, in words. No I/O here. The database writes the events (public.job_events) and nobody can change them.

/** A piece of a sentence: words, a resume version to link, a moment, the day of a moment, or a day to show in the person's way. */
export type Part = string | { version: string } | { at: string } | { dayOf: string } | { day: string };
/** "gmail": saved by the Gmail connection. "other": another account. "unknown": from before COSIT recorded who. */
export type Actor = "you" | "other" | "gmail" | "unknown";
export const ACTOR_LABEL: Record<Actor, string> = { you: "you", other: "someone else", gmail: "Gmail sync", unknown: "person not recorded" };

/** `about`: on the page of a job, the submission it happened to. */
export type TimelineEntry = { key: string; at: string; by: Actor; text: Part[]; about?: { text: string; href: string } | null } & (
  | { source: "event"; kind: JobEvent["kind"] }
  | { source: "activity"; kind: ActivityKind; id: string; with: string | null; link: string | null } // `id`: to delete it
);
/** What loadTimeline() gives and <Timeline> takes. `failed`: it could not be read, with the reference for support. */
export type LoadedTimeline = { entries: TimelineEntry[]; complete: boolean } | { failed: string };
export type TimelineActivity = Activity & { user_id?: string | null; contact?: { full_name: string } | null };

type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

/** "Rate set to B", "Rate changed from A to B", "Rate removed: A". */
function change(what: string, from: Part | null, to: Part | null, gone = `${what} removed`): Part[] {
  if (to !== null) return from === null ? [`${what} set to `, to] : [`${what} changed from `, from, " to ", to];
  return from === null ? [gone] : [`${gone}: `, from];
}

/** "65.00 hourly", as the database writes it. */
function rate(value: string | null): string | null {
  if (value === null) return null;
  const [amount = "", unit] = value.split(" ");
  return formatRate(amount, unit as RateUnit);
}

const day = (value: string | null): Part | null => (value === null ? null : { day: value });

/** The database writes these when the vendor or recruiter was deleted and its name with it. */
const known = (name: string | null) => (name === "a deleted company" || name === "a deleted contact" ? null : name);

function rtr(from: RtrStatus | null, to: RtrStatus): Part[] {
  // Back from signed, or to nothing: say what was there, because it was lost.
  if (from && (to === "not_requested" || (from === "signed" && to === "pending"))) return [`RTR changed from ${RTR_LABEL[from]} to ${RTR_LABEL[to]}`];
  return [{ not_requested: "RTR not requested", pending: "RTR requested", signed: "RTR signed", declined: "RTR declined" }[to]];
}

/** "scheduled 2026-12-30T15:00:00Z", as the database writes it. */
function interviewOf(value: string): { status: InterviewStatus; at: string } {
  const [status, at = ""] = value.split(" ");
  return { status: status as InterviewStatus, at };
}

function interview(before: string | null, now: string): Part[] {
  const from = before === null ? null : interviewOf(before);
  const { status, at } = interviewOf(now);
  if (from?.status === status) return ["Interview moved from ", { at: from.at }, " to ", { at }];
  const sentence: Record<InterviewStatus, Part[]> = {
    scheduled: ["Interview scheduled for ", { at }],
    completed: ["Interview completed: ", { at }],
    cancelled: ["Interview cancelled: ", { at }],
    no_show: ["Interview missed: ", { at }],
  };
  return sentence[status] ?? ["Interview changed"];
}

const REMOVED = { vendor: "Vendor was removed", recruiter: "Recruiter was removed" } as const;

/** Whether an empty vendor or recruiter was there once and its record was deleted. False too when the timeline could not be read. */
export function wasDeleted(timeline: LoadedTimeline, who: keyof typeof REMOVED): boolean {
  const last = "failed" in timeline ? undefined : timeline.entries.find((e) => e.source === "event" && e.kind === who);
  return last?.text.length === 1 && last.text[0] === REMOVED[who];
}

type StatusEvent = Extract<JobEvent, { kind: "status" }>;
/**
 * The status before and after this event in words. "prospect" is several stages, and the RTR and the first contact say which one it was then.
 * `changes`: the other events of its submission, in the order they were recorded. What was saved together has the same time.
 */
function stagesOf(e: StatusEvent, changes: JobEvent[]): { from: string | null; to: string } {
  const at = (saved: boolean) => {
    const known = (x: JobEvent) => (x.created_at === e.created_at ? saved : x.id < e.id);
    // Older than the history: the first change says what it was before.
    const value = (kind: "rtr" | "contacted") => {
      const all = changes.filter((x) => x.kind === kind);
      return all.findLast(known)?.new_value ?? (all.some(known) ? null : (all[0]?.old_value ?? null));
    };
    return { status: "prospect" as const, pipeline_stage: unsentStage((value("rtr") as RtrStatus | null) ?? "not_requested", value("contacted") === "yes") };
  };
  return { from: e.old_value && statusLabel(e.old_value, at(false)), to: statusLabel(e.new_value, at(true)) };
}

/** One line of a history. `changes`: see stagesOf(). */
export function describeEvent(e: JobEvent, changes: JobEvent[] = []): Part[] {
  switch (e.kind) {
    case "stage":
      return [e.old_value === null ? "Job added" : `Stage changed from ${JOB_STAGE_LABEL[e.old_value]} to ${JOB_STAGE_LABEL[e.new_value]}`];
    case "status": {
      const { from, to } = stagesOf(e, changes);
      return [from === null ? `Submission added as ${to}` : `Status changed from ${from} to ${to}`];
    }
    case "resume":
      if (e.old_value && e.new_value) return ["Resume changed from ", { version: e.old_value }, " to ", { version: e.new_value }];
      if (e.new_value) return ["Resume chosen: ", { version: e.new_value }];
      return e.old_value ? ["Resume removed: ", { version: e.old_value }] : ["Resume removed"];
    case "rate":
      return change("Rate", rate(e.old_value), rate(e.new_value));
    case "rtr":
      return rtr(e.old_value, e.new_value);
    case "rtr_expiry":
      return change("RTR expiry", day(e.old_value), day(e.new_value));
    case "sent_on":
      if (!e.new_value) return ["Date sent removed"];
      return change("Date sent", e.old_value ? { dayOf: e.old_value } : null, { dayOf: e.new_value });
    case "contacted":
      return [e.new_value ? "Vendor contacted" : "Vendor set back to not contacted"];
    case "vendor":
      return change("Vendor", known(e.old_value), e.new_value, REMOVED.vendor);
    case "recruiter":
      return change("Recruiter", known(e.old_value), e.new_value, REMOVED.recruiter);
    case "follow_up":
      return change("Follow-up date", day(e.old_value), day(e.new_value));
    case "notes":
      return ["Notes updated"];
    case "override":
      return [`Added although a submission existed. Reason: ${e.new_value}`];
    case "deleted":
      // Its other events are gone with it, so which of the stages before sending it had is not known.
      return [`Submission deleted: ${e.old_value}, ${e.new_value === "prospect" ? "not sent" : `last status ${statusLabel(e.new_value)}`}`];
    case "interview":
      return interview(e.old_value, e.new_value);
    default:
      // The compiler refuses a kind without a sentence. This is for a database that is newer than the running app.
      e satisfies never;
      return ["Something changed"];
  }
}

/** False: older than the history, so that earlier changes are missing. `first` is the kind every record of its sort begins with. */
export const historyComplete = (events: JobEvent[], first: "status" | "stage" = "status") => events.some((e) => e.kind === first && e.old_value === null);

const actor = (id: string | null | undefined, userId: string): Actor => (!id ? "unknown" : id === userId ? "you" : "other");

/** What a submission adds to the history of its job. Everything else, such as rate or RTR, stands only in its own timeline (PRD 9). */
const MAIN_STEPS = ["status", "sent_on", "override"] as const satisfies readonly JobEvent["kind"][];
/** Read with them, but not shown: they say which stage a submission had. */
const FOR_STAGES = ["rtr", "contacted"] as const satisfies readonly JobEvent["kind"][];
/** The events of a job that jobHistory() takes, for `or` in the query. What belongs to no submission is the job's own, also a deleted submission. */
export const JOB_HISTORY = `submission_id.is.null,kind.in.(${[...MAIN_STEPS, ...FOR_STAGES].join()})`;

/**
 * What was recorded about a job, with the main steps of its submissions, newest first. `events`: those of JOB_HISTORY. Logged activities have
 * their own card on that page. `vendors`: the name for each submission, or null: an application without one, or its vendor was removed.
 */
export function jobHistory(events: JobEvent[], vendors: ReadonlyMap<string, string | null>, userId: string): Exclude<LoadedTimeline, { failed: string }> {
  const about = (e: JobEvent) => {
    if (!e.submission_id) return null;
    const vendor = vendors.get(e.submission_id);
    return { text: vendor === null ? "without a vendor" : (vendor ?? "a submission"), href: submissionHref({ id: e.submission_id }, `/app/jobs/${e.job_id}`) };
  };
  const of = new Map(events.map((e) => [`event-${e.id}`, about(e)]));
  const hidden = new Set(events.filter((e) => e.submission_id && (FOR_STAGES as readonly string[]).includes(e.kind)).map((e) => `event-${e.id}`));
  return { entries: mergeTimeline(events, [], userId).filter((e) => !hidden.has(e.key)).map((e) => ({ ...e, about: of.get(e.key) })), complete: historyComplete(events, "stage") };
}

/** Recorded changes and logged activities together, newest first. Changes of one save have the same time: the later one comes first. */
export function mergeTimeline(events: JobEvent[], activities: TimelineActivity[], userId: string): TimelineEntry[] {
  // Only what stagesOf() needs, for each submission.
  const forStages = new Map<string | null, JobEvent[]>();
  for (const e of events.toSorted((a, b) => a.id - b.id)) {
    if ((FOR_STAGES as readonly string[]).includes(e.kind)) forStages.set(e.submission_id, [...(forStages.get(e.submission_id) ?? []), e]);
  }
  const changes = events
    .toSorted((a, b) => b.id - a.id)
    .map((e): TimelineEntry => ({ key: `event-${e.id}`, at: e.created_at, by: actor(e.actor_id, userId), source: "event", kind: e.kind, text: describeEvent(e, forStages.get(e.submission_id)) }));
  const logged = activities
    .toSorted((a, b) => (a.id < b.id ? 1 : -1))
    .map((a): TimelineEntry => ({
      key: `activity-${a.id}`,
      at: a.occurred_at,
      by: a.external_id ? "gmail" : actor(a.user_id, userId),
      source: "activity",
      kind: a.kind,
      id: a.id,
      text: [a.summary],
      with: a.contact?.full_name ?? null,
      link: a.link_url,
    }));
  // The sort is stable, so entries of the same instant stay in the order above.
  return [...changes, ...logged].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
