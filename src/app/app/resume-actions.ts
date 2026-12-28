"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { MAX_RESUME_BYTES } from "@/lib/job-search";
import { parseForm, resumeDetailsSchema, resumeSchema, resumeVersionSchema, type FormState } from "@/lib/validation";

// Resumes and their versions. The database checks every file again and keeps versions unchanged.

const GONE: FormState = { error: "That no longer exists. Refresh and try again." };

async function open() {
  const session = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  return session;
}
function failure(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message }; // written for the person, in the migration
  if (error.code === "23503") return { error: "A linked record no longer exists. Refresh and try again." };
  console.error("database error", { code: error.code, message: error.message }); // never the file or its text
  return { error: "Something went wrong saving that. Please try again." };
}
function saved(message: string): FormState {
  revalidatePath("/app", "layout");
  return { ok: true, message };
}
const uuid = (formData: FormData, key = "id") => {
  const id = z.uuid().safeParse(formData.get(key));
  if (!id.success) throw new Error("Invalid id");
  return id.data;
};

export async function createResume(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const parsed = parseForm(resumeSchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.from("resumes").insert(parsed.data).select("id").single();
  if (error) return error.code === "23505" ? { error: "You already have a master resume. Add a new version to it." } : failure(error);
  revalidatePath("/app", "layout");
  redirect(`/app/resumes/${data.id}`);
}

export async function updateResume(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const parsed = parseForm(resumeDetailsSchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.from("resumes").update(parsed.data).eq("id", uuid(formData)).select("id");
  if (error) return error.code === "23514" ? { error: "A resume for one job needs a reason." } : failure(error);
  return data.length ? saved("Saved.") : GONE;
}

export async function archiveResume(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const archived_at = formData.get("archive") === "yes" ? new Date().toISOString() : null;
  const { data, error } = await supabase.from("resumes").update({ archived_at }).eq("id", uuid(formData)).select("id");
  if (error) return failure(error);
  return data.length ? saved(archived_at ? "Archived." : "Back in use.") : GONE;
}

export async function addResumeVersion(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const parsed = parseForm(resumeVersionSchema, formData);
  if (parsed.error) return parsed.error;
  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;
  if (!hasFile && !parsed.data.content) return { error: "Choose a file, paste the text, or both." };
  if (hasFile && file.size > MAX_RESUME_BYTES) return { error: "This file is larger than 1 MB." };
  const { error } = await supabase.rpc("add_resume_version", {
    p_resume: uuid(formData),
    p_change_note: parsed.data.change_note,
    p_based_on: parsed.data.based_on,
    p_content: parsed.data.content,
    p_file_name: hasFile ? file.name.replace(/^.*[\\/]/, "").replace(/[\x00-\x1f\x7f]/g, "").slice(-200) || "resume" : null,
    p_file: hasFile ? Buffer.from(await file.arrayBuffer()).toString("base64") : null,
  });
  return error ? failure(error) : saved("Version added.");
}

export async function deleteResumeVersion(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await open();
  const { error } = await supabase.rpc("delete_resume_version", { p_version: uuid(formData) });
  return error ? failure(error) : saved("Version deleted.");
}
