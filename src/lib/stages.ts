import { CLOSED_STATUSES, RTR_LABEL, SENT_TO_CLIENT, type RtrStatus, type SubmissionStatus } from "@/lib/domain";
import { readChoices, type Filter } from "@/lib/filters";
import type { Submission } from "@/lib/types";

// The stages of a submission. The database works the stage out (submissions.pipeline_stage); nobody writes it.

export const STAGES = ["new", "vendor_contacted", "rtr_pending", "rtr_signed", "submitted", "interview", "offer", "hired", "rejected", "withdrawn"] as const satisfies readonly Submission["pipeline_stage"][];
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  new: "New opportunity",
  vendor_contacted: "Vendor contacted",
  rtr_pending: "RTR pending",
  rtr_signed: "RTR signed",
  submitted: "Submitted",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** The stages a search means: every word begins a word of the label, so "rtr" means two and "in" none. */
export function stagesNamed(query: string): Stage[] {
  const typed = query.trim().toLowerCase();
  if (typed.length < 3) return [];
  const words = typed.split(/\s+/);
  return STAGES.filter((stage) => {
    const label = STAGE_LABEL[stage].toLowerCase().split(" ");
    return words.every((w) => label.some((l) => l.startsWith(w)));
  });
}

// ---------------------------------------------------------------------------
// Moving a submission
// ---------------------------------------------------------------------------
/** Where a submission can be moved to. Screening stands in the column Submitted, and the menu offers it below that. */
export type Move = Stage | "screening";
export const MOVES: Move[] = STAGES.flatMap((s): Move[] => (s === "submitted" ? [s, "screening"] : [s]));
export const moveLabel = (to: Move): string => (to === "screening" ? "Submitted: screening" : STAGE_LABEL[to]);
/** Where it is now, as one of the moves. */
export const moveOf = (s: Pick<Submission, "status" | "pipeline_stage">): Move => (s.status === "screening" ? "screening" : s.pipeline_stage);

export type Movable = Pick<Submission, "status" | "pipeline_stage" | "rtr" | "rtr_expires_on" | "contacted_at" | "submitted_at" | "confirmed_on" | "vendor_id">;
export type MoveValues = Partial<Pick<Submission, "status" | "rtr" | "rtr_expires_on" | "contacted_at" | "submitted_at" | "confirmed_on">>;

const NEEDS_VENDOR: readonly Move[] = ["vendor_contacted", "rtr_pending", "rtr_signed"];
const STATUS: Record<Move, SubmissionStatus> = {
  new: "prospect", vendor_contacted: "prospect", rtr_pending: "prospect", rtr_signed: "prospect",
  submitted: "submitted", screening: "screening", interview: "interviewing", offer: "offer", hired: "accepted", rejected: "rejected", withdrawn: "withdrawn",
};

type Stand = Pick<Submission, "status" | "pipeline_stage">;
/**
 * A stored status in the words of the personal pages. "prospect" is every stage before sending: with the submission that has it, `now`, the
 * label says which one, and in a history, which stores only the status, it is the first.
 */
export const statusLabel = (status: SubmissionStatus, now?: Partial<Stand>): string =>
  moveLabel(now?.status === status && now.pipeline_stage ? moveOf({ status, pipeline_stage: now.pipeline_stage }) : MOVES.find((m) => STATUS[m] === status)!);

/** The stage of a submission that was not sent yet, as the database works it out (submissions.pipeline_stage). */
export const unsentStage = (rtr: RtrStatus, contacted: boolean): Stage =>
  rtr === "signed" ? "rtr_signed" : rtr === "pending" ? "rtr_pending" : rtr === "declined" || contacted ? "vendor_contacted" : "new";

/** The submission that got furthest. A closed one only when nothing else is left. */
export function furthestSubmission<T extends Stand>(submissions: T[]): T | undefined {
  const order: Move[] = ["withdrawn", "rejected", ...MOVES.filter((m) => m !== "withdrawn" && m !== "rejected")];
  return submissions.toSorted((a, b) => order.indexOf(moveOf(b)) - order.indexOf(moveOf(a)))[0];
}

/** What the menu offers: a direct application has no contact with a vendor and no RTR. Where it stands now is always there. */
export const movesFor = (s: Pick<Submission, "status" | "pipeline_stage" | "vendor_id">): Move[] => MOVES.filter((m) => s.vendor_id || !NEEDS_VENDOR.includes(m) || m === moveOf(s));

/**
 * What to save so that the database works out the stage `to`. Only what changes. null: it is there already. A first date sent is not in here,
 * because the person chooses it. `at`: now, for a first contact.
 */
