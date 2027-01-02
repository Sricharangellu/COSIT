import { all } from "@/lib/query";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ListDef, ListState } from "@/lib/filters";
import { bestFirst, withScores, type Me, type Posting } from "@/lib/job-score";
import type { JobListRow } from "@/lib/types";
import { loadAll } from "./list-data";
import { POSTING } from "./search-data";

// The match of jobs in a list. It is worked out here and not in the database, so the page and its file share this.

/** Whether the list stands in the order of the best match. There is only one direction. */
export const byMatch = (state: Pick<ListState, "sort">) => state.sort.replace("-", "") === "match";

type Scored = Posting & { id: string };
export const loadPostings = (supabase: SupabaseClient, ids?: string[]) =>
  all<Scored>((from, to) => {
    const query = supabase.from("jobs").select(`id, ${POSTING}`);
    return (ids ? query.in("id", ids) : query).order("id").range(from, to);
  });

/** Every job that fits, or those in `ids`, the best match first. It reads all of them. Every other order comes from the database. */
export async function loadBest<Row extends Pick<JobListRow, "id" | "sent_count">>(supabase: SupabaseClient, def: ListDef, state: ListState, select: string, me: Me, ids?: string[]) {
  const [rows, postings] = await Promise.all([loadAll<Row>(supabase, def, { ...state, sort: "-match" }, select, ids), loadPostings(supabase, ids)]);
  return bestFirst(withScores(rows, postings, me));
}
