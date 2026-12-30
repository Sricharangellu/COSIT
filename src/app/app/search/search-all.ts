import "server-only";
import type { requireUser } from "@/lib/auth";
import { logError } from "@/lib/log";
import { longEnough, searchText, type SearchAnswer, type SearchHit } from "@/lib/search";
import { stagesNamed } from "@/lib/stages";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Searches the person's own records. A failure is never an empty answer, and only its code is logged. Call requireUser() first. */
export async function searchAll(supabase: Supabase, typed: unknown, limit: number): Promise<SearchAnswer> {
  const q = searchText(typed);
  if (!longEnough(q)) return { hits: [] };
  const { data, error } = await supabase.rpc("search_all", { p_query: q, p_stages: stagesNamed(q), p_limit: limit }).abortSignal(AbortSignal.timeout(8000));
  if (!error) return { hits: data as SearchHit[] };
  logError("personal records", error);
  return { failed: true };
}