export function stageChange(to: Move, now: Movable, at: string): { values: MoveValues } | { error: string } | null {
  if (moveOf(now) === to) return null;
  if (!now.vendor_id && NEEDS_VENDOR.includes(to)) return { error: "This is a direct application, without a vendor, so it has no contact and no RTR to record." };
  const status = STATUS[to];
  let after: MoveValues = { status };
  if (status === "prospect") {
    const rtr: RtrStatus = to === "rtr_pending" ? "pending" : to === "rtr_signed" ? "signed" : to === "vendor_contacted" && now.rtr === "declined" ? "declined" : "not_requested";
    after = {
      status, rtr, submitted_at: null, confirmed_on: null,
      rtr_expires_on: rtr === "signed" ? now.rtr_expires_on : null,
      contacted_at: to === "new" ? null : (now.contacted_at ?? at),
    };
  }
  return { values: Object.fromEntries(Object.entries(after).filter(([k, v]) => now[k as keyof MoveValues] !== v)) };
}

/** `day`: a date or a moment in words, in the person's time zone. */
type Words = { vendor: string | null; company: string | null; day: (value: string) => string };

/** What to ask before the move, one line for each reason, or null when it can simply be saved. */
export function moveQuestion(to: Move, now: Movable, { vendor, company, day }: Words): string | null {
  const change = stageChange(to, now, now.contacted_at ?? "");
  if (!change || "error" in change) return null;
  const after = { ...now, ...change.values };
  const wasClosed = CLOSED_STATUSES.includes(now.status);
  const lines: string[] = [];
  if (CLOSED_STATUSES.includes(after.status)) {
    if (wasClosed) return "This submission is closed already. Only its status changes.";
    lines.push(`This closes the submission.${to === "withdrawn" ? ` Tell ${vendor ?? "them"} yourself: COSIT does not send anything.` : ""}`);
  } else if (wasClosed) lines.push("This opens the submission again.");
  if (SENT_TO_CLIENT.has(after.status) && !now.submitted_at) {
    lines.push(`This records that ${now.vendor_id ? `${vendor ?? "the vendor"} sent you to` : "you applied to"} ${company ?? "the client"}. After that it cannot be deleted, only withdrawn.`);
    if (now.vendor_id && now.rtr !== "signed") lines.push("Right to represent is not signed yet.");
  }
  if (to === "hired") lines.push("This closes your search for this job. Your other submissions for it stay as they are.");
  if (now.submitted_at && !after.submitted_at)
    lines.push(`This removes the date sent (${day(now.submitted_at)})${now.confirmed_on ? ` and the day it was confirmed (${day(now.confirmed_on)})` : ""}. Use it only to correct a mistake.`);
  if (now.rtr === "signed" && after.rtr !== "signed") lines.push(`This sets RTR back to ${RTR_LABEL[after.rtr]}${now.rtr_expires_on ? ` and removes its expiry date (${day(now.rtr_expires_on)})` : ""}.`);
  // Alone it is part of an ordinary move, and the result names it.
  if (lines.length && now.contacted_at && !after.contacted_at) lines.push(`This removes the day of the first contact (${day(now.contacted_at)}).`);
  return lines.join("\n") || null;
}

/** What a move changed besides the status, in words. Empty when there is nothing. */
export function moveSummary(before: Movable, values: MoveValues, day: Words["day"]): string {
  const removed = ([["submitted_at", "date sent"], ["confirmed_on", "confirmation"], ["rtr_expires_on", "RTR expiry"], ["contacted_at", "first contact"]] as const)
    .filter(([key]) => values[key] === null && before[key])
    .map(([key, name]) => `${name} (${day(before[key]!)})`);
  return [
    values.rtr ? `RTR is now ${RTR_LABEL[values.rtr]}.` : null,
    values.submitted_at ? `Date sent: ${day(values.submitted_at)}.` : null,
    values.contacted_at ? `First contact: ${day(values.contacted_at)}.` : null,
    removed.length ? `Removed: ${removed.join(", ")}.` : null,
  ].filter(Boolean).join(" ");
}

/** The columns of the board that the filters leave. Screening stands in Submitted. */
export function stagesShown(filters: Filter[]): Stage[] {
  const about = filters.filter((f) => f.key === "stage").map((f) => ({ op: f.op, values: readChoices(f.value) }));
  return STAGES.filter((s) => about.every(({ op, values }) => (op === "in" ? values.includes(s) || (s === "submitted" && values.includes("screening")) : !values.includes(s))));
}

/** The same filters for one of those columns alone, for a link to all of it. */
export function onlyStage(filters: Filter[], stage: Stage): Filter[] {
  const wanted = filters.find((f) => f.key === "stage" && f.op === "in");
  const screening = stage === "submitted" && wanted && !readChoices(wanted.value).includes("submitted");
  return [...filters.filter((f) => f !== wanted), { key: "stage", op: "in", value: screening ? "screening" : stage }];
}
