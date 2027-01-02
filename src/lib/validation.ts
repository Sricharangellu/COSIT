import { z } from "zod";
import {
  ACTIVITY_KINDS,
  COMPANY_KINDS,
  EMPLOYMENT_TYPES,
  JOB_STATUSES,
  RATE_UNITS,
  RTR_STATUSES,
  SUBMISSION_STATUSES,
  WORK_MODES,
  type SubmissionStatus,
} from "@/lib/domain";
import { DEFAULT_WEIGHTS, MAX_SKILLS, PARTS, type Part } from "@/lib/job-score";
import { FACT_KINDS, JOB_STAGES, LEVELS, RESUME_KINDS } from "@/lib/job-search";
import { INTERVIEW_KINDS, INTERVIEW_STATUSES } from "@/lib/recruiting";
import { RELATIONSHIPS } from "@/lib/vendors";

/** Optional text: trims, turns "" into null, caps length. */
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((v) => (v === "" ? null : v))
    .nullish()
    .transform((v) => v ?? null);

export const reqText = (max: number, label: string) =>
  z.string().trim().min(1, `${label} is required`).max(max, `Must be ${max} characters or fewer`);

export const optUrl = (max: number) =>
  optText(max).refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Enter a full link starting with https://");

export const optEmail = optText(254).refine(
  (v) => v === null || z.email().safeParse(v).success,
  "Enter a valid email address",
);

export const optUuid = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullish()
  .transform((v) => v ?? null)
  .refine((v) => v === null || z.uuid().safeParse(v).success, "Invalid selection");

export const optMoney = z
  .string()
  .trim()
  // Without digits, "$" would count as 0.
  .transform((v) => (v === "" ? null : Number(v.replace(/[$,\s]/g, "") || NaN)))
  .nullish()
  .transform((v) => v ?? null)
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 100_000_000), "Enter a valid amount");

/** HTML datetime-local / date input -> ISO string or null. */
export const optDateTime = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date" });
      return z.NEVER;
    }
    return d.toISOString();
  });

/** HTML date input: a calendar day without a time zone. */
export const optDay = optText(10).refine((v) => v === null || z.iso.date().safeParse(v).success, "Enter a valid date");

export const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number")
    .transform(Number)
    .refine((n) => n >= min && n <= max, `Enter a number from ${min} to ${max}`);

/** One entry per line, or separated by commas. Keeps the first spelling of a repeated entry. */
export const textList = (count: number, length: number) =>
  z
    .string()
    .transform((v) => {
      const all = v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
      return all.filter((x, i) => all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
    })
    .refine((v) => v.length <= count, `Use up to ${count} entries`)
    .refine((v) => v.every((x) => x.length <= length), `Each entry must be ${length} characters or fewer`);

/** Ticked boxes, joined with commas by the action. */
export const choices = <T extends string>(allowed: readonly T[]) =>
  z.string().transform((v) => v.split(",").filter(Boolean)).pipe(z.array(z.enum(allowed)));

export const optNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= min && v <= max), `Enter a number from ${min} to ${max}`)
    .transform((v) => (v === null ? null : Math.round(v * 10) / 10));

export const companySchema = z.object({
  name: reqText(160, "Name"),
  kind: z.enum(COMPANY_KINDS),
  website: optUrl(300),
  location: optText(120),
  notes: optText(5000),
  // Left alone when the form does not have them, such as one that was open before they existed.
  relationship: z
    .enum(RELATIONSHIPS)
    .or(z.literal("").transform(() => null))
    .optional(),
  address: optText(300).optional(),
  email: optEmail.optional(),
  phone: optText(40).optional(),
});

export const contactSchema = z.object({
  full_name: reqText(120, "Name"),
  company_id: optUuid,
  title: optText(120),
  email: optEmail,
  phone: optText(40),
  linkedin_url: optUrl(300),
  notes: optText(5000),
});

