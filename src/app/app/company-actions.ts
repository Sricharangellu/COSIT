"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import type { SubmissionStatus } from "@/lib/domain";
import { chunk } from "@/lib/gmail-parse";
import { ACTIVE_STATUSES, isActive } from "@/lib/submission-rules";
import { companySchema, parseForm, type FormState } from "@/lib/validation";
import { dbFailure, edited, finish, getId, keepSharedActivities, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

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

/** Without their vendor, unsent submissions become direct applications, and a job can have only one that is active. */
async function clashWithoutVendor(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], id: string): Promise<FormState | null> {
  const unsent = await supabase.from("submissions").select("job_id, status").eq("vendor_id", id);
  if (unsent.error) return finish(unsent, "Nothing was deleted.");
  const jobs = (unsent.data as { job_id: string; status: SubmissionStatus }[]).filter(isActive).map((s) => s.job_id);
  if (new Set(jobs).size < jobs.length)
    return { error: "Nothing was deleted. A job has two unsent submissions through this company, and without it both would be direct applications. Remove one or choose another vendor for it, then delete the company." };
  // In groups, because the ids are part of the address of the request.
  for (const group of chunk(jobs, 100)) {
    const direct = await supabase.from("submissions").select("id").is("vendor_id", null).in("status", ACTIVE_STATUSES).in("job_id", group).limit(1);
    if (direct.error) return finish(direct, "Nothing was deleted.");
    if (direct.data.length)
      return { error: "Nothing was deleted. A job has a direct application and also an unsent submission through this company. Remove that submission or choose another vendor for it, then delete the company." };
  }
  return null;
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
  // Checked before anything changes, and again by the database.
  const clash = await clashWithoutVendor(supabase, id);
  if (clash) return clash;
  const detached = await keepSharedActivities(supabase, "company_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const deleted = await supabase.from("companies").delete().eq("id", id).select("id");
  if (deleted.error?.code === "23505")
    return (await clashWithoutVendor(supabase, id)) ?? { error: "Nothing was deleted. The submissions of this company changed at the same moment. Try again." };
  const result = finish(deleted, "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/companies");
}
