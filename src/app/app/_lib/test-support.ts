import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import type { FormState } from "@/lib/validation";

// Shared by the tests of the actions in src/app/app. Each test file mocks the modules itself.

export type Row = Record<string, unknown>;
export type Answer = { data: unknown; error: { code: string; message: string } | null };
export const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
export const JOB = "4f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
export const VENDOR = "5f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
export const OWNER = "7f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
export const SEEN_AT = "2026-01-01T10:00:00.123456+00:00"; // finer than a Date can hold
export const SENT_AT = "2026-01-02T10:00:00+00:00";

export const db: {
  tables: Record<string, Row[]>;
  /** Runs just before a change reaches the database, like a save from another tab. */
  meanwhile: (() => void) | null;
  longestList: number;
  refuse: (table: string, change: string) => string | null;
} = { tables: {}, meanwhile: null, longestList: 0, refuse: () => null };

/** submissions.pipeline_stage, which the database works out. */
function stageOf({ status, rtr, contacted_at }: Row) {
  const sent: Row = { submitted: "submitted", screening: "submitted", interviewing: "interview", offer: "offer", accepted: "hired", rejected: "rejected", withdrawn: "withdrawn" };
  return sent[String(status)] ?? (rtr === "signed" ? "rtr_signed" : rtr === "pending" ? "rtr_pending" : rtr === "declined" || contacted_at ? "vendor_contacted" : "new");
}

/** A small stand-in for the database that applies the filters of each query. */
export function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let change: "insert" | "update" | "delete" | null = null;
  let values: Row = {};
  const run = (): Answer => {
    if (change) {
      db.meanwhile?.();
      db.meanwhile = null;
    }
    const code = db.refuse(table, change ?? "read");
    if (code) return { data: null, error: { code, message: "refused by the test" } };
    if (change === "insert") {
      const row = { id: `new-${db.tables[table]!.length}`, ...values };
      db.tables[table]!.push(row);
      return { data: [{ ...row }], error: null };
    }
    const rows = db.tables[table]!.filter((r) => filters.every((f) => f(r)));
    if (change === "update") rows.forEach((r) => Object.assign(r, values));
    if (change === "delete") db.tables[table] = db.tables[table]!.filter((r) => !rows.includes(r));
    return { data: rows.map((r) => ({ ...(table === "submissions" ? { pipeline_stage: stageOf(r) } : {}), ...r })), error: null };
  };
  const one = async (missing: Answer["error"]) => {
    const { data, error } = run();
    const row = (data as Row[] | null)?.[0] ?? null;
    return { data: row, error: error ?? (row ? null : missing) };
  };
  const query = {
    select: () => query,
    limit: () => query,
    order: () => query,
    range: () => query,
    ilike: (k: string, v: string) => (filters.push((r) => String(r[k]).toLowerCase() === v.replace(/\\(.)/g, "$1").toLowerCase()), query),
    insert: (v: Row) => ((change = "insert"), (values = v), query),
    update: (v: Row) => ((change = "update"), (values = v), query),
    delete: () => ((change = "delete"), query),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), query),
    is: (k: string, v: null) => (filters.push((r) => r[k] === v), query),
    not: (k: string, op: "is" | "in", v: string | null) => (filters.push((r) => (op === "in" ? !v!.slice(1, -1).split(",").includes(String(r[k])) : r[k] !== v)), query),
    in: (k: string, v: unknown[]) => ((db.longestList = Math.max(db.longestList, v.length)), filters.push((r) => v.includes(r[k])), query),
    // Understands only "a.not.is.null,b.not.is.null".
    or: (any: string) => (filters.push((r) => any.split(",").some((x) => r[x.replace(/\.not\.is\.null$/, "")] != null)), query),
    single: () => one({ code: "PGRST116", message: "no rows" }),
    maybeSingle: () => one(null),
    then: (done: (a: Answer) => void) => done(run()),
  };
  return query;
}

export const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
export const submission = () => db.tables.submissions![0]!;

/** Call at the top of a test file: every test starts signed in, with one unsent submission. */
export function startEachTest() {
  beforeEach(() => {
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from }, user: { id: "u1" } } as never);
    vi.mocked(jobSearchEnabled).mockReturnValue(false);
    db.meanwhile = null;
    db.longestList = 0;
    db.refuse = () => null;
    db.tables = { submissions: [{ id: ID, job_id: JOB, vendor_id: VENDOR, status: "prospect", submitted_at: null, notes: null, created_at: SEEN_AT, updated_at: SEEN_AT }], companies: [{ id: VENDOR, name: "Vendor A" }], activities: [], job_events: [] };
  });
}

type Remove = (state: FormState, formData: FormData) => Promise<FormState>;
type Link = "company_id" | "contact_id" | "job_id" | "submission_id";

export function testDeletingFrom({ table, column, remove, id, keeps }: { table: string; column: Link; remove: Remove; id: string; keeps: Link[] }) {
  describe(`deleting from ${table}`, () => {
    const linked = () => db.tables.activities!.filter((a) => a[column] === id).map((a) => a.id);
    beforeEach(() => {
      db.tables[table] = [{ id }];
      const none = { company_id: null, contact_id: null, job_id: null, submission_id: null };
      db.tables.activities = [{ ...none, id: "alone", [column]: id }, ...keeps.map((k) => ({ ...none, id: k, [column]: id, [k]: "other" }))];
    });

    it("first detaches the entries that also belong elsewhere", async () => {
      let left: unknown[] = [];
      db.refuse = (t, change) => {
        if (t === table && change === "delete") left = linked();
        return null;
      };
      await expect(remove({}, form({ id }))).rejects.toThrow(`redirect /app/${table}`);
      expect(left).toEqual(["alone"]); // the database deletes what is still linked
      expect(db.tables[table]).toHaveLength(0);
    });
    it("deletes nothing when they cannot be detached", async () => {
      db.refuse = (t) => (t === "activities" ? "57014" : null);
      expect((await remove({}, form({ id }))).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
      expect(db.tables[table]).toHaveLength(1);
      expect(linked()).toHaveLength(keeps.length + 1);
    });
  });
}
