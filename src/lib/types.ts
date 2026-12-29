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

/** One row of the view submission_list: a submission with the names it needs in a table, a filter or a file. */
export type SubmissionListRow = Pick<
  Submission,
  | "id" | "job_id" | "vendor_id" | "recruiter_id" | "status" | "pipeline_stage" | "rate" | "rate_unit" | "rtr" | "rtr_expires_on" | "contacted_at"
  | "submitted_at" | "follow_up_on" | "next_step" | "notes" | "duplicate_of" | "duplicate_reason" | "created_at" | "updated_at"
> &
  Pick<Job, "reference_id" | "source_url" | "location" | "work_mode" | "employment_type" | "source" | "end_client_id"> & {
    workspace_id: string;
    job_title: string;
    job_status: JobStatus;
    platform: string | null; // the site of the link
    company_name: string | null; // the end client or employer
    vendor_name: string | null; // null: direct application
    vendor_relationship: Company["relationship"];
    recruiter_name: string | null;
    recruiter_email: string | null;
    recruiter_phone: string | null;
    activity_kinds: ActivityKind[] | null;
    last_activity_at: string;
    submission_number: number | null; // 1, 2, 3 for the same job and vendor. null: an organization's
  };

/** One row of the view job_list. `description` is long: name the columns to read when a list does not show it. */
export type JobListRow = Pick<
  Job,
  | "id" | "title" | "reference_id" | "source_url" | "location" | "work_mode" | "employment_type" | "source" | "status" | "stage"
  | "end_client_id" | "posted_on" | "description" | "created_at"
> & { workspace_id: string; updated_at: string; platform: string | null; company_name: string | null; submission_count: number; sent_count: number };

/** One row of the view company_list. */
export type CompanyListRow = Company & {
  workspace_id: string;
  updated_at: string;
  recruiter_count: number; // contacts that are not archived
  submission_count: number;
  open_submission_count: number; // neither hired, rejected nor withdrawn
  last_activity_at: string | null;
};

/** One row of the view contact_list. */
export type ContactListRow = Omit<Contact, "gmail_read_at"> & {
  workspace_id: string;
  updated_at: string;
  company_name: string | null;
  company_kind: CompanyKind | null;
  submission_count: number; // as the recruiter
  last_activity_at: string | null;
};

export type SavedView = {
  id: string;
  page: "submissions" | "jobs" | "companies" | "contacts";
  name: string;
  query: string; // the part of the address after "?"
  is_default: boolean; // change it with set_default_view()
  created_at: string;
  updated_at: string;
};
