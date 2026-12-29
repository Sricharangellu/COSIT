"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { chunk } from "@/lib/gmail-parse";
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
