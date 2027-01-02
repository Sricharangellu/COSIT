import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { logError } from "@/lib/log";
import { ReadError, must } from "@/lib/query";
import { SUBMITTED_ROW, WAS_SENT, clientKey, findSubmitted, type SubmittedAnswer, type SubmittedRow } from "@/lib/submitted";
import { all } from "../_components/search-data";

const PATIENCE = 8000; // for the whole read, as searchAll()

/** `failed`: nobody knows, with the reference for support. Never show it as a "no". */
type Read<T> = { value: T; failed?: undefined } | { value?: undefined; failed: string };
async function read<T>(load: Promise<T>): Promise<Read<T>> {
  try {
    return { value: await load };
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    return { failed: logError("personal records", error) };
  }
}

/** Every submission of the person, compared with what was typed. Once per request. */
export const loadSubmitted = cache(async (q: string): Promise<Read<SubmittedAnswer<SubmittedRow>>> => {
  const { supabase } = await requireUser();
  const signal = AbortSignal.timeout(PATIENCE);
  // Oldest first: what is added meanwhile comes at the end, and no page is shifted.
  const rows = all<SubmittedRow>((from, to) => supabase.from("submission_list").select(SUBMITTED_ROW).order("created_at").order("id").range(from, to).abortSignal(signal));
  return read(rows.then((found) => findSubmitted(found, q)));
});

/** What was sent to the same client for other jobs, the newest first. `companies`: all of the person's, because one client can be saved twice. */
export async function loadSentToClient(client: { id: string; name: string }, jobId: string, companies: { id: string; name: string }[], limit: number): Promise<Read<{ rows: SubmittedRow[]; total: number }>> {
  const { supabase } = await requireUser();
  const key = clientKey(client.name);
  const ids = [client.id, ...companies.filter((c) => c.id !== client.id && key && clientKey(c.name) === key).map((c) => c.id)];
  const load = async () => {
    const answer = await supabase
      .from("submission_list")
      .select(SUBMITTED_ROW, { count: "exact" })
      .in("end_client_id", ids)
      .neq("job_id", jobId)
      .or(WAS_SENT)
      .order("submitted_at", { ascending: false, nullsFirst: false })
      .order("id")
      .limit(limit)
      .abortSignal(AbortSignal.timeout(PATIENCE));
    const rows = must<SubmittedRow[]>(answer);
    return { rows, total: answer.count ?? rows.length };
  };
  return read(load());
}
