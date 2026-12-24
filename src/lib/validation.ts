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
} from "@/lib/domain";
import { JOB_STAGES } from "@/lib/job-search";

/** Optional text: trims, turns "" into null, caps length. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((v) => (v === "" ? null : v))
    .nullish()
    .transform((v) => v ?? null);

const reqText = (max: number, label: string) =>
  z.string().trim().min(1, `${label} is required`).max(max, `Must be ${max} characters or fewer`);

const optUrl = (max: number) =>
  optText(max).refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Enter a full link starting with https://");

const optEmail = optText(254).refine(
  (v) => v === null || z.email().safeParse(v).success,
  "Enter a valid email address",
);

const optUuid = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullish()
  .transform((v) => v ?? null)
  .refine((v) => v === null || z.uuid().safeParse(v).success, "Invalid selection");

const optMoney = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v.replace(/[$,\s]/g, ""))))
  .nullish()
  .transform((v) => v ?? null)
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 100_000_000), "Enter a valid amount");

/** HTML datetime-local / date input -> ISO string or null. */
const optDateTime = z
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
const optDay = optText(10).refine((v) => v === null || z.iso.date().safeParse(v).success, "Enter a valid date");

const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter a whole number")
    .transform(Number)
    .refine((n) => n >= min && n <= max, `Enter a number from ${min} to ${max}`);

export const companySchema = z.object({
  name: reqText(160, "Name"),
  kind: z.enum(COMPANY_KINDS),
  website: optUrl(300),
  location: optText(120),
  notes: optText(5000),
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

export const submissionSchema = z.object({
  job_id: z.uuid("Pick a job"),
  vendor_id: optUuid,
  recruiter_id: optUuid,
  status: z.enum(SUBMISSION_STATUSES).default("prospect"),
  rate: optMoney,
  rate_unit: z.enum(RATE_UNITS).default("hourly"),
  rtr: z.enum(RTR_STATUSES).default("not_requested"),
  next_step: optText(300),
  follow_up_on: optDay.optional(), // left alone when the form does not have it
  notes: optText(5000),
});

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

export type FormState = { error?: string; fieldErrors?: Record<string, string>; ok?: boolean; message?: string; duplicateId?: string; linkExpired?: boolean; link?: string; similar?: { id: string; label: string }[]; skipped?: string[] };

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
