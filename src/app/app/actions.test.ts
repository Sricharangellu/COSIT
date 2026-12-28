import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
vi.mock("./_components/search-data", () => ({ loadMe: vi.fn() }));
const { requireUser } = await import("@/lib/auth");
const { jobSearchEnabled } = await import("@/lib/env");
const { deleteCompany, updateSubmission } = await import("./actions");

type Row = Record<string, unknown>;
type Answer = { data: unknown; error: { code: string; message: string } | null };
const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const JOB = "4f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const VENDOR = "5f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SENT_AT = "2026-01-02T10:00:00+00:00";

let tables: Record<string, Row[]>;
/** Runs just before a change reaches the database, like a save from another tab. */
let meanwhile: (() => void) | null;
let refuse: (table: string, change: string) => string | null;

/** A small stand-in for the database that applies the filters of each query. */
function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let change: "update" | "delete" | null = null;
  let values: Row = {};
  const run = (): Answer => {
    if (change) {
      meanwhile?.();
      meanwhile = null;
    }
    const code = change && refuse(table, change);
    if (code) return { data: null, error: { code, message: "refused by the test" } };
    const rows = tables[table]!.filter((r) => filters.every((f) => f(r)));
    if (change === "update") rows.forEach((r) => Object.assign(r, values));
    if (change === "delete") tables[table] = tables[table]!.filter((r) => !rows.includes(r));
    return { data: rows.map((r) => ({ ...r })), error: null };
  };
  const one = async (missing: Answer["error"]) => {
    const { data, error } = run();
    const row = (data as Row[] | null)?.[0] ?? null;
    return { data: row, error: error ?? (row ? null : missing) };
  };
  const query = {
    select: () => query,
    limit: () => query,
    update: (v: Row) => ((change = "update"), (values = v), query),
    delete: () => ((change = "delete"), query),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), query),
    is: (k: string, v: null) => (filters.push((r) => r[k] === v), query),
    not: (k: string, _: "is", v: null) => (filters.push((r) => r[k] !== v), query),
    single: () => one({ code: "PGRST116", message: "no rows" }),
    maybeSingle: () => one(null),
    then: (done: (a: Answer) => void) => done(run()),
  };
  return query;
}

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const submission = () => tables.submissions![0]!;

beforeEach(() => {
  vi.mocked(requireUser).mockResolvedValue({ supabase: { from }, user: { id: "u1" } } as never);
  vi.mocked(jobSearchEnabled).mockReturnValue(false);
  meanwhile = null;
  refuse = () => null;
  tables = { submissions: [{ id: ID, job_id: JOB, vendor_id: VENDOR, status: "prospect", submitted_at: null, notes: null }], companies: [{ id: VENDOR, name: "Vendor A" }] };
});

describe.each([false, true])("updateSubmission, job search %s", (search) => {
  const save = (before: string, status: string, more: Record<string, string> = {}) =>
    updateSubmission({}, form({ id: ID, job_id: JOB, vendor_id: VENDOR, $status_before: before, status, notes: "Typed", ...(search ? { sent_on: "", confirmed_on: "" } : {}), ...more }));
  const send = () => Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT });
  const changed = "Nothing was saved: the status changed to Submitted after you opened this form. Check the form, then save again.";
  beforeEach(() => vi.mocked(jobSearchEnabled).mockReturnValue(search));

  it("refuses an old form whose submission was sent since", async () => {
    send();
    expect(await save("prospect", "prospect")).toEqual({ error: changed });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: SENT_AT, notes: null });
  });
  it("refuses it too when the other save arrives at the same moment", async () => {
    meanwhile = send;
    expect(await save("prospect", "prospect")).toEqual({ error: changed });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: SENT_AT, notes: null });
  });
  it("refuses a form that does not say which status it showed", async () => {
    send();
    expect((await save("", "prospect")).error).toMatch(/^Nothing was saved/);
    expect(submission().submitted_at).toBe(SENT_AT);
  });
  it("saves an up-to-date form and keeps the date sent", async () => {
    send();
    expect(await save("submitted", "interviewing", search ? { sent_on: "2026-01-02" } : {})).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "interviewing", submitted_at: SENT_AT, notes: "Typed" });
  });
  it("still sets a sent submission back to Prospect on purpose", async () => {
    send();
    expect(await save("submitted", "prospect", search ? { sent_on: "2026-01-02" } : {})).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("says so when the submission is gone", async () => {
    meanwhile = () => (tables.submissions = []);
    expect(await save("prospect", "prospect")).toEqual({ error: "That no longer exists. Refresh the page." });
  });
});

describe("deleteCompany", () => {
  const remove = () => deleteCompany({}, form({ id: VENDOR }));

  it("refuses while a submission was sent through it, and says what to do", async () => {
    submission().submitted_at = SENT_AT;
    expect((await remove()).error).toMatch(/^Nothing was deleted\. You were sent to a job through this company.*Keep it.*change the vendor of that submission first/);
    expect(tables.companies).toHaveLength(1);
  });
  it("explains the clash of an unsent submission with a direct application", async () => {
    refuse = (table, change) => (table === "companies" && change === "delete" ? "23505" : null);
    expect((await remove()).error).toMatch(/^Nothing was deleted\. .*direct application.*Remove/);
  });
  it("still deletes a company with only unsent submissions, or none", async () => {
    await expect(remove()).rejects.toThrow("redirect /app/companies");
    expect(tables.companies).toHaveLength(0);
  });
  it("deletes nothing when the submissions cannot be read", async () => {
    const real = tables;
    vi.mocked(requireUser).mockResolvedValue({
      supabase: { from: (t: string) => (t === "submissions" ? new Proxy({}, { get: (_, k, self) => (k === "then" ? (done: (a: Answer) => void) => done({ data: null, error: { code: "57014", message: "x" } }) : () => self) }) : from(t)) },
      user: { id: "u1" },
    } as never);
    expect((await remove()).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
    expect(real.companies).toHaveLength(1);
  });
});
