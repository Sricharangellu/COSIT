import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import type { LoadedTimeline } from "@/lib/timeline";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
const { loadTimeline } = await import("./timeline-data");

type Row = Record<string, unknown> & { submission_id: string };
let tables: Record<string, Row[]>;
let failing: { table: string; from: number } | null;

/** Answers like Supabase: never more than 1,000 rows at once, and an error instead of a throw. */
const supabase = {
  from: (table: string) => {
    let id = "";
    const query = {
      select: () => query,
      eq: (_: string, value: string) => ((id = value), query),
      order: () => query,
      range: async (from: number, to: number) =>
        failing?.table === table && failing.from === from
          ? { data: null, error: { code: "57014" } }
          : { data: tables[table]!.filter((r) => r.submission_id === id).slice(from, Math.min(to + 1, from + 1000)), error: null },
    };
    return query;
  },
} as unknown as SupabaseClient;

const change = (id: number, submission_id = "s", old_value: string | null = "submitted") => ({
  id, job_id: "j", submission_id, kind: "status", old_value, new_value: "screening", created_at: "2026-12-22T15:00:00Z", actor_id: "me",
});
const load = () => loadTimeline(supabase, "s", "me");
const entries = (t: LoadedTimeline) => ("failed" in t ? [] : t.entries.map((e) => e.key));

beforeEach(() => {
  failing = null;
  tables = { job_events: [change(1, "s", null)], activities: [] };
});

it("reads every entry of a long history, and only those of this submission", async () => {
  tables.job_events!.push(...Array.from({ length: 2499 }, (_, i) => change(i + 2)), change(9000, "other"));
  tables.activities = Array.from({ length: 1001 }, (_, i) => ({ id: `a${i}`, submission_id: "s", kind: "note", summary: "x", occurred_at: "2026-12-21T15:00:00Z" }));
  const t = await load();
  expect(t).toMatchObject({ complete: true });
  expect([new Set(entries(t)).size, entries(t)[0], entries(t)[2499]]).toEqual([3501, "event-2500", "event-1"]);
});
it("says when a submission is older than its history", async () => {
  tables.job_events = [];
  expect(await load()).toEqual({ entries: [], complete: false });
});
it.each([["job_events", 0], ["job_events", 1000], ["activities", 0]])("a failed read of %s from row %i is a failure, not a shorter timeline", async (table, from) => {
  tables.job_events!.push(...Array.from({ length: 1500 }, (_, i) => change(i + 2)));
  failing = { table, from };
  expect(await load()).toEqual({ failed: "abcd1234" });
});
