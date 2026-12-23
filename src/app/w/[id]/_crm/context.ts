import "server-only";
import type { Teammate } from "@/lib/crm";
import { getTimeZone } from "@/lib/request-timezone";
import { requireWorkspace } from "@/lib/workspace";

/** Loads what every contacts, companies and tasks page needs: access, colleagues and the visitor's time zone. */
export async function crmPage(id: string) {
  const { supabase, user, workspace, can } = await requireWorkspace(id);
  const [team, timeZone] = await Promise.all([supabase.rpc("workspace_team", { ws: id }), getTimeZone()]);
  return {
    supabase,
    workspace,
    ctx: { ws: id, write: can("crm.write"), team: must(team) as Teammate[], timeZone, userId: user.id },
  };
}

/** The data of a query, or the error page: a failed query must never look like an empty list. */
export function must<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(`Could not load: ${error.message}`);
  return data as NonNullable<T>;
}
