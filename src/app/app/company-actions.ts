"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { COMPANY_KIND_LABEL, type CompanyKind, type SubmissionStatus } from "@/lib/domain";
import { chunk } from "@/lib/gmail-parse";
import { logError } from "@/lib/log";
import { ACTIVE_STATUSES, isActive } from "@/lib/submission-rules";
import { COMPANY_FORM } from "@/lib/seen";
import type { Company, CompanyListRow } from "@/lib/types";
import { companySchema, parseForm, type FormState } from "@/lib/validation";
import { count } from "@/lib/vendors";
import { dbFailure, edited, finish, getId, keepSharedActivities, openEdit, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type Described = { name: string; kind: CompanyKind; website: string | null };
type Similar = NonNullable<FormState["similar"]>;
const TWICE = "You already have a company with that name and type.";

/** The companies that look like this one, and the one that is exactly the same, which the database refuses. */
async function lookAlikes(supabase: Supabase, company: Described, except?: string): Promise<{ refused: FormState } | { refused?: undefined; similar: Similar; exact: Similar }> {
  const fail = (error: { message: string }) => ({
    refused: { error: `We couldn't check for a similar company. Nothing was saved. Try again. Reference: ${logError("personal records", error)}` },
  });
  const found = await supabase.rpc("similar_companies", { p_name: company.name, p_website: company.website, p_except: except ?? null });
  if (found.error) return fail(found.error);
  const rows = found.data as { id: string; name: string; kind: CompanyKind; archived: boolean; reason: string }[];
  if (!rows.length) return { similar: [], exact: [] };
  const more = await supabase.from("company_list").select("id, location, submission_count").in("id", rows.map((r) => r.id));
  if (more.error) return fail(more.error);
  const about = new Map((more.data as Pick<CompanyListRow, "id" | "location" | "submission_count">[]).map((r) => [r.id, r]));
  const same = (r: (typeof rows)[number]) => r.kind === company.kind && r.name.toLowerCase() === company.name.toLowerCase();
  const record = (r: (typeof rows)[number]): Similar[number] => ({
    href: `/app/companies/${r.id}`,
    label: r.name,
    reasons: [r.reason.toLowerCase()],
    lines: [r.kind === company.kind ? null : COMPANY_KIND_LABEL[r.kind], about.get(r.id)?.location, count(about.get(r.id)?.submission_count ?? 0, "submission")].filter((l) => l != null),
    strong: same(r),
    ...(r.archived ? { archivedId: r.id } : {}),
  });
  return { similar: rows.map(record), exact: rows.filter(same).map(record) };
}

const refusedTwice = (exact: Similar): FormState => ({ error: TWICE, fieldErrors: { name: TWICE }, similar: exact });
const ask = (similar: Similar): FormState => {
  const error = "You may already have this company. Nothing was saved yet.";
  return { error, fieldErrors: { similar: error }, similar };
};

/** After the database refused a company with the same name and type, which can be older than the question or a moment old. */
async function explainTwice(supabase: Supabase, company: Described, except?: string): Promise<FormState> {
  const now = await lookAlikes(supabase, { ...company, website: null }, except);
  return now.refused ?? refusedTwice(now.exact);
}

export async function createCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (formData.get("$bringBack")) {
    const id = getId(formData, "$bringBack");
    const back = await setArchived(supabase, id, false);
    if (back.error) return back;
    redirect(`/app/companies/${id}`);
  }
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const found = await lookAlikes(supabase, parsed.data);
  if (found.refused) return found.refused;
  if (found.exact.length) return refusedTwice(found.exact);
  if (found.similar.length && !formData.get("$allowDuplicate")) return ask(found.similar);
  const { data, error } = await supabase
    .from("companies")
    .insert({ ...parsed.data, user_id: user.id })
    .select("id")
    .single();
  if (error) return error.code === "23505" ? explainTwice(supabase, parsed.data) : dbFailure(error);
  refresh();
  if (formData.get("$redirect") === "detail") redirect(`/app/companies/${data.id}?created=1`);
  return { ok: true };
}

export async function updateCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const { name, website } = parsed.data;
  const edit = await openEdit(supabase, "companies", id, formData, parsed.data, COMPANY_FORM);
  if (edit.refused) return edit.refused;
  if (!formData.get("$allowDuplicate")) {
    const before = await supabase.from("companies").select("name, website").eq("id", id).maybeSingle<Pick<Company, "name" | "website">>();
    if (before.error || !before.data) return finish({ data: null, error: before.error }, "Nothing was saved.");
    // Only what changed is compared: a similar name that was accepted before is not asked about again.
    const renamed = before.data.name !== name;
    const moved = website !== null && before.data.website !== website;
    if (renamed || moved) {
      const found = await lookAlikes(supabase, { ...parsed.data, name: renamed ? name : "", website: moved ? website : null }, id);
      if (found.refused) return found.refused;
      if (found.exact.length) return refusedTwice(found.exact);
      if (found.similar.length) return ask(found.similar);
    }
  }
  const saved = await edit.save();
  if (saved.refused) return saved.refused;
  return saved.error?.code === "23505" ? explainTwice(supabase, parsed.data, id) : edited(saved);
}

async function setArchived(supabase: Supabase, id: string, archived: boolean): Promise<FormState> {
  return finish(await supabase.from("companies").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("id"), "Nothing was changed.");
}

/** Takes a company out of the lists and choices, or brings it back. Its submissions, people and history stay. */
export async function archiveCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return setArchived(supabase, getId(formData), formData.get("$archive") === "1");
}

/** Without their vendor, unsent submissions become direct applications, and a job can have only one that is active. */
async function clashWithoutVendor(supabase: Supabase, id: string): Promise<FormState | null> {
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

/** The vendor and the client of a submission that was sent stay. Without them it would no longer say who sent the person, or where to. */
async function usedBySent(supabase: Supabase, id: string): Promise<FormState | null> {
  const [vendor, client] = await Promise.all([
    supabase.from("submissions").select("id").eq("vendor_id", id).not("submitted_at", "is", null).limit(1),
    supabase.from("submission_list").select("id").eq("end_client_id", id).not("submitted_at", "is", null).limit(1),
  ]);
  for (const sent of [vendor, client]) if (sent.error) return finish(sent, "Nothing was deleted.");
  const [asVendor, asClient] = [vendor.data!.length > 0, client.data!.length > 0];
  if (!asVendor && !asClient) return null;
  return {
    error: `Nothing was deleted. This company is the ${asVendor ? "vendor" : "client"} of a submission that was sent, so it stays on record. Archive it instead. If it is the wrong company, first choose another ${asVendor ? "vendor for that submission" : "end client for that job"}.`,
  };
}

export async function deleteCompany(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  // Checked before the history is detached. The database refuses it too, for a submission that is sent at the same moment.
  const kept = await usedBySent(supabase, id);
  if (kept) return kept;
  const clash = await clashWithoutVendor(supabase, id);
  if (clash) return clash;
  const detached = await keepSharedActivities(supabase, "company_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const deleted = await supabase.from("companies").delete().eq("id", id).select("id");
  if (deleted.error?.code === "23505")
    return (await clashWithoutVendor(supabase, id)) ?? { error: "Nothing was deleted. The submissions of this company changed at the same moment. Try again." };
  if (deleted.error?.code === "40P01") return { error: "Nothing was deleted. Something linked to this company changed at the same moment. Try again." };
  const result = finish(deleted, "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/companies");
}
