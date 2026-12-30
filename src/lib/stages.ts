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