export const jobSchema = z.object({
  title: reqText(160, "Job title"),
  end_client_id: optUuid,
  location: optText(120),
  work_mode: z
    .enum(WORK_MODES)
    .or(z.literal(""))
    .nullish()
    .transform((v) => (v ? v : null)),
  employment_type: z.enum(EMPLOYMENT_TYPES),
  duration: optText(80),
  description: optText(20000),
  source_url: optUrl(500),
  status: z.enum(JOB_STATUSES).default("open"),
});

/** What the job search adds to a job. Fields the form does not have stay as they are. */
const jobDetails = {
  employment_type: z.enum(EMPLOYMENT_TYPES).or(z.literal("").transform(() => null)),
  source: optText(120).optional(),
  posted_on: optDay.optional(),
  salary_min: optMoney.optional(),
  salary_max: optMoney.optional(),
  salary_unit: z.enum(RATE_UNITS).optional(),
  pay_note: optText(300).optional(),
  reference_id: optText(120).optional(),
};
/** What a posting asks for, on the forms that show it. */
const asks = {
  skills: textList(MAX_SKILLS, 60).optional(),
  preferred_skills: textList(MAX_SKILLS, 60).optional(),
  min_years: optNumber(0, 60).optional(),
};
const payOrder = (v: { salary_min?: number | null; salary_max?: number | null }) => v.salary_min == null || v.salary_max == null || v.salary_min <= v.salary_max;
const PAY_ORDER = { message: "The lowest pay is above the highest", path: ["salary_min"] };

export const jobDetailsSchema = jobSchema.extend({ ...jobDetails, ...asks }).refine(payOrder, PAY_ORDER);
/** The add form names the company instead of choosing one. Only the title is required. */
export const newJobSchema = jobSchema
  .omit({ end_client_id: true })
  .extend({ ...jobDetails, ...asks, employment_type: jobDetails.employment_type.nullish().transform((v) => v ?? null), company_name: optText(160) })
  .refine(payOrder, PAY_ORDER);
