"use server";

import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireUser } from "@/lib/auth";
import type { SubmissionStatus } from "@/lib/domain";
import { jobSearchEnabled } from "@/lib/env";
import { addDays, sentDates } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { parseForm, submissionEditSchema, submissionSchema, submissionStatusSchema, type FormState } from "@/lib/validation";
import { askBeforeSaving, dbFailure, edited, explainConflict, finish, getId, keepSharedActivities, refresh, saveIfUnchanged, statusChanged, submissionChanged, submittedAt } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type Current = {
  status: SubmissionStatus;
  submitted_at: string | null;
  confirmed_on: string | null;
  vendor_id: string | null;
  job_id: string;
  resume_version_id: string | null;
  updated_at: string;
};

/** What to save from the submission form. The resume only when the form has it. */
async function submissionRow<T extends z.output<typeof submissionEditSchema>>(input: T, current: Current | null) {
  const { sent_on, ...row } = input;
  const before = current?.submitted_at ?? null;
  const resume = await resumeUsed(row.resume_version_id, current?.resume_version_id);
  if (sent_on === undefined) return { row: { ...row, ...submittedAt(row.status, before), ...resume } };
  // Without its own field the saved confirmation counts: it must still fit the date sent.
  const confirmed_on = row.confirmed_on === undefined ? (current?.confirmed_on ?? null) : row.confirmed_on;
  const dates = sentDates({ status: row.status, sent_on, confirmed_on }, before, new Date(), await getTimeZone());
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
  const { ask, exception } = await askBeforeSaving(supabase, formData, parsed.data);
  if (ask) return ask;
  const { error } = await supabase.from("submissions").insert({ ...row, ...exception, user_id: user.id });
  if (error) return error.code === "23505" ? explainConflict(supabase, parsed.data) : dbFailure(error);
  refresh();
  return { ok: true };
}

export async function updateSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(submissionEditSchema, formData);
  if (parsed.error) return parsed.error;
  const { data: current, error: missing } = await supabase
    .from("submissions")
    .select("submitted_at, status, confirmed_on, vendor_id, job_id, resume_version_id, updated_at")
    .eq("id", id)
    .single<Current>();
  // Without the date it was sent, saving could replace it with today.
  if (missing) return missing.code === "PGRST116" ? { error: "That no longer exists. Refresh and try again." } : dbFailure(missing);
  // An old form still holds old values. Saving those could turn a sent submission into one that was never sent.
  if (current.status !== formData.get("$status_before")) return statusChanged(current.status);
  if (current.updated_at !== formData.get("$version")) return submissionChanged();
  const { row, error: refused } = await submissionRow(parsed.data, current);
  if (refused) return refused;
  const next = { id, job_id: current.job_id, vendor_id: parsed.data.vendor_id, status: parsed.data.status };
  const { ask } = await askBeforeSaving(supabase, formData, next, current);
  if (ask) return ask;
  const { saved, refused: changed } = await saveIfUnchanged(supabase, id, current, row);
  if (changed) return changed;
  return saved.error?.code === "23505" ? explainConflict(supabase, next, current) : edited(saved);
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
  const next = { id, job_id: current.job_id, vendor_id: current.vendor_id, status };
  const { ask } = await askBeforeSaving(supabase, formData, next, current);
  if (ask) return ask;
  const change = { status, ...submittedAt(status, current.submitted_at), ...(status === "prospect" ? { confirmed_on: null } : {}) };
  const { saved, refused } = await saveIfUnchanged(supabase, id, { status: current.status }, change);
  if (refused) return refused;
  return saved.error?.code === "23505" ? explainConflict(supabase, next, current) : finish(saved, "Nothing was saved.");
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
