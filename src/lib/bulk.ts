import { STAGE_LABEL, type Stage } from "@/lib/stages";
import type { Submission } from "@/lib/types";

// Changing several submissions at once. Only what needs no date, no decision and no question for each one. No I/O here.

export const MAX_BULK = 100;
/** The others are moved one by one: they need a date sent, or the question about another vendor. RTR pending asks that too, only where another vendor is further: see bulk-actions.ts. */
export const BULK_STAGES = ["vendor_contacted", "rtr_pending", "rejected", "withdrawn"] as const satisfies readonly Stage[];
export type BulkStage = (typeof BULK_STAGES)[number];

type Current = Pick<Submission, "pipeline_stage" | "vendor_id" | "rtr" | "contacted_at">;
export type BulkValues = Partial<Pick<Submission, "status" | "rtr" | "rtr_expires_on" | "contacted_at">>;

const OVER: Stage[] = ["hired", "rejected", "withdrawn"];
const BEFORE_SENT: Stage[] = ["new", "vendor_contacted", "rtr_pending", "rtr_signed"];

/** What to save, or why this one stays as it is. Never reopens, never takes back that something was sent, and never loses a signed RTR. */
export function bulkChange(to: BulkStage, now: Current, at: string): { values: BulkValues } | { reason: string } {
  const label = STAGE_LABEL[now.pipeline_stage];
  if (now.pipeline_stage === to) return { reason: `it is already ${label}` };
  if (OVER.includes(now.pipeline_stage)) return { reason: `it is ${label}. Change that on its own` };
  // The date sent stays as it is: neither says that it was sent.
  if (to === "rejected" || to === "withdrawn") return { values: { status: to } };
  if (!now.vendor_id) return { reason: "it is a direct application, without a vendor" };
  if (!BEFORE_SENT.includes(now.pipeline_stage)) return { reason: `it was sent already (${label})` };
  if (now.pipeline_stage === "rtr_signed") return { reason: "its RTR is signed, and that would be lost" };
  const contacted_at = now.contacted_at ?? at;
  if (to === "rtr_pending") return { values: { status: "prospect", rtr: "pending", rtr_expires_on: null, contacted_at } };
  return { values: { status: "prospect", rtr: now.rtr === "declined" ? "declined" : "not_requested", rtr_expires_on: null, contacted_at } };
}

/** Nothing is left to follow up on. */
export const followUpRefused = (stage: Stage): string | null => (OVER.includes(stage) ? `it is ${STAGE_LABEL[stage]}` : null);

const some = (n: number, noun = "submission") => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** The question, the button and the result. */
export const BULK_WORDS: Record<BulkStage, { ask: (n: number) => string; button: (n: number) => string; done: (n: number) => string; note?: string }> = {
  vendor_contacted: { ask: (n) => `Move ${some(n)} to Vendor contacted?`, button: (n) => `Move ${some(n)}`, done: (n) => `${some(n)} moved to Vendor contacted.` },
  rtr_pending: { ask: (n) => `Move ${some(n)} to RTR pending?`, button: (n) => `Move ${some(n)}`, done: (n) => `${some(n)} moved to RTR pending.` },
  rejected: { ask: (n) => `Mark ${some(n)} as rejected?`, button: (n) => `Reject ${some(n)}`, done: (n) => `${some(n)} marked as rejected.` },
  withdrawn: {
    ask: (n) => `Withdraw ${some(n)}?`, button: (n) => `Withdraw ${some(n)}`, done: (n) => `${some(n)} withdrawn.`,
    note: "Tell the vendors yourself: COSIT does not send anything.",
  },
};

/** "Data Engineer via TechStaff" */
export const nameOf = (s: { job_title: string; vendor_id: string | null; vendor_name: string | null }) =>
  s.vendor_id ? `${s.job_title} via ${s.vendor_name ?? "a vendor"}` : `${s.job_title}, direct application`;

/** The first five by name, "and 7 more". */
export function namesOf(rows: Parameters<typeof nameOf>[0][]): string {
  const shown = rows.slice(0, 5).map(nameOf).join("; ");
  return rows.length > 5 ? `${shown}; and ${rows.length - 5} more` : shown;
}