export const importedJobSchema = jobSchema.omit({ end_client_id: true }).extend({
  ...jobDetails,
  company_name: reqText(160, "Company"),
  more_links: z.array(z.string().max(500).regex(/^https?:\/\//i, "Enter a full link starting with https://")),
  min_years: optNumber(0, 60).optional(),
});
export type ImportedJob = z.output<typeof importedJobSchema>;

export const requirementsSchema = z.object({
  skills: textList(MAX_SKILLS, 60),
  preferred_skills: textList(MAX_SKILLS, 60),
  min_years: optNumber(0, 60),
});

const weight = z.string().trim().regex(/^\d{1,3}$/, "Enter whole numbers").transform(Number);
export const lookingForSchema = z
  .object({
    roles: textList(20, 120),
    levels: choices(LEVELS),
    years_experience: optNumber(0, 60),
    work_modes: choices(WORK_MODES),
    min_pay: optMoney,
    pay_unit: z.enum(RATE_UNITS),
    ...(Object.fromEntries(PARTS.map((p) => [`weight_${p}`, weight])) as Record<`weight_${Part}`, typeof weight>),
  })
  .refine((v) => PARTS.reduce((sum, p) => sum + v[`weight_${p}`], 0) === 100, { message: "The six numbers must add up to 100", path: ["weight_role"] })
  .transform((v) => ({
    roles: v.roles,
    levels: v.levels,
    years_experience: v.years_experience,
    work_modes: v.work_modes,
    min_pay: v.min_pay,
    pay_unit: v.pay_unit,
    // Only what the person changed, so a better default can reach everyone else.
    weights: PARTS.every((p) => v[`weight_${p}`] === DEFAULT_WEIGHTS[p]) ? {} : Object.fromEntries(PARTS.map((p) => [p, v[`weight_${p}`]])),
  }));

export const skillsSchema = z.object({ skills: textList(100, 60).refine((v) => v.length > 0, "Enter at least one skill") });
export const factSchema = z.object({
  kind: z.enum(FACT_KINDS).exclude(["skill"]),
  title: reqText(200, "Title"),
  details: optText(5000),
  skills: textList(MAX_SKILLS, 60),
  evidence: optText(1000),
});

const resumeName = reqText(120, "Name");
export const resumeSchema = z
  .object({ name: resumeName, kind: z.enum(RESUME_KINDS), target_role: optText(120), job_id: optUuid, reason: optText(500) })
  .refine((v) => v.kind !== "job" || (v.reason ?? "").length >= 3, { message: "Say why this job needs its own resume", path: ["reason"] })
  .transform((v) => ({ ...v, job_id: v.kind === "job" ? v.job_id : null }));
export const resumeDetailsSchema = z.object({ name: resumeName, target_role: optText(120), reason: optText(500) });
export const resumeVersionSchema = z.object({
  change_note: reqText(2000, "What changed").refine((v) => v.length >= 3, "Say what changed"),
  based_on: optUuid,
  content: optText(100_000),
});

export const submissionSchema = z.object({
  job_id: z.uuid("Pick a job"),
  vendor_id: optUuid,
  recruiter_id: optUuid,
  status: z.enum(SUBMISSION_STATUSES).default("prospect"),
  rate: optMoney,
  rate_unit: z.enum(RATE_UNITS).default("hourly"),
  rtr: z.enum(RTR_STATUSES).default("not_requested"),
  next_step: optText(300),
  // Left alone when the form does not have them.
  follow_up_on: optDay.optional(),
  resume_version_id: optUuid.optional(),
  tailoring_notes: optText(2000).optional(),
  sent_on: optDay.optional(),
  portal: optText(300).optional(),
  confirmed_on: optDay.optional(),
  confirmation_ref: optText(200).optional(),
  contacted_on: optDay.optional(),
  rtr_expires_on: optDay.optional(),
  notes: optText(5000),
});

/** The choice in the list of vendors that asks for a name. */
export const NEW_VENDOR = "new";
export const newVendorSchema = z.object({ new_vendor: reqText(160, "The name of the vendor") });

/** A submission stays with its job, whatever the form says. */
export const submissionEditSchema = submissionSchema.omit({ job_id: true });

/** The two short forms on the page of a submission. */
export const nextStepSchema = submissionSchema.pick({ next_step: true, follow_up_on: true });
export const submissionNotesSchema = submissionSchema.pick({ notes: true });

/** `starts_at` as typed: interviewTime() reads it in the person's time zone. */
export const interviewSchema = z.object({
  starts_at: reqText(40, "Date and time"),
  kind: z.enum(INTERVIEW_KINDS, "Choose a kind"),
  interviewer: optText(200),
  round: optText(80),
  notes: optText(5000),
});
export const interviewEditSchema = interviewSchema.extend({ status: z.enum(INTERVIEW_STATUSES, "Choose a result") });

export const submissionStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum(SUBMISSION_STATUSES),
});

export const jobStageSchema = z.object({ id: z.uuid(), stage: z.enum(JOB_STAGES) });

export const preferencesSchema = z.object({
  minutes_per_day: z.literal("").transform(() => null).or(wholeNumber(5, 960)),
  follow_up_days: wholeNumber(1, 90),
});

export const taskSchema = z.object({
  title: reqText(200, "Task"),
  due_at: optDateTime,
  company_id: optUuid,
  contact_id: optUuid,
  job_id: optUuid,
  submission_id: optUuid,
});

export const activitySchema = z.object({
  kind: z.enum(ACTIVITY_KINDS),
  summary: reqText(5000, "Summary"),
  link_url: optUrl(500),
  occurred_at: optDateTime,
  company_id: optUuid,
  contact_id: optUuid,
  job_id: optUuid,
  submission_id: optUuid,
});

export const profileSchema = z.object({
  full_name: optText(120),
  headline: optText(200),
  location: optText(120),
  work_authorization: optText(80),
  target_rate: optMoney,
  target_rate_unit: z.enum(RATE_UNITS).default("hourly"),
});

export const signUpSchema = z.object({
  full_name: reqText(120, "Name"),
  email: z.email("Enter a valid email address").max(254),
  password: z.string().min(8, "Use at least 8 characters").max(72, "Use 72 characters or fewer"),
});

export const signInSchema = z.object({
  email: z.email("Enter a valid email address").max(254),
  password: z.string().min(1, "Enter your password").max(72),
});

