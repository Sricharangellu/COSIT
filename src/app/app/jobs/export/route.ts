import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { tableColumns } from "@/lib/filters";
import { JOB_LIST_MATCHED, JOB_LIST_PLAIN, JOB_READ } from "@/lib/list-defs";
import type { JobListRow } from "@/lib/types";
import { byMatch, loadBest } from "../../_components/job-list-data";
import { loadAll, openList } from "../../_components/list-data";
import { listFile } from "../../_components/list-file";
import { loadMe } from "../../_components/search-data";

/** The jobs that the page shows for the same address, on all pages and in the same order. The page has no columns to choose, so the file holds all of them. */
export async function GET(request: Request) {
  const { supabase } = await requireUser();
  const matched = jobSearchEnabled();
  const def = matched ? JOB_LIST_MATCHED : JOB_LIST_PLAIN;
  return listFile<JobListRow>(request, {
    supabase,
    def,
    read: JOB_READ,
    open: async (params) => {
      const { state } = await openList(supabase, def, params);
      return { ...state, columns: state.columns ?? tableColumns(def).map((c) => c.key) };
    },
    load: async (state, select, ids) =>
      matched && byMatch(state) ? loadBest<JobListRow>(supabase, def, state, select, await loadMe(supabase), ids) : loadAll<JobListRow>(supabase, def, state, select, ids),
  });
}
