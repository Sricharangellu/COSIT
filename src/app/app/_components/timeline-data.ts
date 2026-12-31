import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { JobEvent } from "@/lib/job-search";
import { logError } from "@/lib/log";
import { ReadError } from "@/lib/query";
import { historyComplete, mergeTimeline, type LoadedTimeline, type TimelineActivity } from "@/lib/timeline";
import { all } from "./search-data";

/**
 * Everything that happened to one submission. `supabase` and `userId` come from requireUser(). A failed read gives `failed`, so that the
 * rest of the page still works and <Timeline> can say so.
 */
export async function loadTimeline(supabase: SupabaseClient, submissionId: string, userId: string): Promise<LoadedTimeline> {
  try {
    // Oldest first: what is added while this reads comes at the end, and no page is shifted.
    const [events, activities] = await Promise.all([
      all<JobEvent>((from, to) => supabase.from("job_events").select("*").eq("submission_id", submissionId).order("id").range(from, to)),
      all<TimelineActivity>((from, to) => supabase.from("activities").select("*, contact:contacts(full_name)").eq("submission_id", submissionId).order("occurred_at").order("id").range(from, to)),
    ]);
    return { entries: mergeTimeline(events, activities, userId), complete: historyComplete(events) };
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    return { failed: logError("personal records", error) };
  }
}
