"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { SENT_TO_CLIENT, SUBMISSION_STATUS_LABEL, wouldDuplicate, type SubmissionStatus } from "@/lib/domain";
import { chunk } from "@/lib/gmail-parse";
import { RULES_VERSION, scoreJob } from "@/lib/job-score";
import type { Job } from "@/lib/types";
import { loadMe } from "./_components/search-data";
import { addDays, sentDates } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey, localToIso } from "@/lib/timezone";
import {
  activitySchema,
  companySchema,
  contactSchema,
  jobDetailsSchema,
  jobSchema,
  jobStageSchema,
  parseForm,
  preferencesSchema,
  profileSchema,
  submissionSchema,
  submissionStatusSchema,
  taskSchema,
  type FormState,
} from "@/lib/validation";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type DbError = { code?: string; message: string } | null;

function dbFailure(error: DbError, duplicateMessage = "That already exists."): FormState {
  if (error?.code === "23505") return { error: duplicateMessage };
  if (error?.code === "23503") return { error: "A linked record no longer exists. Refresh and try again." };
  return { error: `Something went wrong saving that. Please try again. Reference: ${logError("personal records", error)}` };
}

/** Ends an action that changes or deletes one record. The person must learn when it did not happen. */
function finish({ data, error }: { data: unknown[] | null; error: DbError }, failed: string): FormState {
  if (error?.code === "P0001") return { error: error.message }; // written for the person, in the migrations
  if (error) return { error: `${failed} Please try again. Reference: ${logError("personal records", error)}` };
  if (!data?.length) return { error: "That no longer exists. Refresh the page." };
  refresh();
  return { ok: true };
}

/** datetime-local inputs carry no zone, so read them in the visitor's. */
async function zoned(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value === "string" && value) formData.set(key, localToIso(value, await getTimeZone()));
}

/** Ends an edit. The form stays as it is when nothing was saved. */
function edited({ data, error }: { data: unknown[] | null; error: DbError }, duplicateMessage?: string): FormState {
  return error ? dbFailure(error, duplicateMessage) : finish({ data, error }, "Nothing was saved.");
}

const idSchema = z.uuid();
function getId(formData: FormData, key = "id"): string {
  const parsed = idSchema.safeParse(formData.get(key));
  if (!parsed.success) throw new Error("Invalid id");
  return parsed.data;
}

function refresh(...paths: string[]) {
  revalidatePath("/app", "layout");
  for (const p of paths) revalidatePath(p);
}

/** A prospect has not been submitted; anything further gets stamped once. Withdrawing does not mean it was sent. */
function submittedAt(status: string, existing: string | null | undefined) {
  if (status === "prospect") return { submitted_at: null };
  return existing || status === "withdrawn" ? {} : { submitted_at: new Date().toISOString() };
}

/**
 * The database deletes every activity that is linked to a deleted company, contact, job or submission. Call this before the delete: it
 * detaches the activities that also belong to something else, so that history stays. If the delete then fails, they have
 * lost only the link. Tasks need nothing: the database only unlinks them.
 */
function keepSharedActivities(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], column: "company_id" | "contact_id" | "job_id" | "submission_id", ids: string[]) {
  const others = ["company_id", "contact_id", "job_id", "submission_id"].filter((c) => c !== column);
  return supabase.from("activities").update({ [column]: null }).in(column, ids).or(others.map((c) => `${c}.not.is.null`).join(","));
}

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

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------
export async function createCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase
    .from("companies")
    .insert({ ...parsed.data, user_id: user.id })
    .select("id")
    .single();
  if (error) return dbFailure(error, "You already have a company with that name and type.");
  refresh();
  if (formData.get("$redirect") === "detail") redirect(`/app/companies/${data.id}?created=1`);
  return { ok: true };
}

export async function updateCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  return edited(await supabase.from("companies").update(parsed.data).eq("id", id).select("id"), "You already have a company with that name and type.");
}

export async function deleteCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  // Deleting a vendor empties the vendor of its submissions, and one without a vendor counts as a direct application.
  const sent = await supabase.from("submissions").select("id").eq("vendor_id", id).not("submitted_at", "is", null).limit(1);
  if (sent.error) return finish(sent, "Nothing was deleted.");
  if (sent.data.length) {
    return { error: "Nothing was deleted. You were sent to a job through this company, and that stays on record. Keep it, and write in its notes that you no longer work with it. If it is the wrong company, change the vendor of that submission first." };
  }
  // submissions_job_direct_uniq: a job can have only one direct application. Checked before anything changes, and again by the database.
  const clash: FormState = { error: "Nothing was deleted. A job has a direct application and also an unsent submission through this company. Remove that submission or choose another vendor for it, then delete the company." };
  const unsent = await supabase.from("submissions").select("job_id").eq("vendor_id", id);
  if (unsent.error) return finish(unsent, "Nothing was deleted.");
  // In groups, because the ids are part of the address of the request.
  for (const jobs of chunk(unsent.data.map((s) => s.job_id as string), 100)) {
    const direct = await supabase.from("submissions").select("id").is("vendor_id", null).in("job_id", jobs).limit(1);
    if (direct.error) return finish(direct, "Nothing was deleted.");
    if (direct.data.length) return clash;
  }
  const detached = await keepSharedActivities(supabase, "company_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const deleted = await supabase.from("companies").delete().eq("id", id).select("id");
  if (deleted.error?.code === "23505") return clash;
  const result = finish(deleted, "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/companies");
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------
export async function createContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  if (formData.get("$allowDuplicate") !== "1") {
    const exact = (v: string) => v.replace(/[%_\\]/g, (m) => `\\${m}`);
    const query = supabase.from("contacts").select("id").ilike("full_name", exact(parsed.data.full_name));
    const { data: same, error: unread } = await (parsed.data.email
      ? query.ilike("email", exact(parsed.data.email))
      : query.is("email", null)
    ).limit(1);
    if (unread) return dbFailure(unread);
    if (same?.length) {
      return { error: "You already have a contact with this name and email.", duplicateId: same[0]!.id as string };
    }
  }
  const { data, error } = await supabase
    .from("contacts")
    .insert({ ...parsed.data, user_id: user.id })
    .select("id")
    .single();
  if (error) return dbFailure(error);
  refresh();
  if (formData.get("$redirect") === "detail") redirect(`/app/contacts/${data.id}?created=1`);
  return { ok: true };
}

