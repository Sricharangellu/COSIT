"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  activitySchema,
  companySchema,
  contactSchema,
  emailKey,
  phoneKey,
  readContactsCsv,
  taskSchema,
} from "@/lib/crm";
import { getTimeZone } from "@/lib/request-timezone";
import { localToIso } from "@/lib/timezone";
import { parseForm, type FormState } from "@/lib/validation";
import { requireWorkspace } from "@/lib/workspace";

// The workspace id comes from the browser. requireWorkspace checks membership, and the database checks the role again
// for every row, so a forged id can never reach another workspace.

const uuid = (formData: FormData, key: string) => z.uuid().parse(formData.get(key));

const NO_ACCESS: FormState = { error: "Your role can see these records but not change them. Ask an admin for access." };
const GONE: FormState = { error: "This record no longer exists. It may have been deleted. Refresh the page." };

function failure(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "23505") return { error: "That already exists in this workspace." };
  if (error.code === "23503") return { error: "Something linked here no longer exists. Refresh the page and try again." };
  if (error.code === "42501") return NO_ACCESS;
  console.error("database error", error.code, error.message);
  return { error: "Something went wrong and nothing was saved. Please try again." };
}

async function open(formData: FormData) {
  const ctx = await requireWorkspace(uuid(formData, "$workspace"));
  const ws = ctx.workspace.id;
  return {
    ...ctx,
    ws,
    denied: !ctx.can("crm.write"),
    created: { workspace_id: ws, user_id: ctx.user.id },
    refresh: () => revalidatePath(`/w/${ws}`, "layout"),
  };
}
type Ctx = Awaited<ReturnType<typeof open>>;

/** Turns datetime-local fields, which are in the visitor's time zone, into exact times. */
async function withTimes(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value === "string" && value) formData.set(key, localToIso(value, await getTimeZone()));
  return formData;
}

/** Finds a company by name in this workspace, or adds it. */
async function companyId({ supabase, ws, created }: Ctx, name: string | null): Promise<{ id: string | null } | { error: FormState }> {
  if (!name) return { id: null };
  const find = () =>
    supabase.from("companies").select("id").eq("workspace_id", ws).ilike("name", name.replace(/[\\%_]/g, "\\$&")).order("created_at").limit(1);
  const found = await find();
  if (found.error) return { error: failure(found.error) };
  if (found.data[0]) return { id: found.data[0].id };
  const added = await supabase.from("companies").insert({ ...created, name, kind: "vendor" }).select("id").single();
  if (added.error?.code === "23505") {
    // Someone added it a moment ago.
    const again = await find();
    if (again.data?.[0]) return { id: again.data[0].id };
  }
  return added.error ? { error: failure(added.error) } : { id: added.data.id };
}

// ---- contacts -----------------------------------------------------------------------------------------------------
export async function createContact(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  const { company_name, ...contact } = parsed.data;

  if (formData.get("$anyway") !== "yes") {
    const { data, error } = await ctx.supabase.rpc("similar_contacts", {
      ws: ctx.ws,
      p_name: contact.full_name,
      p_email: contact.email,
      p_phone: contact.phone,
    });
    if (error) return failure(error);
    const similar = (data as { id: string; full_name: string; email: string | null; phone: string | null }[]).map((c) => ({
      id: c.id,
      label: [c.full_name, c.email, c.phone].filter(Boolean).join(", "),
    }));
    if (similar.length) return { error: "This person may already be saved.", similar };
  }

  const company = await companyId(ctx, company_name);
  if ("error" in company) return company.error;
  const { data, error } = await ctx.supabase
    .from("contacts")
    .insert({ ...contact, ...ctx.created, company_id: company.id })
    .select("id")
    .single();
  if (error) return error.code === "23505" ? { error: "A contact with this email already exists." } : failure(error);
  ctx.refresh();
  redirect(`/w/${ctx.ws}/contacts/${data.id}`);
}

export async function updateContact(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const id = uuid(formData, "$id");
  const parsed = parseForm(contactSchema, formData);
  if (parsed.error) return parsed.error;
  const { company_name, ...contact } = parsed.data;
  const current = await ctx.supabase
    .from("contacts")
    .select("company_id, company:companies(name)")
    .eq("id", id)
    .maybeSingle<{ company_id: string | null; company: { name: string } | null }>();
  if (current.error) return failure(current.error);
  if (!current.data) return GONE;
  const company = company_name && company_name === current.data.company?.name ? { id: current.data.company_id } : await companyId(ctx, company_name);
  if ("error" in company) return company.error;
  const { data, error } = await ctx.supabase.from("contacts").update({ ...contact, company_id: company.id }).eq("id", id).select("id");
  if (error) return error.code === "23505" ? { error: "A contact with this email already exists." } : failure(error);
  if (!data.length) return GONE;
  ctx.refresh();
  return { ok: true, message: "Contact saved." };
}

export async function mergeContacts(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const { error } = await ctx.supabase.rpc("merge_contacts", { p_keep: uuid(formData, "$keep"), p_remove: uuid(formData, "$remove") });
  if (error) return failure(error);
  ctx.refresh();
  return { ok: true };
}