export const forgotPasswordSchema = signInSchema.pick({ email: true });

export const resetPasswordSchema = z
  .object({
    password: signUpSchema.shape.password,
    confirm_password: z.string(),
    access_token: z.string().min(1).max(8192),
    refresh_token: z.string().min(1).max(1024),
  })
  .refine((v) => v.password === v.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
  });

export const changePasswordSchema = z
  .object({
    current_password: signInSchema.shape.password,
    password: signUpSchema.shape.password,
    confirm_password: z.string(),
  })
  .refine((v) => v.password === v.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
  });

const workspaceName = reqText(120, "Name");

export const workspaceSchema = z.object({
  type: z.enum(["personal", "organization"], "Choose who the workspace is for"),
  name: workspaceName,
});
export const renameSchema = z.object({ name: workspaceName });
export const inviteSchema = z.object({
  email: z.string().trim().pipe(z.email("Enter a valid email address").max(254)),
  role: z.string().min(1, "Choose a role"),
});

/** The person already has a submission for this job through the same vendor. */
export type SubmissionConflict = {
  /** update: no exception possible. When the other one is active, all a person can do is open it. */
  mode: "create" | "update";
  kind: "active" | "closed";
  /** The existing submission. The newest active one, when there are several. */
  id: string;
  job_id: string;
  /** Job title. */
  title: string;
  /** null: direct application. */
  vendor: string | null;
  /** Ready to show: Status, Rate, Submitted or added, RTR, Recruiter. Dates in the person's zone. */
  facts: { label: string; value: string }[];
  /** The day it was rejected or withdrawn, ready to show. Not there when the history does not have it. */
  closedOn?: string;
  /** More of them through the same vendor, active ones first. */
  others?: { id: string; label: string }[];
  /** The second warning: another vendor already sent it. */
  alsoSent?: string;
  /** Other vendors with a signed RTR, one a line. Also the value for $rtrAlso. */
  rtrAlso?: string;
  /** Value for $allowDuplicate. */
  submitAs: SubmissionStatus;
};

/** A record that may be the same as the one being added. `addLinkTo` is the job that can take the new link. */
export type SimilarRecord = {
  href: string;
  label: string;
  reasons: string[];
  /** What speaks against it, such as another location. */
  differs?: string;
  /** Its submissions, one a line. */
  lines: string[];
  strong: boolean;
  addLinkTo?: string;
};

export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  ok?: boolean;
  message?: string;
  duplicateId?: string;
  linkExpired?: boolean;
  /** The page of the record that was added. The form links to it after its message. */
  open?: string;
  link?: string;
  conflict?: SubmissionConflict;
  /** A question about the name of a new vendor in the form of a submission. Each answer is the value for $vendorAnswer. */
  vendorQuestion?: { text: string; found: { href: string; label: string; about: string; use?: { label: string; value: string } }[]; add?: string };
  /** The answer that was given to it. The form sends it again with the answers to later questions. */
  vendorAnswer?: string;
  /** A question to answer before saving. */
  confirm?: string;
  similar?: (SimilarRecord & {
    /** The id of an archived record, which can be brought back. */
    archivedId?: string;
  })[];
  skipped?: string[];
  /** Texts that were saved elsewhere while the person typed in the same fields, and the new fingerprints of all that changed: src/lib/seen.ts. */
  newer?: { label: string; value: string }[];
  seen?: Record<string, string>;
};

/**
 * Parses FormData with a schema. Fields missing from the form are passed as undefined
 * so defaults apply. Returns either the data or a FormState describing what is wrong.
 */
export function parseForm<S extends z.ZodType>(
  schema: S,
  formData: FormData,
): { data: z.output<S>; error?: undefined } | { data?: undefined; error: FormState } {
  const raw: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$")) raw[key] = value;
  }
  const result = schema.safeParse(raw);
  if (result.success) return { data: result.data };
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  const first = Object.entries(fieldErrors)[0];
  return { error: { error: first ? first[1] : "Check the form and try again", fieldErrors } };
}
