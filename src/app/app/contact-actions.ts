"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { logError } from "@/lib/log";
import { CONTACT_FORM } from "@/lib/seen";
import type { Contact, ContactListRow } from "@/lib/types";
import { contactSchema, parseForm, type FormState } from "@/lib/validation";
import { contactFilter, contactReasons, count } from "@/lib/vendors";
import { dbFailure, edited, finish, getId, keepSharedActivities, openEdit, refresh } from "./_lib/action-helpers";

// Every action re-verifies the user. Row-level security in Postgres is the second
// line of defence: even a forged id can only ever touch the caller's own rows.

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];
type Person = Pick<Contact, "id" | "full_name" | "email" | "phone">;

/** Asks about contacts with the same email, phone or name. Null: there are none. */
async function askAboutSimilar(supabase: Supabase, next: Partial<Omit<Person, "id">>, except?: string): Promise<FormState | null> {
  const filter = contactFilter(next);
  if (!filter) return null;
  const { data, error } = await supabase.from("contact_list").select("id, full_name, email, phone, company_name, archived_at, submission_count").or(filter).order("full_name").order("id").limit(50);
  if (error) return { error: `We couldn't check for a similar contact. Nothing was saved. Try again. Reference: ${logError("personal records", error)}` };
  const similar = (data as (Person & Pick<ContactListRow, "company_name" | "archived_at" | "submission_count">)[])
    .filter((c) => c.id !== except)
    .map((c) => ({ c, reasons: contactReasons(next, c) }))
    .filter((s) => s.reasons.length)
    .toSorted((a, b) => b.reasons.length - a.reasons.length)
    .slice(0, 5)
    .map(({ c, reasons }) => ({
      href: `/app/contacts/${c.id}`,
      label: c.full_name,
      reasons,
      lines: [c.company_name, count(c.submission_count, "submission")].filter((l) => l !== null),
      strong: reasons[0] !== "same name",
      ...(c.archived_at ? { archivedId: c.id } : {}),
    }));
  if (!similar.length) return null;
  const message = "You may already have this contact. Nothing was saved yet.";
  return { error: message, fieldErrors: { similar: message }, similar };
}

export async function createContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (formData.get("$bringBack")) {
    const id = getId(formData, "$bringBack");
    const back = await setArchived(supabase, id, false);
    if (back.error) return back;
    redirect(`/app/contacts/${id}`);
  }
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  if (!formData.get("$allowDuplicate")) {
    const question = await askAboutSimilar(supabase, parsed.data);
    if (question) return question;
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
  const next = parsed.data;
  const edit = await openEdit(supabase, "contacts", id, formData, next, CONTACT_FORM);
  if (edit.refused) return edit.refused;
  const { data: before, error } = await supabase
    .from("contact_list")
    .select("id, full_name, email, phone, company_id, company_name")
    .eq("id", id)
    .maybeSingle<Person & Pick<ContactListRow, "company_id" | "company_name">>();
  if (error || !before) return finish({ data: null, error }, "Nothing was saved.");
  if (!formData.get("$allowDuplicate")) {
    // Only what changed is compared, so that nobody is asked twice about the same person.
    const changed = {
      full_name: next.full_name !== before.full_name ? next.full_name : undefined,
      email: next.email !== before.email ? next.email : null,
      phone: next.phone !== before.phone ? next.phone : null,
    };
    const question = await askAboutSimilar(supabase, changed, id);
    if (question) return question;
  }
  const saved = await edit.save();
  const result = saved.refused ?? edited(saved);
  if (result.error || !before.company_id || before.company_id === next.company_id) return result;
  // The contact is saved. When the submissions cannot be counted, only the sentence about them is missing.
  const open = await supabase.from("submissions").select("id").eq("recruiter_id", id).eq("vendor_id", before.company_id).not("status", "in", "(accepted,rejected,withdrawn)").limit(1000);
  if (open.error) logError("personal records", open.error);
  const n = open.data?.length ?? 0;
  return n ? { ...result, message: `Saved. ${count(n, "open submission")} ${n === 1 ? "stays" : "stay"} with ${before.company_name}, and ${next.full_name} is still the recruiter.` } : result;
}

async function setArchived(supabase: Supabase, id: string, archived: boolean): Promise<FormState> {
  return finish(await supabase.from("contacts").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("id"), "Nothing was changed.");
}

/** Takes a person out of the lists and choices, or brings them back. Submissions and history stay. */
export async function archiveContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return setArchived(supabase, getId(formData), formData.get("$archive") === "1");
}

export async function deleteContact(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  // keep_sent_recruiter() in the migrations refuses it too, but only after the shared activities were taken off.
  const sent = await supabase.from("submissions").select("id").eq("recruiter_id", id).not("submitted_at", "is", null).limit(1);
  if (sent.error) return finish(sent, "Nothing was deleted.");
  if (sent.data.length) return { error: "Nothing was deleted. This contact is the recruiter of a submission that was sent, so the record stays. Archive this contact instead." };
  const detached = await keepSharedActivities(supabase, "contact_id", [id]);
  if (detached.error) return finish(detached, "Nothing was deleted.");
  const result = finish(await supabase.from("contacts").delete().eq("id", id).select("id"), "Nothing was deleted.");
  if (result.error) return result;
  redirect("/app/contacts");
}
