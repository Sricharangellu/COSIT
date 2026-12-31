"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { contactSchema, parseForm, type FormState } from "@/lib/validation";
import { dbFailure, edited, finish, getId, keepSharedActivities, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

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
