import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Remembers which workspace to open first. It is a convenience only and is never used to decide access. */
export const LAST_WORKSPACE_COOKIE = "cosit_last_workspace";

export type Workspace = { id: string; name: string; type: "personal" | "organization"; role: string };

type MembershipRow = { role: string; workspaces: Omit<Workspace, "role"> };

/** Every workspace the signed-in user belongs to: personal first, then organizations by name. */
export const listWorkspaces = cache(async (): Promise<Workspace[]> => {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("workspace_members")
    .select("role, workspaces(id, name, type)")
    .eq("user_id", user.id)
    .returns<MembershipRow[]>();
  if (error) throw new Error(`Could not load workspaces: ${error.message}`);
  return data
    .map((m) => ({ ...m.workspaces, role: m.role }))
    .sort((a, b) => Number(b.type === "personal") - Number(a.type === "personal") || a.name.localeCompare(b.name));
});

/**
 * Entry point for every page under /w/[id]. The id comes from the address bar, so it proves nothing:
 * this checks membership and loads what the user's role allows. Not a member and no such workspace look the same.
 */
export const requireWorkspace = cache(async (id: string) => {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(id).success) notFound();
  const workspace = (await listWorkspaces()).find((w) => w.id === id);
  if (!workspace) notFound();
  const { data, error } = await supabase.from("role_permissions").select("permission").eq("role", workspace.role);
  if (error) throw new Error(`Could not load permissions: ${error.message}`);
  const allowed = new Set(data.map((p) => p.permission as string));
  // From here on, queries see this workspace only.
  return { supabase: await createClient(id), user, workspace, can: (permission: string) => allowed.has(permission) };
});
