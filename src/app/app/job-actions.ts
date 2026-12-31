"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { chunk } from "@/lib/gmail-parse";
import { RULES_VERSION, scoreJob } from "@/lib/job-score";
import type { Job } from "@/lib/types";
import { jobDetailsSchema, jobSchema, jobStageSchema, parseForm, type FormState } from "@/lib/validation";
import { loadMe } from "./_components/search-data";
import { dbFailure, edited, finish, getId, keepSharedActivities, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

export async function createJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(jobSchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase
    .from("jobs")
    .insert({ ...parsed.data, user_id: user.id })
    .select("id")
    .single();
  if (error) return dbFailure(error);
  refresh();
  redirect(`/app/jobs/${data.id}?created=1`);
}

export async function updateJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = jobSearchEnabled() ? parseForm(jobDetailsSchema, formData) : parseForm(jobSchema, formData);
  if (parsed.error) return parsed.error;
  return edited(await supabase.from("jobs").update(parsed.data).eq("id", id).select("id"));
}

export async function deleteJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  // Deleting a job deletes its submissions. One sent between this check and the delete is only safe once the
  // database refuses it too (20261227000000_job_search.sql).
  const sent = await supabase.from("submissions").select("id").eq("job_id", id).not("submitted_at", "is", null).limit(1);
  if (sent.error) return finish(sent, "Nothing was deleted.");
  if (sent.data.length) return { error: "This job has a submission that was sent, so it stays on record." };
  // First from its submissions, which are deleted too, and then from the job.
  const own = await supabase.from("submissions").select("id").eq("job_id", id);
  if (own.error) return finish(own, "Nothing was deleted.");
  for (const ids of chunk(own.data.map((s) => s.id as string), 100)) {
    const freed = await keepSharedActivities(supabase, "submission_id", ids);
    if (freed.error) return finish(freed, "Nothing was deleted.");
  }
  const detached = await keepSharedActivities(supabase, "job_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const result = finish(await supabase.from("jobs").delete().eq("id", id).select("id"), "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/jobs");
}

export async function setJobStage(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const parsed = parseForm(jobStageSchema, formData);
  if (parsed.error) return { error: "Choose a stage from the list." };
  const { id, stage } = parsed.data;
  // A decision keeps the score it was based on, because the job and the person's facts can change later.
  if (stage === "approved" || stage === "skipped") {
    const job = await supabase.from("jobs").select("*").eq("id", id).maybeSingle<Job>();
    if (job.error) return dbFailure(job.error);
    if (!job.data) return { error: "That no longer exists. Refresh and try again." };
    const s = scoreJob(job.data, await loadMe(supabase));
    const reasons = [...s.parts, ...s.warnings.map((why) => ({ part: "warning", why }))];
    const { error } = await supabase.from("job_scores").insert({ job_id: id, score: s.score, reasons, rules_version: RULES_VERSION });
    if (error) return dbFailure(error);
  }
  return finish(await supabase.from("jobs").update({ stage }).eq("id", id).select("id"), "Nothing was saved.");
}
