"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError } from "@/lib/log";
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
  return { error: `Something went wrong saving that. Please try again. Reference: ${logError("personal records", error)}` };
}

/** Ends an action that changes or deletes one record. The person must learn when it did not happen. */
function finish({ data, error }: { data: unknown[] | null; error: DbError }, failed: string): FormState {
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

/** A prospect has not been submitted; anything further gets stamped once. */
function submittedAt(status: string, existing: string | null | undefined) {
  if (status === "prospect") return { submitted_at: null };
  return existing ? {} : { submitted_at: new Date().toISOString() };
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
  const { error } = await supabase.from("companies").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error, "You already have a company with that name and type.");
  refresh();
  return { ok: true };
}

export async function deleteCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const result = finish(await supabase.from("companies").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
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
  const { error } = await supabase.from("contacts").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function deleteContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const result = finish(await supabase.from("contacts").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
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
  const parsed = parseForm(jobSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("jobs").update(parsed.data).eq("id", id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function deleteJob(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const result = finish(await supabase.from("jobs").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
  if (result.error) return result;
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
  // Without the date it already has, a submission would get today's.
  const { data: current, error: unread } = await supabase.from("submissions").select("submitted_at").eq("id", id).maybeSingle();
  if (unread) return dbFailure(unread);
  const { error } = await supabase
    .from("submissions")
    .update({ ...parsed.data, ...submittedAt(parsed.data.status, current?.submitted_at) })
    .eq("id", id);
  if (error) return dbFailure(error, "This vendor already has a submission for this job.");
  refresh();
  return { ok: true };
}

export async function setSubmissionStatus(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const parsed = submissionStatusSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
  });
  if (!parsed.success) return { error: "Choose a status from the list." };
  const { id, status } = parsed.data;
  // Without the date it already has, a submission would get today's.
  const { data: current, error } = await supabase.from("submissions").select("submitted_at").eq("id", id).maybeSingle();
  if (error) return finish({ data: null, error }, "Nothing was saved.");
  const change = { status, ...submittedAt(status, current?.submitted_at) };
  return finish(await supabase.from("submissions").update(change).eq("id", id).select("id"), "Nothing was saved.");
}

export async function deleteSubmission(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return finish(await supabase.from("submissions").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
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
  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}
