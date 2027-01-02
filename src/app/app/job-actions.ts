"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { chunk } from "@/lib/gmail-parse";
import { RULES_VERSION, scoreJob } from "@/lib/job-score";
import { logError } from "@/lib/log";
import { ReadError } from "@/lib/query";
import { JOB_FORM } from "@/lib/seen";
import type { Job } from "@/lib/types";
import { jobDetailsSchema, jobStageSchema, newJobSchema, parseForm, type FormState } from "@/lib/validation";
import { loadMe } from "./_components/search-data";
import { findSimilarJobs } from "./_components/similar-jobs-data";
import { dbFailure, edited, finish, getId, keepSharedActivities, openEdit, refresh } from "./_lib/action-helpers";
import { companyIds } from "./_lib/company-ids";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Asks before a job is saved twice. A check that failed is never taken for "no match". */
async function askAboutSimilar(supabase: Supabase, job: Parameters<typeof findSimilarJobs>[1], except?: string): Promise<FormState | null> {
  try {
    const similar = await findSimilarJobs(supabase, job, except);
    if (!similar.length) return null;
    const error = "You may already have this job.";
    return { error, fieldErrors: { similar: error }, similar }; // the form shows the question itself, see similar-jobs.tsx
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    return { error: `We couldn't check for similar jobs. Nothing was saved. Try again. Reference: ${logError("personal records", e)}` };
  }
}

/** The posting belongs to a job that is already there, so only its link is kept. */
async function addLinkTo(supabase: Supabase, id: string, link: string | null): Promise<FormState> {
  const known = await supabase.from("jobs").select("source_url, more_links").eq("id", id).maybeSingle<Pick<Job, "source_url" | "more_links">>();
  if (known.error) return dbFailure(known.error);
  if (!known.data || !link) return { error: "That no longer exists. Refresh and try again." };
  const { source_url, more_links } = known.data;
  if (more_links.length >= 20) return { error: "That job already has the most links it can hold." };
  const change = source_url ? { more_links: [...more_links, link] } : { source_url: link };
  const result = edited(await supabase.from("jobs").update(change).eq("id", id).select("id"));
  if (result.error) return result;
  redirect(`/app/jobs/${id}`);
}

/** Saves a new job exactly as the form says. Nothing is read from the description here. */
export async function createJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(newJobSchema, formData);
  if (parsed.error) return parsed.error;
  const { company_name, ...job } = parsed.data;
  if (formData.has("$addLinkTo")) return addLinkTo(supabase, getId(formData, "$addLinkTo"), job.source_url);
  if (!formData.has("$allowDuplicate")) {
    const similar = await askAboutSimilar(supabase, {
      link: job.source_url, reference: job.reference_id ?? null, title: job.title, company: company_name, description: job.description, location: job.location,
    });
    if (similar) return similar;
  }
  let company: string | null = null;
  if (company_name) {
    const companies = await companyIds(supabase, user.id, [{ name: company_name, type: job.employment_type }]);
    if (companies.error) return companies.error;
    company = companies.idOf(company_name);
  }
  const { data, error } = await supabase.from("jobs").insert({ ...job, end_client_id: company, user_id: user.id }).select("id").single();
  if (error) return dbFailure(error);
  refresh();
  redirect(`/app/jobs/${data.id}?created=1`);
}

/** What match_jobs() in the database looks at. */
const COMPARED = ["title", "end_client_id", "source_url", "reference_id", "description"] as const;
type Compared = Pick<Job, (typeof COMPARED)[number]>;
/** A browser sends the line breaks of a text in another form. */
const sameText = (a: string | null, b: string | null) => (a ?? "").replace(/\r\n/g, "\n").trim() === (b ?? "").replace(/\r\n/g, "\n").trim();

export async function updateJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(jobDetailsSchema, formData);
  if (parsed.error) return parsed.error;
  const job = parsed.data;
  const edit = await openEdit(supabase, "jobs", id, formData, job, JOB_FORM);
  if (edit.refused) return edit.refused;
  if (!formData.has("$allowDuplicate")) {
    const saved = await supabase.from("jobs").select(COMPARED.join(", ")).eq("id", id).maybeSingle<Compared>();
    if (saved.error || !saved.data) return finish({ data: null, error: saved.error }, "Nothing was saved.");
    const before = saved.data;
    const now: Compared = { ...job, reference_id: job.reference_id === undefined ? before.reference_id : job.reference_id };
    // Only when what is compared has changed, or every edit of a job that was kept twice on purpose would ask again.
    if (COMPARED.some((k) => !sameText(before[k], now[k]))) {
      let company: string | null = null;
      if (now.end_client_id) {
        const found = await supabase.from("companies").select("name").eq("id", now.end_client_id).maybeSingle<{ name: string }>();
        if (found.error) return finish({ data: null, error: found.error }, "Nothing was saved.");
        company = found.data?.name ?? null;
      }
      const similar = await askAboutSimilar(
        supabase,
        { link: now.source_url, reference: now.reference_id, title: now.title, company, description: now.description, location: job.location },
        id,
      );
      if (similar) return similar;
    }
  }
  const saved = await edit.save();
  return saved.refused ?? edited(saved);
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
