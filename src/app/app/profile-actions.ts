"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { parseForm, preferencesSchema, profileSchema, type FormState } from "@/lib/validation";
import { dbFailure, edited, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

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
