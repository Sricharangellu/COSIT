"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { logError } from "@/lib/log";
import { MAX_IMPORT_BYTES, readJobsCsv } from "@/lib/job-import";
import { skillKey, understand } from "@/lib/job-score";
import { factSchema, lookingForSchema, parseForm, requirementsSchema, skillsSchema, type FormState } from "@/lib/validation";
import { ReadError } from "@/lib/query";
import { all } from "./_components/search-data";
import { companyIds } from "./_lib/company-ids";

// Importing jobs, and what the person looks for and can show. Every action checks the user and the setting first.

const GONE: FormState = { error: "That no longer exists. Refresh and try again." };

async function open() {
  const session = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  return session;
}

function failure(error: { code?: string; message: string }): FormState {
  if (error.code === "23503") return { error: "A linked record no longer exists. Refresh and try again." };
  return { error: `Something went wrong saving that. Please try again. Reference: ${logError("job search", error)}` };
}

/** For reads inside an action: the error page would throw away what was typed. */
function unread(e: unknown): FormState {
  if (e instanceof ReadError) return failure(e);
  throw e;
}

function saved(message?: string): FormState {
  revalidatePath("/app", "layout");
  return { ok: true, message };
}

const uuid = (formData: FormData, key = "id") => {
  const id = z.uuid().safeParse(formData.get(key));
  if (!id.success) throw new Error("Invalid id");
  return id.data;
};

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------
/** Saves the corrected requirements, or reads them from the description again. */
export async function saveRequirements(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const id = uuid(formData);
  let values: { skills: string[]; preferred_skills: string[]; min_years: number | null };
  if (formData.has("$read")) {
    const job = await supabase.from("jobs").select("description").eq("id", id).maybeSingle<{ description: string | null }>();
    if (job.error) return failure(job.error);
    if (!job.data?.description) return { error: "This job has no description to read." };
    const found = understand(job.data.description);
    values = { skills: found.required, preferred_skills: found.preferred, min_years: found.years };
  } else {
    const parsed = parseForm(requirementsSchema, formData);
    if (parsed.error) return parsed.error;
    values = parsed.data;
  }
  const { data, error } = await supabase.from("jobs").update(values).eq("id", id).select("id");
  if (error) return failure(error);
  return data.length ? saved("Saved.") : GONE;
}

export async function importJobs(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await open();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > MAX_IMPORT_BYTES) return { error: "This file is too large. Use one under 2.5 MB." };
  let csv: string;
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { error: "This is not a CSV text file. In Excel, choose Save as, then CSV UTF-8." };
  }
  const read = readJobsCsv(csv);
  if ("error" in read) return read;

  const { data, error } = await supabase.rpc("known_jobs", {
    p: read.rows.map((r) => ({ n: r.line, links: r.links, title: r.job.title, company: r.job.company_name })),
  });
  if (error) return failure(error);
  const known = new Map((data as { n: number; job_id: string | null; same_as: number | null; same_link: boolean }[]).map((k) => [k.n, k]));
  const skipped = read.skipped;
  const alike: string[] = [];
  const rows = read.rows.filter((r) => {
    const k = known.get(r.line);
    if (!k) return true;
    const where = k.job_id ? "a job you already have" : `row ${k.same_as}`;
    // Two links can be two openings with one title, so those are added and pointed out.
    if (!k.same_link && r.links.length) {
      alike.push(`Row ${r.line}, ${r.name}: added, but it has the same title and company as ${where}`);
      return true;
    }
    skipped.push({ line: r.line, name: r.name, reason: k.same_link ? `Same link as ${where}` : `Same title and company as ${where}` });
    return false;
  });

  if (rows.length) {
    const companies = await companyIds(supabase, user.id, rows.map((r) => ({ name: r.job.company_name, type: r.job.employment_type })));
    if (companies.error) return { error: `${companies.error.error} No jobs were imported.` };
    const { error: failed } = await supabase.from("jobs").insert(rows.map(({ job: { company_name, ...job } }) => ({ ...job, user_id: user.id, end_client_id: companies.idOf(company_name) })));
    if (failed) return { error: `${failure(failed).error} No jobs were imported.` };
  }
  const notes = [
    ...skipped.sort((a, b) => a.line - b.line).map((s) => `Row ${s.line}, ${s.name}: skipped. ${s.reason}`),
    ...alike,
    ...(read.ignored.length ? [`Columns not used: ${read.ignored.join(", ")}`] : []),
  ];
  return { ...saved(`${rows.length} ${rows.length === 1 ? "job" : "jobs"} imported, ${skipped.length} skipped.`), skipped: notes };
}

// ---------------------------------------------------------------------------
// About the person
// ---------------------------------------------------------------------------
export async function saveLookingFor(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  for (const key of ["levels", "work_modes"]) formData.set(key, formData.getAll(key).join(","));
  const parsed = parseForm(lookingForSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.from("search_preferences").upsert(parsed.data, { onConflict: "workspace_id" });
  return error ? failure(error) : saved("Saved.");
}

const confirmedAt = (formData: FormData) => (formData.get("$confirm") === "yes" ? new Date().toISOString() : null);

export async function addSkills(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const parsed = parseForm(skillsSchema, formData);
  if (parsed.error) return parsed.error;
  let have: { title: string }[];
  try {
    have = await all((from, to) => supabase.from("profile_facts").select("title").eq("kind", "skill").order("id").range(from, to));
  } catch (e) {
    return unread(e);
  }
  const keys = new Set(have.map((f) => skillKey(f.title)));
  const added = parsed.data.skills.filter((s) => !keys.has(skillKey(s)) && keys.add(skillKey(s)));
  if (added.length) {
    const confirmed_at = confirmedAt(formData);
    const { error } = await supabase.from("profile_facts").insert(added.map((title) => ({ kind: "skill", title, confirmed_at })));
    if (error) return failure(error);
  }
  const twice = parsed.data.skills.length - added.length;
  return saved(`${added.length} added${twice ? `, ${twice} already there` : ""}.`);
}

/** Adds a fact, or changes it when the form has an id. Changed words need a new confirmation; the database checks that too. */
export async function saveFact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const parsed = parseForm(factSchema, formData);
  if (parsed.error) return parsed.error;
  const fact = { ...parsed.data, confirmed_at: confirmedAt(formData) };
  if (!formData.has("id")) {
    const { error } = await supabase.from("profile_facts").insert(fact);
    return error ? failure(error) : saved("Added.");
  }
  const { data, error } = await supabase.from("profile_facts").update(fact).eq("id", uuid(formData)).select("id");
  if (error) return failure(error);
  return data.length ? saved("Saved.") : GONE;
}

export async function confirmFact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const { data, error } = await supabase.from("profile_facts").update({ confirmed_at: new Date().toISOString() }).eq("id", uuid(formData)).select("id");
  if (error) return failure(error);
  return data.length ? saved() : GONE;
}

export async function deleteFact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const { data, error } = await supabase.from("profile_facts").delete().eq("id", uuid(formData)).select("id");
  if (error) return { error: `Nothing was removed. Please try again. Reference: ${logError("job search", error)}` };
  return data.length ? saved() : GONE;
}
