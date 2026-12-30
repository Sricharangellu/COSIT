"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import type { ListPage } from "@/lib/filters";
import { VIEW_LISTS } from "@/lib/list-defs";
import { logError } from "@/lib/log";
import { parseForm, reqText, type FormState } from "@/lib/validation";
import { checkViewQuery, MAX_VIEW_NAME, MAX_VIEWS } from "@/lib/views";
import { dbFailure, finish, getId, refresh } from "./_lib/action-helpers";

// Saved views. Row-level security keeps them to their owner; who it is and which one opens first are never taken from the form.

/** `view`: the id of the new one, to open it. */
export type ViewState = FormState & { view?: string };

const pageSchema = z.enum(["submissions", "jobs", "companies", "contacts"]);
const nameSchema = reqText(MAX_VIEW_NAME, "Name");
const TAKEN = "You already have a view with this name. Choose another name, or update that view.";
const taken: FormState = { error: TAKEN, fieldErrors: { name: TAKEN } };

/** Only what the list knows, in its own way of writing. Refuses when something would be left out. */
function readQuery(page: ListPage, formData: FormData): { query: string; error?: undefined } | { query?: undefined; error: FormState } {
  const typed = formData.get("query");
  const { query, ignored } = checkViewQuery(VIEW_LISTS[page], typeof typed === "string" ? typed : "");
  if (ignored.length || typeof typed !== "string" || query.length > 4000) return { error: { error: `Nothing was saved. These filters cannot be saved: ${ignored.join(", ") || "too many"}. Remove them first.` } };
  return { query };
}

const makeDefault = (supabase: SupabaseClient, page: ListPage, view: string | null) => supabase.rpc("set_default_view", { p_page: page, p_view: view });

export async function saveView(_: FormState, formData: FormData): Promise<ViewState> {
  const { supabase } = await requireUser();
  const parsed = parseForm(z.object({ page: pageSchema, name: nameSchema, first: z.string().optional() }), formData);
  if (parsed.error) return parsed.error;
  const { page, name, first } = parsed.data;
  const { query, error: refused } = readQuery(page, formData);
  if (refused) return refused;
  const { count, error: unread } = await supabase.from("saved_views").select("id", { count: "exact", head: true }).eq("page", page);
  if (unread) return dbFailure(unread);
  if ((count ?? 0) >= MAX_VIEWS) return { error: `Nothing was saved. You have ${MAX_VIEWS} views, which is the most. Delete one first.` };
  const { data, error } = await supabase.from("saved_views").insert({ page, name, query }).select("id").single<{ id: string }>();
  if (error) return error.code === "23505" ? taken : dbFailure(error);
  const { error: notFirst } = first ? await makeDefault(supabase, page, data.id) : { error: null };
  refresh();
  if (notFirst) return { ok: true, view: data.id, message: `View saved, but it does not open first yet. Set that under "Manage views". Reference: ${logError("personal records", notFirst)}` };
  return { ok: true, view: data.id, message: "View saved." };
}

export async function renameView(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const parsed = parseForm(z.object({ name: nameSchema }), formData);
  if (parsed.error) return parsed.error;
  const result = await supabase.from("saved_views").update({ name: parsed.data.name }).eq("id", id).select("id");
  return result.error?.code === "23505" ? taken : finish(result, "Nothing was saved.");
}

/** Gives an existing view the filters, sorting and columns of now. */
export async function replaceView(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const id = getId(formData);
  const page = pageSchema.safeParse(formData.get("page"));
  if (!page.success) return { error: "Nothing was saved. Refresh the page and try again." };
  const { query, error } = readQuery(page.data, formData);
  if (error) return error;
  return finish(await supabase.from("saved_views").update({ query }).eq("id", id).eq("page", page.data).select("id"), "Nothing was saved.");
}

export async function deleteView(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  return finish(await supabase.from("saved_views").delete().eq("id", getId(formData)).select("id"), "Nothing was deleted.");
}

/** Without `id`: the page opens with everything again. */
export async function setDefaultView(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const page = pageSchema.safeParse(formData.get("page"));
  if (!page.success) return { error: "Nothing was saved. Refresh the page and try again." };
  const { error } = await makeDefault(supabase, page.data, formData.get("id") ? getId(formData) : null);
  return finish({ data: [page.data], error }, "Nothing was saved.");
}
