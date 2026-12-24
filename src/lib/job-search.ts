import type { EmploymentType, RateUnit, SubmissionStatus, WorkMode } from "@/lib/domain";

// Personal job search. No I/O here. Mirrors supabase/migrations/20261227000000_job_search.sql; keep the two in sync.

/** Before applying. Once a submission is sent, its status is the stage. */
export const JOB_STAGES = ["discovered", "analyzing", "qualified", "approved", "skipped"] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export const RESUME_KINDS = ["master", "role", "job"] as const;
export type ResumeKind = (typeof RESUME_KINDS)[number];

export const FACT_KINDS = ["skill", "experience", "project", "education", "certification", "achievement", "other"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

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
  file_path: string | null;
  file_name: string | null;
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
  weights: Record<string, number>;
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
