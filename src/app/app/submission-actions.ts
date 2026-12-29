"use server";

import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireUser } from "@/lib/auth";
import type { SubmissionStatus } from "@/lib/domain";
import { jobSearchEnabled } from "@/lib/env";
import { addDays, sentDates } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { parseForm, submissionSchema, submissionStatusSchema, type FormState } from "@/lib/validation";
import { askBeforeDuplicate, dbFailure, edited, finish, getId, keepSharedActivities, refresh, saveIfUnchanged, statusChanged, submittedAt } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type SubmissionInput = z.output<typeof submissionSchema>;

/** What to save from the submission form. Dates and the resume only when the form has them. */
async function submissionRow(input: SubmissionInput, current: { submitted_at: string | null; resume_version_id?: string | null } | null) {
  const { sent_on, ...row } = input;
  const before = current?.submitted_at ?? null;
  const resume = await resumeUsed(row.resume_version_id, current?.resume_version_id);
  if (sent_on === undefined || row.confirmed_on === undefined) return { row: { ...row, ...submittedAt(row.status, before), ...resume } };
  const dates = sentDates({ status: row.status, sent_on, confirmed_on: row.confirmed_on }, before, new Date(), await getTimeZone());
  if ("error" in dates) return { error: { error: dates.error, fieldErrors: { [dates.field]: dates.error } } satisfies FormState };
  return { row: { ...row, ...dates, ...resume } };
}

/** The day a resume was chosen for an application. Nothing when the form has no resume field or the choice is the same. */
async function resumeUsed(chosen: string | null | undefined, before: string | null | undefined) {
  if (chosen === undefined || chosen === (before ?? null)) return {};
  return { resume_used_on: chosen ? dayKey(new Date(), await getTimeZone()) : null };
}

export async function createSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(submissionSchema, formData);
  if (parsed.error) return parsed.error;
  const { row, error: refused } = await submissionRow(parsed.data, null);
  if (refused) return refused;
  const ask = await askBeforeDuplicate(supabase, formData, parsed.data);
  if (ask) return ask;
  const { error } = await supabase.from("submissions").insert({ ...row, user_id: user.id });
  if (error) {
    return dbFailure(
      error,
      parsed.data.vendor_id
        ? "This vendor already has a submission for this job. Update that one instead."
        : "You already have a direct application for this job.",
    );
  }
  refresh();
  return { ok: true };
}

export async function updateSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(submissionSchema, formData);
  if (parsed.error) return parsed.error;
  const { data: current, error: missing } = await supabase
    .from("submissions")
    .select(jobSearchEnabled() ? "submitted_at, status, resume_version_id" : "submitted_at, status")
    .eq("id", id)
    .single<{ status: SubmissionStatus; submitted_at: string | null; resume_version_id?: string | null }>();
  // Without the date it was sent, saving could replace it with today.
  if (missing) return missing.code === "PGRST116" ? { error: "That no longer exists. Refresh and try again." } : dbFailure(missing);
  // An old form still holds the old status. Saving that could turn a sent submission into one that was never sent.
  const before = formData.get("$status_before");
  if (current.status !== before) return statusChanged(current.status);
  const { row, error: refused } = await submissionRow(parsed.data, current);
  if (refused) return refused;
  const ask = await askBeforeDuplicate(supabase, formData, { ...parsed.data, id }, current.status);
  if (ask) return ask;
  const { saved, refused: changed } = await saveIfUnchanged(supabase, id, current.status, row);
  if (changed) return changed;
  return edited(saved, "This vendor already has a submission for this job.");
}

export async function setSubmissionStatus(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const parsed = submissionStatusSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("$allowDuplicate") ?? formData.get("status"),
  });
  if (!parsed.success) return { error: "Choose a status from the list." };
  const { id, status } = parsed.data;
  // Without the date it already has, a submission would get today's.
  const { data: current, error } = await supabase
    .from("submissions")
    .select("submitted_at, status, job_id, vendor_id")
    .eq("id", id)
    .maybeSingle<{ submitted_at: string | null; status: SubmissionStatus; job_id: string; vendor_id: string | null }>();
  if (error) return finish({ data: null, error }, "Nothing was saved.");
  if (!current) return finish({ data: null, error }, "Nothing was saved.");
  // The list, or the question that "Save anyway" answers, can be older than a change made elsewhere.
  if (current.status !== formData.get("$status_before")) return statusChanged(current.status);
  const ask = await askBeforeDuplicate(supabase, formData, { id, job_id: current.job_id, vendor_id: current.vendor_id, status }, current.status);
  if (ask) return ask;
  const change = { status, ...submittedAt(status, current.submitted_at), ...(status === "prospect" && jobSearchEnabled() ? { confirmed_on: null } : {}) };
  const { saved, refused } = await saveIfUnchanged(supabase, id, current.status, change);
  return refused ?? finish(saved, "Nothing was saved.");
}

/** The person followed up, so ask again after their usual number of days. */
export async function followedUp(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const { data, error } = await supabase.from("search_preferences").select("follow_up_days").maybeSingle();
  if (error) return dbFailure(error);
  const next = addDays(dayKey(new Date(), await getTimeZone()), data?.follow_up_days ?? 7);
  return finish(await supabase.from("submissions").update({ follow_up_on: next }).eq("id", getId(formData)).select("id"), "Nothing was saved.");
}

export async function deleteSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  // The same words as keep_sent_submission() in the migrations.
  const stays: FormState = { error: "A submission that was sent cannot be deleted. Withdraw it instead." };
  const sent = () => supabase.from("submissions").select("id").eq("id", id).not("submitted_at", "is", null);
  const before = await sent();
  if (before.error) return finish(before, "Nothing was deleted.");
  if (before.data.length) return stays;
  const detached = await keepSharedActivities(supabase, "submission_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  // The condition is part of the delete too, for a save at the same moment.
  const result = await supabase.from("submissions").delete().eq("id", id).is("submitted_at", null).select("id");
  if (!result.error && !result.data.length) {
    const now = await sent();
    if (now.error) return finish(now, "Nothing was deleted.");
    if (now.data.length) return stays;
  }
  return finish(result, "Nothing was deleted.");
}