export async function updateContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  return edited(await supabase.from("contacts").update(parsed.data).eq("id", id).select("id"));
}

export async function deleteContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const detached = await keepSharedActivities(supabase, "contact_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const result = finish(await supabase.from("contacts").delete().eq("id", id).select("id"), "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/contacts");
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

/** Many clients reject someone who arrives twice, so ask before a submission becomes the second one that was sent. */
async function askBeforeDuplicate(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  formData: FormData,
  next: { id?: string; job_id: string; vendor_id: string | null; status: SubmissionStatus },
  before: SubmissionStatus = "prospect",
): Promise<FormState | null> {
  if (formData.get("$allowDuplicate") || SENT_TO_CLIENT.has(before) || !SENT_TO_CLIENT.has(next.status)) return null;
  const { data, error } = await supabase
    .from("submissions")
    .select("id, status, vendor_id, vendor:companies(name)")
    .eq("job_id", next.job_id);
  if (error) return finish({ data: null, error }, "Nothing was saved.");
  const others = data as unknown as { id: string; status: SubmissionStatus; vendor_id: string | null; vendor: { name: string } | null }[];
  // The database refuses the same vendor twice, with its own message.
  if (others.some((s) => s.id !== next.id && s.vendor_id === next.vendor_id)) return null;
  const sent = wouldDuplicate(others, next.id ?? "", next.status);
  if (!sent) return null;
  const who = sent.vendor_id ? `Already sent by ${sent.vendor?.name ?? "another vendor"}.` : "You already applied directly.";
  const duplicate = `${who} Many clients reject candidates who arrive twice. Nothing was saved yet.`;
  return { error: duplicate, fieldErrors: { duplicate, duplicateStatus: next.status } };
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

const statusChanged = (now: SubmissionStatus): FormState => {
  refresh(); // the form shows what was saved elsewhere; what was typed in other fields stays
  return { error: `Nothing was saved: the status changed to ${SUBMISSION_STATUS_LABEL[now]} after you opened this form. Check the form, then save again.` };
};

/** Saves only while the status is still the one the person saw, for another save at the same moment. */
async function saveIfUnchanged(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], id: string, before: SubmissionStatus, values: object) {
  const saved = await supabase.from("submissions").update(values).eq("id", id).eq("status", before).select("id");
  if (saved.error || saved.data.length) return { saved };
  const now = await supabase.from("submissions").select("status").eq("id", id).maybeSingle<{ status: SubmissionStatus }>();
  if (now.error) return { saved, refused: dbFailure(now.error) };
  return { saved, refused: now.data ? statusChanged(now.data.status) : undefined };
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

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
export async function createTask(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  await zoned(formData, "due_at");
  const parsed = parseForm(taskSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("tasks").insert({ ...parsed.data, user_id: user.id });
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function finishTask(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return finish(await supabase.from("tasks").update({ completed_at: new Date().toISOString() }).eq("id", getId(formData)).select("id"), "Nothing was saved.");
}

export async function toggleTask(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const done = formData.get("done") === "true";
  const change = { completed_at: done ? new Date().toISOString() : null };
  return finish(await supabase.from("tasks").update(change).eq("id", getId(formData)).select("id"), "Nothing was saved.");
}

export async function deleteTask(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return finish(await supabase.from("tasks").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
}

// ---------------------------------------------------------------------------
// Activities (notes, call logs, email links, meetings)
// ---------------------------------------------------------------------------
export async function createActivity(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  await zoned(formData, "occurred_at");
  const parsed = parseForm(activitySchema, formData);
  if (parsed.error) return parsed.error;
  const { occurred_at, ...rest } = parsed.data;
  const { error } = await supabase.from("activities").insert({
    ...rest,
    ...(occurred_at ? { occurred_at } : {}),
    user_id: user.id,
  });
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function deleteActivity(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return finish(await supabase.from("activities").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
export async function updateProfile(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(profileSchema, formData);
  if (parsed.error) return parsed.error;
  return edited(await supabase.from("profiles").update(parsed.data).eq("id", user.id).select("id"));
}

export async function savePreferences(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const parsed = parseForm(preferencesSchema, formData);
  if (parsed.error) return parsed.error;
  // The database fills in the person's own workspace.
  const { error } = await supabase.from("search_preferences").upsert(parsed.data, { onConflict: "workspace_id" });
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}
