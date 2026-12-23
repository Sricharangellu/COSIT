import "server-only";
import { notFound } from "next/navigation";
import type { Teammate } from "@/lib/crm";
import type { PlacementInfo } from "@/lib/finance";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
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

/** The same for recruiting pages, which exist only in organizations and only for roles that may see candidates. */
export async function recruitingPage(id: string) {
  const { workspace, can } = await requireWorkspace(id);
  if (workspace.type !== "organization" || !can("recruiting.read")) notFound();
  const page = await crmPage(id);
  return { ...page, can, ctx: { ...page.ctx, write: can("recruiting.write") } };
}

/** The same for finance pages, with the placements that finance may know about. */
export async function financePage(id: string) {
  const { workspace, can } = await requireWorkspace(id);
  if (workspace.type !== "organization" || !can("finance.read")) notFound();
  const page = await crmPage(id);
  const placements = must(await page.supabase.rpc("finance_placements", { ws: id })) as PlacementInfo[];
  return {
    ...page,
    ctx: { ...page.ctx, write: can("finance.write") },
    placements,
    today: dayKey(new Date(), page.ctx.timeZone),
    /** "Cara Cole, Java Developer" */
    label: (placementId: string) => {
      const p = placements.find((x) => x.id === placementId);
      return p ? `${p.person}, ${p.job}` : "Unknown placement";
    },
  };
}

/** The data of a query, or the error page: a failed query must never look like an empty list. */
export function must<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(`Could not load: ${error.message}`);
  return data as NonNullable<T>;
}
