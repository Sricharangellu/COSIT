import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import type { Interview } from "@/lib/interviews";
import { logError } from "@/lib/log";
import { ReadError, maybe, must } from "@/lib/query";
import type { RouteRow } from "@/lib/submission-rules";
import type { Company, Contact, Job, Submission, Task } from "@/lib/types";
import { loadVersionOptions, type VersionOption } from "../../_components/resume-data";
import { all } from "../../_components/search-data";
import { loadChoices } from "../../_components/submission-choices";
import { loadTimeline } from "../../_components/timeline-data";

export type SubmissionRow = Submission & {
  user_id: string | null;
  job: Pick<Job, "id" | "title" | "location" | "work_mode" | "employment_type"> & { end_client: Pick<Company, "id" | "name"> | null };
  vendor: Pick<Company, "id" | "name" | "relationship" | "archived_at"> | null;
  recruiter: Pick<Contact, "id" | "full_name" | "email" | "phone" | "archived_at"> | null;
  resume: { id: string; file_name: string | null } | null;
};
export type Sibling = RouteRow & Pick<Submission, "duplicate_of" | "duplicate_reason">;

/** The submission itself, or null: gone, never there, or not this person's. Once per request, for the title of the tab and the page. */
export const loadSubmission = cache(async (id: string): Promise<SubmissionRow | null> => {
  const { supabase } = await requireUser();
  return maybe(
    await supabase
      .from("submissions")
      .select(
        "*, job:jobs(id, title, location, work_mode, employment_type, end_client:companies(id, name)), vendor:companies(id, name, relationship, archived_at), recruiter:contacts(id, full_name, email, phone, archived_at), resume:resume_versions(id, file_name)",
      )
      .eq("id", id)
      .maybeSingle<SubmissionRow>(),
  );
});

/** A part of the page. `failed`: it could not be read, with the reference for support. */
export type Part<T> = { value: T; failed?: undefined } | { value?: undefined; failed: string };
async function part<T>(load: Promise<T>): Promise<Part<T>> {
  try {
    return { value: await load };
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    return { failed: logError("personal records", error) };
  }
}

/** Everything around the submission. Each part can fail alone. */
export async function loadParts(s: SubmissionRow, withResumes: boolean) {
  const { supabase, user } = await requireUser();
  const [siblings, interviews, tasks, choices, resumes, timeline] = await Promise.all([
    part(
      all<Sibling>((from, to) =>
        supabase.from("submissions").select("id, status, vendor_id, created_at, duplicate_of, duplicate_reason").eq("job_id", s.job_id).order("created_at").order("id").range(from, to),
      ),
    ),
    part(
      all<Interview>((from, to) =>
        supabase.from("interviews").select("id, starts_at, kind, interviewer, round, status, notes, updated_at").eq("submission_id", s.id).order("starts_at").order("id").range(from, to),
      ),
    ),
    part(Promise.resolve(supabase.from("tasks").select("*").eq("submission_id", s.id).order("completed_at", { nullsFirst: true }).order("due_at")).then((r) => must<Task[]>(r))),
    part(loadChoices(supabase)),
    part<VersionOption[]>(withResumes ? loadVersionOptions(supabase) : Promise.resolve([])),
    loadTimeline(supabase, s.id, user.id),
  ]);
  return { siblings, interviews, tasks, choices, resumes, timeline, userId: user.id };
}
