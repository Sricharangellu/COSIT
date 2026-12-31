import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SENT_TO_CLIENT } from "@/lib/domain";
import type { ListState } from "@/lib/filters";
import { SUBMISSION_LIST, SUBMISSION_READ, type SubmissionRow } from "@/lib/list-defs";
import { stagesShown, type Stage } from "@/lib/stages";
import { alertsOf } from "../_components/alerts";
import type { BoardCard } from "../_components/board-card";
import { loadColumns } from "../_components/list-data";
import { all } from "../_components/search-data";

/** Cards that a column shows. The table shows the rest. */
export const COLUMN_SIZE = 25;

/** The columns that the filters leave, each with its first cards and the number of all that fit. */
export async function loadBoard(supabase: SupabaseClient, state: ListState, today: string): Promise<{ stage: Stage; cards: BoardCard[]; total: number }[]> {
  const columns = await loadColumns<SubmissionRow>(supabase, SUBMISSION_LIST, state, stagesShown(state.filters), SUBMISSION_READ.join(), COLUMN_SIZE);
  // Who else sent the same jobs, for "Sent by 2 vendors". Also those that the filters leave out.
  const jobs = [...new Set(columns.flatMap((c) => c.rows).filter((r) => SENT_TO_CLIENT.has(r.status)).map((r) => r.job_id))];
  const sent = jobs.length
    ? await all<{ job_id: string; vendor_id: string | null }>((from, to) =>
        supabase.from("submissions").select("job_id, vendor_id").in("job_id", jobs).in("status", [...SENT_TO_CLIENT]).order("id").range(from, to),
      )
    : [];
  const routes = new Map<string, Set<string | null>>();
  for (const { job_id, vendor_id } of sent) routes.set(job_id, (routes.get(job_id) ?? new Set()).add(vendor_id));
  return columns.map(({ stage, rows, total }) => ({ stage, total, cards: rows.map((r) => ({ ...r, alerts: alertsOf(r, today, routes.get(r.job_id)) })) }));
}