export async function importContacts(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 900_000) return { error: "This file is too large. Use one under 900 KB." };
  let csv: string;
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { error: "This is not a CSV text file. In Excel, choose Save as, then CSV UTF-8." };
  }
  const read = readContactsCsv(csv);
  if ("error" in read) return read;

  const known = await ctx.supabase.rpc("known_contacts", {
    ws: ctx.ws,
    p_emails: read.rows.map((r) => emailKey(r.contact.email)).filter(Boolean),
    p_phones: read.rows.map((r) => phoneKey(r.contact.phone)).filter(Boolean),
  });
  if (known.error) return failure(known.error);
  const saved = new Set((known.data as { email: string | null; phone: string | null }[]).flatMap((k) => [k.email, k.phone]).filter(Boolean));
  const skipped = read.skipped;
  const rows = read.rows.filter((r) => {
    const twin = [emailKey(r.contact.email), phoneKey(r.contact.phone)].some((k) => k && saved.has(k));
    if (twin) skipped.push({ line: r.line, name: r.name, reason: "Already saved (same email or phone)" });
    return !twin;
  });

  const companies = new Map<string, string | null>();
  for (const { contact } of rows) {
    const key = contact.company_name?.toLowerCase();
    if (!key || companies.has(key)) continue;
    const company = await companyId(ctx, contact.company_name);
    if ("error" in company) return { error: "The companies in this file could not be saved, so no contacts were imported. Try again." };
    companies.set(key, company.id);
  }
  if (rows.length) {
    const { error } = await ctx.supabase.from("contacts").insert(
      rows.map(({ contact: { company_name, ...contact } }) => ({
        ...contact,
        ...ctx.created,
        company_id: companies.get(company_name?.toLowerCase() ?? "") ?? null,
      })),
    );
    if (error) {
      failure(error);
      return { error: "No contacts were imported. Companies from the file may have been added. Try again." };
    }
  }
  ctx.refresh();
  const notes = skipped.sort((a, b) => a.line - b.line).map((s) => `Row ${s.line}${s.name ? ` (${s.name})` : ""}: ${s.reason}`);
  if (read.ignored.length) notes.unshift(`Columns not imported: ${read.ignored.join(", ")}`);
  return {
    ok: true,
    message: `${rows.length} ${rows.length === 1 ? "contact" : "contacts"} imported${skipped.length ? `, ${skipped.length} skipped` : ""}.`,
    skipped: notes,
  };
}

// ---- companies ----------------------------------------------------------------------------------------------------
const SAME_COMPANY: FormState = { error: "A company with this name and type already exists." };

export async function createCompany(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await ctx.supabase.from("companies").insert({ ...parsed.data, ...ctx.created }).select("id").single();
  if (error) return error.code === "23505" ? SAME_COMPANY : failure(error);
  ctx.refresh();
  redirect(`/w/${ctx.ws}/companies/${data.id}`);
}

export async function updateCompany(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(companySchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await ctx.supabase.from("companies").update(parsed.data).eq("id", uuid(formData, "$id")).select("id");
  if (error) return error.code === "23505" ? SAME_COMPANY : failure(error);
  if (!data.length) return GONE;
  ctx.refresh();
  return { ok: true, message: "Company saved." };
}

// ---- tasks and activities -----------------------------------------------------------------------------------------
export async function createTask(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(taskSchema, await withTimes(formData, "due_at"));
  if (parsed.error) return parsed.error;
  const { error } = await ctx.supabase.from("tasks").insert({ ...parsed.data, ...ctx.created });
  if (error) return failure(error);
  ctx.refresh();
  return { ok: true, message: "Task added." };
}

export async function toggleTask(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const { data, error } = await ctx.supabase
    .from("tasks")
    .update({ completed_at: formData.get("done") === "true" ? new Date().toISOString() : null })
    .eq("id", uuid(formData, "$id"))
    .select("id");
  if (error) return failure(error);
  if (!data.length) return GONE;
  ctx.refresh();
  return { ok: true };
}

export async function createActivity(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const parsed = parseForm(activitySchema, await withTimes(formData, "occurred_at"));
  if (parsed.error) return parsed.error;
  const { occurred_at, ...activity } = parsed.data;
  const { error } = await ctx.supabase.from("activities").insert({ ...activity, ...ctx.created, ...(occurred_at ? { occurred_at } : {}) });
  if (error) return failure(error);
  ctx.refresh();
  return { ok: true, message: "Logged." };
}

export async function deleteRecord(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await open(formData);
  if (ctx.denied) return NO_ACCESS;
  const table = z.enum(["contacts", "companies", "tasks", "activities"]).parse(formData.get("$table"));
  const { data, error } = await ctx.supabase.from(table).delete().eq("id", uuid(formData, "$id")).select("id");
  if (error) return failure(error);
  if (!data.length) return GONE;
  ctx.refresh();
  // The page of a deleted contact or company is gone, so go back to its list.
  if (table === "contacts" || table === "companies") redirect(`/w/${ctx.ws}/${table}`);
  return { ok: true };
}
