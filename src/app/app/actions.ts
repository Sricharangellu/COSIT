"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getTimeZone } from "@/lib/request-timezone";
import { localToIso } from "@/lib/timezone";
import {
  activitySchema,
  companySchema,
  contactSchema,
  jobSchema,
  parseForm,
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
  console.error("database error", error);
  return { error: "Something went wrong saving that. Please try again." };
}

async function toUtc(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value === "string" && value) formData.set(key, localToIso(value, await getTimeZone()));
}

async function emailTaken(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  email: string | null,
  exceptId?: string,
) {
  if (!email) return false;
  let query = supabase.from("contacts").select("id").ilike("email", email.replace(/[\\%_]/g, "\\$&"));
  if (exceptId) query = query.neq("id", exceptId);
  const { data } = await query.limit(1);
  return Boolean(data?.length);
}

/** Prospects haven't been sent yet; anything later keeps its first sent time. */
function submittedAt(status: string, current: string | null | undefined) {
  return status === "prospect" ? null : (current ?? new Date().toISOString());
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
  if (formData.get("$redirect") === "detail") redirect(`/app/companies/${data.id}`);
  return { ok: true };
}

export async function updateCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("companies").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error, "You already have a company with that name and type.");
  refresh();
  return { ok: true };
}

export async function deleteCompany(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("companies").delete().eq("id", getId(formData));
  refresh();
  redirect("/app/companies");
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------
export async function createContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  if (await emailTaken(supabase, parsed.data.email)) return { error: "You already have a contact with that email." };
  const { data, error } = await supabase
    .from("contacts")
    .insert({ ...parsed.data, user_id: user.id })
    .select("id")
    .single();
  if (error) return dbFailure(error, "You already have a contact with that email.");
  refresh();
  if (formData.get("$redirect") === "detail") redirect(`/app/contacts/${data.id}`);
  return { ok: true };
}

export async function updateContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  if (await emailTaken(supabase, parsed.data.email, id)) return { error: "You already have a contact with that email." };
  const { error } = await supabase.from("contacts").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function deleteContact(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("contacts").delete().eq("id", getId(formData));
  refresh();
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
  redirect(`/app/jobs/${data.id}`);
}

export async function updateJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(jobSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("jobs").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function deleteJob(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("jobs").delete().eq("id", getId(formData));
  refresh();
  redirect("/app/jobs");
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------
export async function createSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(submissionSchema, formData);
  if (parsed.error) return parsed.error;
  const sent = parsed.data.status !== "prospect";
  const { error } = await supabase.from("submissions").insert({
    ...parsed.data,
    user_id: user.id,
    submitted_at: sent ? new Date().toISOString() : null,
  });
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
  const { data: current } = await supabase.from("submissions").select("submitted_at").eq("id", id).single();
  const { error } = await supabase
    .from("submissions")
    .update({ ...parsed.data, submitted_at: submittedAt(parsed.data.status, current?.submitted_at) })
    .eq("id", id);
  if (error) return dbFailure(error, "This vendor already has a submission for this job.");
  refresh();
  return { ok: true };
}

export async function setSubmissionStatus(formData: FormData) {
  const { supabase } = await requireUser();
  const parsed = submissionStatusSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
  });
  if (!parsed.success) return;
  const { id, status } = parsed.data;
  const { data: current } = await supabase
    .from("submissions")
    .select("submitted_at")
    .eq("id", id)
    .single();
  const update = { status, submitted_at: submittedAt(status, current?.submitted_at) };
  await supabase.from("submissions").update(update).eq("id", id);
  refresh();
}

export async function deleteSubmission(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("submissions").delete().eq("id", getId(formData));
  refresh();
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------
export async function createTask(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  await toUtc(formData, "due_at");
  const parsed = parseForm(taskSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("tasks").insert({ ...parsed.data, user_id: user.id });
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function toggleTask(formData: FormData) {
  const { supabase } = await requireUser();
  const done = formData.get("done") === "true";
  await supabase
    .from("tasks")
    .update({ completed_at: done ? new Date().toISOString() : null })
    .eq("id", getId(formData));
  refresh();
}

export async function deleteTask(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("tasks").delete().eq("id", getId(formData));
  refresh();
}

// ---------------------------------------------------------------------------
// Activities (notes, call logs, email links, meetings)
// ---------------------------------------------------------------------------
export async function createActivity(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  await toUtc(formData, "occurred_at");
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

export async function deleteActivity(formData: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("activities").delete().eq("id", getId(formData));
  refresh();
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
export async function updateProfile(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const parsed = parseForm(profileSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Bulk actions (row-level security limits them to the caller's own rows)
// ---------------------------------------------------------------------------
function selectedIds(formData: FormData): string[] {
  return z.array(idSchema).max(500).parse(formData.getAll("ids"));
}

export async function bulkTasks(formData: FormData) {
  const { supabase } = await requireUser();
  const ids = selectedIds(formData);
  if (ids.length === 0) return;
  if (formData.get("intent") === "delete") {
    await supabase.from("tasks").delete().in("id", ids);
  } else {
    await supabase.from("tasks").update({ completed_at: new Date().toISOString() }).in("id", ids);
  }
  refresh();
}

export async function bulkDeleteContacts(formData: FormData) {
  const { supabase } = await requireUser();
  const ids = selectedIds(formData);
  if (ids.length === 0) return;
  await supabase.from("contacts").delete().in("id", ids);
  refresh();
}
