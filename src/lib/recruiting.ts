import { z } from "zod";
import { id, idRequired, parseTags, text, when } from "@/lib/crm";
import { EMPLOYMENT_TYPES, JOB_STATUSES, RATE_UNITS, RTR_STATUSES, SUBMISSION_STATUSES, WORK_MODES, type RateUnit, type SubmissionStatus } from "@/lib/domain";
import type { Job, Submission } from "@/lib/types";

// Recruiting in an organization. No I/O here. The rules themselves are in the database
// (supabase/migrations/20261225000000_recruiting.sql); this file has the labels and checks what was typed.

export const ARRANGEMENTS = ["w2", "c2c", "subcontract", "1099", "direct_hire"] as const;
export type Arrangement = (typeof ARRANGEMENTS)[number];
export const ARRANGEMENT_LABEL: Record<Arrangement, string> = {
  w2: "Our employee (W-2)",
  c2c: "Corp-to-corp (C2C)",
  subcontract: "Subcontractor",
  "1099": "Independent (1099)",
  direct_hire: "Hired by the client",
};

export const CHECK_KINDS = ["consent", "work_authorization", "outside_work", "employer_authorization", "transfer"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export const CHECKS: { kind: CheckKind; label: string; help: string }[] = [
  { kind: "consent", label: "Candidate consent", help: "They agreed that you may represent them and share their profile." },
  { kind: "work_authorization", label: "Work authorization documents", help: "You saw documents that allow this work. A visa type alone does not count." },
  { kind: "outside_work", label: "Outside-work permission", help: "Needed when another employer must allow this work." },
  { kind: "employer_authorization", label: "Written employer or vendor authorization", help: "Always needed for C2C and subcontractors." },
  { kind: "transfer", label: "Transfer eligibility", help: "Needed when their sponsorship has to move to another employer." },
];
/** Mirrors set_candidate_check in the database. */
export const canSkipCheck = (kind: CheckKind, arrangement: Arrangement) =>
  !(kind === "consent" || kind === "work_authorization" || (kind === "employer_authorization" && (arrangement === "c2c" || arrangement === "subcontract")));

export const INTERVIEW_KINDS = ["phone", "video", "onsite"] as const;
export const INTERVIEW_KIND_LABEL = { phone: "Phone", video: "Video", onsite: "On site" } as const;
export const INTERVIEW_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
export const INTERVIEW_STATUS_LABEL = { scheduled: "Scheduled", completed: "Completed", cancelled: "Cancelled", no_show: "No show" } as const;
export const OFFER_STATUS_LABEL = { open: "Waiting for an answer", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn" } as const;
export const PLACEMENT_STATUS_LABEL = { active: "Active", ended: "Ended", cancelled: "Cancelled" } as const;

type Named = { id: string; name: string };
export type Candidate = {
  id: string;
  contact_id: string;
  owner_id: string | null;
  status: "active" | "inactive";
  arrangement: Arrangement;
  skills: string[];
  location: string | null;
  availability: string | null;
  desired_rate: number | null;
  rate_unit: RateUnit;
  work_status: string | null;
  notes: string | null;
  approved_at: string | null;
  approved_by: string | null;
  missing_checks: string[];
  contact: { id: string; full_name: string; title: string | null; email: string | null; phone: string | null };
  employer: Named | null;
};
export type CandidateCheck = { kind: CheckKind; status: "verified" | "not_required"; evidence: string; expires_on: string | null; checked_by: string | null; checked_at: string };
export type OrgJob = Job & { skills: string[]; openings: number; client: Named | null };
export type OrgSubmission = Submission & {
  candidate_id: string;
  candidate_agreed_on: string | null;
  eligibility_note: string | null;
  eligibility_confirmed_at: string | null;
  eligibility_confirmed_by: string | null;
  missing_checks: string[];
  job: { id: string; title: string; client: Named | null };
  candidate: { id: string; contact: { full_name: string } };
  vendor: Named | null;
};
export type Interview = {
  id: string;
  starts_at: string;
  kind: (typeof INTERVIEW_KINDS)[number];
  interviewer: string | null;
  status: (typeof INTERVIEW_STATUSES)[number];
  notes: string | null;
};
export type Offer = { id: string; rate: number; rate_unit: RateUnit; start_date: string | null; respond_by: string | null; status: keyof typeof OFFER_STATUS_LABEL; notes: string | null };
export type Placement = { id: string; arrangement: Arrangement; start_date: string; end_date: string | null; status: keyof typeof PLACEMENT_STATUS_LABEL; end_reason: string | null };

export type Approval = { label: string; tone: "green" | "amber" | "red" };
/** An approval stops counting as soon as one of its checks expires. */
export function approvalState(c: { approved_at: string | null; missing_checks: string[] }): Approval {
  if (c.approved_at && c.missing_checks.length) return { label: "A check expired", tone: "red" };
  if (c.approved_at) return { label: "Approved", tone: "green" };
  return c.missing_checks.length ? { label: `${c.missing_checks.length} of ${CHECKS.length} checks open`, tone: "amber" } : { label: "Ready to approve", tone: "amber" };
}

/** Stages someone can choose by hand. Offers and placements set the others. */
export const MANUAL_STAGES = ["prospect", "submitted", "screening", "interviewing", "rejected", "withdrawn"] as const satisfies readonly SubmissionStatus[];

/** Kept as text all the way to the database, so an amount is never rounded by JavaScript. */
const rate = text(20)
  .transform((v) => v?.replace(/[$,\s]/g, "") || null)
  .refine((v) => v === null || /^\d{1,8}(\.\d{1,2})?$/.test(v), "Enter an amount such as 72.50");
const day = (message: string) => text(10).refine((v) => v === null || z.iso.date().safeParse(v).success, message);
const unit = z.enum(RATE_UNITS, "Choose per hour or per year").default("hourly");
const skills = z
  .string()
  .nullish()
  .transform(parseTags)
  .refine((t) => t.length <= 40, "Use up to 40 skills")
  .refine((t) => t.every((x) => x.length <= 40), "Skills must be 40 characters or fewer");

export const candidateSchema = z.object({
  arrangement: z.enum(ARRANGEMENTS, "Choose how they work"),
  employer_name: text(160),
  skills,
  location: text(120),
  availability: text(120),
  desired_rate: rate,
  rate_unit: unit,
  work_status: text(120),
  status: z.enum(["active", "inactive"]).default("active"),
  owner_id: id,
  notes: text(5000),
});
export const checkSchema = z.object({
  kind: z.enum(CHECK_KINDS),
  status: z.enum(["needed", "verified", "not_required"], "Choose a result"),
  evidence: text(500),
  expires_on: day("Enter a valid expiration date"),
});
export const orgJobSchema = z.object({
  title: z.string().trim().min(1, "Enter a job title").max(160, "Job title must be 160 characters or fewer"),
  client_name: text(160),
  location: text(120),
  work_mode: z
    .union([z.enum(WORK_MODES), z.literal("")], "Choose where the work is done")
    .nullish()
    .transform((v) => v || null),
  employment_type: z.enum(EMPLOYMENT_TYPES, "Choose a type"),
  duration: text(80),
  openings: z.coerce.number("Enter the number of openings").int("Enter a whole number of openings").min(1, "Enter at least 1 opening").max(999, "Enter up to 999 openings"),
  skills,
  description: text(20000),
  status: z.enum(JOB_STATUSES).default("open"),
});
export const newSubmissionSchema = z.object({ job_id: idRequired("Choose a job"), candidate_id: idRequired("Choose a candidate") });
export const termsSchema = z.object({ rate, rate_unit: unit, vendor_name: text(160), next_step: text(300), notes: text(5000) });
export const stageSchema = z.object({ status: z.enum(SUBMISSION_STATUSES, "Choose a stage") });
export const submissionChecksSchema = z.object({
  rtr: z.enum(RTR_STATUSES, "Choose the state of the right to represent"),
  agreed_on: day("Enter the day the candidate agreed"),
  eligible: z
    .string()
    .nullish()
    .transform((v) => v === "yes"),
  note: text(500),
});
export const interviewSchema = z.object({
  starts_at: when.refine((v) => v !== null, "Choose a date and time"),
  kind: z.enum(INTERVIEW_KINDS, "Choose a type"),
  interviewer: text(200),
});
export const interviewResultSchema = z.object({ status: z.enum(INTERVIEW_STATUSES, "Choose a result"), notes: text(5000) });
export const offerSchema = z.object({
  rate: rate.refine((v) => v !== null, "Enter the amount offered"),
  rate_unit: unit,
  start_date: day("Enter a valid start date"),
  respond_by: day("Enter a valid answer date"),
  notes: text(5000),
});
export const offerDecisionSchema = z.object({ status: z.enum(["accepted", "declined", "withdrawn"], "Choose an answer") });
export const placementSchema = z.object({
  start_date: day("Enter a valid start date").refine((v) => v !== null, "Enter the start date"),
  end_date: day("Enter a valid end date"),
});
export const closePlacementSchema = z.object({
  status: z.enum(["ended", "cancelled"], "Choose ended or cancelled"),
  end_date: day("Enter a valid end date"),
  reason: z.string().trim().min(1, "Enter a reason").max(500, "Must be 500 characters or fewer"),
});
