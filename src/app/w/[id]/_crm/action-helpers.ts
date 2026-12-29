import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logError } from "@/lib/log";
import type { CompanyKind } from "@/lib/domain";
import { getTimeZone } from "@/lib/request-timezone";
import { localToIso } from "@/lib/timezone";
import { parseForm, type FormState } from "@/lib/validation";
import { requireWorkspace } from "@/lib/workspace";

// The workspace id comes from the browser. requireWorkspace checks membership, and the database checks the role again
// for every row, so a forged id can never reach another workspace.

export const uuid = (formData: FormData, key: string) => z.uuid().parse(formData.get(key));

export const NO_ACCESS: FormState = { error: "Your role can see these records but not change them. Ask an admin for access." };
export const GONE: FormState = { error: "This record no longer exists. It may have been deleted. Refresh the page." };

export function failure(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "23505") return { error: "That already exists in this workspace." };
  if (error.code === "23503") return { error: "Something linked here no longer exists. Refresh the page and try again." };
  if (error.code === "42501") return NO_ACCESS;
  return { error: `Something went wrong and nothing was saved. Please try again. Reference: ${logError("workspace records", error)}` };
}

export async function open(formData: FormData, permission = "crm.write") {
  const ctx = await requireWorkspace(uuid(formData, "$workspace"));
  const ws = ctx.workspace.id;
  return {
    ...ctx,
    ws,
    denied: !ctx.can(permission),
    created: { workspace_id: ws, user_id: ctx.user.id },
    refresh: () => revalidatePath(`/w/${ws}`, "layout"),
  };
}
export type Ctx = Awaited<ReturnType<typeof open>>;

/** Turns datetime-local fields, which are in the visitor's time zone, into exact times. */
export async function withTimes(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value === "string" && value) formData.set(key, localToIso(value, await getTimeZone()));
  return formData;
}

/** Finds a company by name in this workspace, or adds it. */
export async function companyId({ supabase, ws, created }: Ctx, name: string | null, kind: CompanyKind = "vendor"): Promise<{ id: string | null } | { error: FormState }> {
  if (!name) return { id: null };
  const find = () =>
    supabase.from("companies").select("id").eq("workspace_id", ws).ilike("name", name.replace(/[\\%_]/g, "\\$&")).order("created_at").limit(1);
  const found = await find();
  if (found.error) return { error: failure(found.error) };
  if (found.data[0]) return { id: found.data[0].id };
  const added = await supabase.from("companies").insert({ ...created, name, kind }).select("id").single();
  if (added.error?.code === "23505") {
    // Someone added it a moment ago.
    const again = await find();
    if (again.data?.[0]) return { id: again.data[0].id };
  }
  return added.error ? { error: failure(added.error) } : { id: added.data.id };
}

type Result = { error: { code?: string; message: string } | null; data?: unknown };

/** For the actions of one area: checks access and input, saves, and reports. `write` may return a form state itself, for example to ask something. */
export function changer(permission: string) {
  return async function change<S extends z.ZodType>(
    schema: S,
    formData: FormData,
    write: (ctx: Ctx, data: z.output<S>) => PromiseLike<Result | FormState>,
    message: string,
  ): Promise<FormState> {
    const ctx = await open(formData, permission);
    if (ctx.denied) return NO_ACCESS;
    const parsed = parseForm(schema, formData);
    if (parsed.error) return parsed.error;
    const result = await write(ctx, parsed.data);
    if (typeof result.error === "string") return result as FormState;
    if (result.error) return failure(result.error as NonNullable<Result["error"]>);
    // An update that changed no row: the record is gone.
    if ("data" in result && Array.isArray(result.data) && !result.data.length) return GONE;
    ctx.refresh();
    return { ok: true, message };
  }
}
