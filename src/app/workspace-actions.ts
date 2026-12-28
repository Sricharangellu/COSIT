"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logError } from "@/lib/log";
import { requireUser } from "@/lib/auth";
import { companiesEnabled, env } from "@/lib/env";
import { safeNext } from "@/lib/next-path";
import { inviteSchema, parseForm, renameSchema, workspaceSchema, type FormState } from "@/lib/validation";
import { LAST_WORKSPACE_COOKIE } from "@/lib/workspace";

// Workspace and user ids below come from the browser and are not trusted. The database functions these actions
// call check the caller's membership and role themselves (supabase/migrations/20261223000000_workspaces.sql).

/** P0001 messages are written for the user in the database functions. Anything else is unexpected. */
function failure(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message };
  return { error: `Something went wrong and nothing was saved. Please try again. Reference: ${logError("workspace", error)}` };
}

const notOffered: FormState = { error: "Team workspaces are not available yet." };

const uuid = (formData: FormData, key: string) => z.uuid().parse(formData.get(key));

async function rememberWorkspace(id: string) {
  (await cookies()).set(LAST_WORKSPACE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
}

export async function createWorkspace(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!companiesEnabled()) return notOffered;
  const parsed = parseForm(workspaceSchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.rpc("create_workspace", { p_type: parsed.data.type, p_name: parsed.data.name });
  if (error) return failure(error);
  await rememberWorkspace(data);
  redirect(`/w/${data}`);
}

export async function switchWorkspace(formData: FormData) {
  await requireUser();
  const id = uuid(formData, "workspace");
  await rememberWorkspace(id);
  redirect(`/w/${id}`);
}

export async function renameWorkspace(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const ws = uuid(formData, "$workspace");
  const parsed = parseForm(renameSchema, formData);
  if (parsed.error) return parsed.error;
  const { error } = await supabase.rpc("rename_workspace", { ws, p_name: parsed.data.name });
  if (error) return failure(error);
  revalidatePath(`/w/${ws}`, "layout");
  return { ok: true, message: "Name saved." };
}

export async function inviteMember(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!companiesEnabled()) return notOffered;
  const ws = uuid(formData, "$workspace");
  const parsed = parseForm(inviteSchema, formData);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.rpc("invite_member", { ws, p_email: parsed.data.email, p_role: parsed.data.role });
  if (error) return failure(error);
  revalidatePath(`/w/${ws}/team`);
  const origin = (await headers()).get("origin") ?? env.siteUrl();
  return {
    ok: true,
    message: `Send this link to ${parsed.data.email}. It works once, for 7 days, and is not shown again.`,
    link: `${origin}/invite/${data}`,
  };
}

export async function cancelInvitation(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("revoke_invitation", { p_id: uuid(formData, "$invitation") });
  if (error) return failure(error);
  revalidatePath("/w/[id]/team", "page");
  return { ok: true };
}

export async function acceptInvitation(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!companiesEnabled()) return notOffered;
  const token = safeNext(`/invite/${formData.get("$token")}`)?.slice("/invite/".length);
  if (!token) return { error: "This invitation link is not complete. Copy the whole link and try again." };
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) return failure(error);
  await rememberWorkspace(data);
  redirect(`/w/${data}`);
}

export async function setMemberRole(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const ws = uuid(formData, "$workspace");
  const { error } = await supabase.rpc("set_member_role", {
    ws,
    p_user: uuid(formData, "$user"),
    p_role: String(formData.get("role")),
  });
  if (error) return failure(error);
  revalidatePath(`/w/${ws}`, "layout");
  return { ok: true, message: "Role saved." };
}

export async function removeMember(_: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const ws = uuid(formData, "$workspace");
  const target = uuid(formData, "$user");
  const { error } = await supabase.rpc("remove_member", { ws, p_user: target });
  if (error) return failure(error);
  if (target === user.id) redirect("/workspaces");
  revalidatePath(`/w/${ws}/team`);
  return { ok: true };
}
