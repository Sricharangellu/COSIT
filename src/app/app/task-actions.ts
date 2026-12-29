"use server";

import { requireUser } from "@/lib/auth";
import { activitySchema, parseForm, taskSchema, type FormState } from "@/lib/validation";
import { dbFailure, finish, getId, refresh, zoned } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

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
