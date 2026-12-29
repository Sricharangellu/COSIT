import type {
  ActivityKind,
  CompanyKind,
  EmploymentType,
  JobStatus,
  RateUnit,
  RtrStatus,
  SubmissionStatus,
  WorkMode,
} from "@/lib/domain";
import type { JobStage } from "@/lib/job-search";

// Row shapes for the tables in supabase/migrations. Keep in sync with the schema.

export type Profile = {
  id: string;
  full_name: string | null;
  headline: string | null;
  location: string | null;
  work_authorization: string | null;
  target_rate: number | null;
  target_rate_unit: RateUnit;
  plan: "free" | "pro" | "premium";
};

export type Company = {
  id: string;
  name: string;
  kind: CompanyKind;
  website: string | null;
  location: string | null;
  notes: string | null;
  relationship: "active" | "preferred" | "paused" | "avoid" | null; // null: not set
  address: string | null;
  email: string | null;
  phone: string | null;
  archived_at: string | null; // hidden from lists and choices
  created_at: string;
};

export type Contact = {
  id: string;
  company_id: string | null;
  full_name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  notes: string | null;
  last_contacted_at: string | null;
  gmail_read_at: string | null;
  archived_at: string | null; // hidden from lists and choices
  created_at: string;
};

export type Job = {
  id: string;
  title: string;
  end_client_id: string | null;
  location: string | null;
  work_mode: WorkMode | null;
  employment_type: EmploymentType | null; // null: the posting does not say
  duration: string | null;
  description: string | null;
  source_url: string | null;
  status: JobStatus;
  stage: JobStage;
  source: string | null;
  posted_on: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_unit: RateUnit;
  skills: string[];
  preferred_skills: string[];
  min_years: number | null;
  more_links: string[];
  pay_note: string | null;
  reference_id: string | null;
  verified_on: string | null;
  created_at: string;
};

export type Submission = {
  id: string;
  job_id: string;
  vendor_id: string | null;
  recruiter_id: string | null;
  status: SubmissionStatus;
  rate: number | null;
  rate_unit: RateUnit;
  rtr: RtrStatus;
  rtr_expires_on: string | null;
  contacted_at: string | null;
  /** Worked out by the database from status, rtr and contacted_at. Never written. */
  pipeline_stage: "new" | "vendor_contacted" | "rtr_pending" | "rtr_signed" | "submitted" | "interview" | "offer" | "hired" | "rejected" | "withdrawn";
  submitted_at: string | null;
  resume_version_id: string | null;
  resume_used_on: string | null;
  tailoring_notes: string | null;
  portal: string | null;
  confirmed_on: string | null;
  confirmation_ref: string | null;
  follow_up_on: string | null;
  next_step: string | null;
  notes: string | null;
  duplicate_of: string | null;
  duplicate_reason: string | null; // only an exception has one, and keeps it when the original is deleted
  created_at: string;
  updated_at: string;
};

export type Task = {
  id: string;
  title: string;
  due_at: string | null;
  completed_at: string | null;
  company_id: string | null;
  contact_id: string | null;
  job_id: string | null;
  submission_id: string | null;
  created_at: string;
};

export type Activity = {
  id: string;
  kind: ActivityKind;
  summary: string;
  link_url: string | null;
  occurred_at: string;
  company_id: string | null;
  contact_id: string | null;
  job_id: string | null;
  submission_id: string | null;
  external_id?: string | null;
};

type Named = { id: string; name: string } | null;
type NamedContact = { id: string; full_name: string } | null;

export type SubmissionWithRefs = Submission & {
  job: (Pick<Job, "id" | "title" | "location" | "employment_type"> & { end_client: Named }) | null;
  vendor: Named;
  recruiter: NamedContact;
};
