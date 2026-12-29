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
const { deleteCompany, deleteContact, deleteJob, deleteSubmission, setSubmissionStatus, updateSubmission } = await import("./actions");

type Row = Record<string, unknown>;
type Answer = { data: unknown; error: { code: string; message: string } | null };
const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const JOB = "4f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const VENDOR = "5f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const OWNER = "7f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SENT_AT = "2026-01-02T10:00:00+00:00";

let tables: Record<string, Row[]>;
/** Runs just before a change reaches the database, like a save from another tab. */
let meanwhile: (() => void) | null;
let longestList: number;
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
    in: (k: string, v: unknown[]) => ((longestList = Math.max(longestList, v.length)), filters.push((r) => v.includes(r[k])), query),
    // Understands only "a.not.is.null,b.not.is.null".
    or: (any: string) => (filters.push((r) => any.split(",").some((x) => r[x.replace(/\.not\.is\.null$/, "")] != null)), query),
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
  longestList = 0;
  refuse = () => null;
  tables = { submissions: [{ id: ID, job_id: JOB, vendor_id: VENDOR, status: "prospect", submitted_at: null, notes: null }], companies: [{ id: VENDOR, name: "Vendor A" }], activities: [] };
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

describe("a job that was already sent through another vendor", () => {
  const OTHER = "6f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  const move = (status: string, more: Record<string, string> = {}) =>
    setSubmissionStatus({}, form({ id: ID, status, $status_before: String(submission().status), ...more }));
  const asks = { fieldErrors: { duplicate: expect.stringMatching(/^Already sent by Apex\./), duplicateStatus: "submitted" } };
  beforeEach(() => {
    tables.submissions!.push({ id: "other", job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "interviewing", submitted_at: SENT_AT });
  });

  it("asks before the status becomes sent, and saves nothing", async () => {
    expect(await move("submitted")).toMatchObject(asks);
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("saves as usual once confirmed, although the list shows the old status again", async () => {
    expect(await move("prospect", { $allowDuplicate: "submitted" })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: expect.any(String) });
  });
  it("refuses when the status changed elsewhere meanwhile, also after Save anyway", async () => {
    const changed = { error: expect.stringMatching(/^Nothing was saved: the status changed to Rejected/) };
    submission().status = "rejected";
    expect(await move("prospect", { $status_before: "prospect", $allowDuplicate: "submitted" })).toEqual(changed);
    submission().status = "prospect";
    meanwhile = () => (submission().status = "rejected");
    expect(await move("withdrawn")).toEqual(changed);
    expect(submission().status).toBe("rejected");
  });
  it("asks in the edit form too", async () => {
    const values = { id: ID, job_id: JOB, vendor_id: VENDOR, $status_before: "prospect", status: "submitted" };
    expect(await updateSubmission({}, form(values))).toMatchObject(asks);
    expect(submission().status).toBe("prospect");
    expect(await updateSubmission({}, form({ ...values, $allowDuplicate: "submitted" }))).toEqual({ ok: true });
    expect(submission().status).toBe("submitted");
  });
  it("does not ask when it stays unsent, was sent already, or the other one is closed", async () => {
    expect(await move("withdrawn")).toEqual({ ok: true });
    Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT });
    expect(await move("interviewing")).toEqual({ ok: true });
    Object.assign(submission(), { status: "prospect", submitted_at: null });
    tables.submissions![1]!.status = "rejected";
    expect(await move("submitted")).toEqual({ ok: true });
  });
});

describe.each([
  { table: "contacts", column: "contact_id", remove: deleteContact, id: OWNER, keeps: ["job_id", "submission_id", "company_id"] },
  { table: "jobs", column: "job_id", remove: deleteJob, id: JOB, keeps: ["contact_id", "company_id"] },
])("deleting from $table", ({ table, column, remove, id, keeps }) => {
  const linked = () => tables.activities!.filter((a) => a[column] === id).map((a) => a.id);
  beforeEach(() => {
    tables[table] = [{ id }];
    const none = { company_id: null, contact_id: null, job_id: null, submission_id: null };
    tables.activities = [{ ...none, id: "alone", [column]: id }, ...keeps.map((k) => ({ ...none, id: k, [column]: id, [k]: "other" }))];
  });

  it("first detaches the entries that also belong elsewhere", async () => {
    let left: unknown[] = [];
    refuse = (t, change) => {
      if (t === table && change === "delete") left = linked();
      return null;
    };
    await expect(remove({}, form({ id }))).rejects.toThrow(`redirect /app/${table}`);
    expect(left).toEqual(["alone"]); // the database deletes what is still linked
    expect(tables[table]).toHaveLength(0);
  });
  it("deletes nothing when they cannot be detached", async () => {
    refuse = (t) => (t === "activities" ? "57014" : null);
    expect((await remove({}, form({ id }))).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
    expect(tables[table]).toHaveLength(1);
    expect(linked()).toHaveLength(keeps.length + 1);
  });
});

describe("entries logged on a submission", () => {
  const entry = (id: string, links: Row) => ({ company_id: null, contact_id: null, job_id: null, submission_id: ID, id, ...links });
  const linked = () => tables.activities!.filter((a) => a.submission_id === ID).map((a) => a.id);
  const remove = () => deleteSubmission({}, form({ id: ID }));
  beforeEach(() => {
    tables.activities = [entry("alone", {}), entry("contact", { contact_id: "c1" }), entry("job", { job_id: JOB })];
    tables.jobs = [{ id: JOB }];
  });

  it("stay when they also belong elsewhere and the submission is deleted", async () => {
    expect(await remove()).toEqual({ ok: true });
    expect(tables.submissions).toHaveLength(0);
    expect(linked()).toEqual(["alone"]);
  });
  it("keep their link when the submission was sent, and it stays", async () => {
    submission().submitted_at = SENT_AT;
    expect((await remove()).error).toMatch(/^A submission that was sent cannot be deleted/);
    expect(linked()).toHaveLength(3);
  });
  it("stop the delete when they cannot be detached", async () => {
    refuse = (table) => (table === "activities" ? "57014" : null);
    expect((await remove()).error).toMatch(/^Nothing was deleted\./);
    expect(tables.submissions).toHaveLength(1);
  });
  it("stay with their contact when the job is deleted with its submissions", async () => {
    await expect(deleteJob({}, form({ id: JOB }))).rejects.toThrow("redirect /app/jobs");
    expect(tables.activities!.find((a) => a.id === "contact")).toMatchObject({ submission_id: null, job_id: null, contact_id: "c1" });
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
  it("finds the clash among many submissions, asking for at most 100 jobs at a time", async () => {
    tables.submissions = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}`, job_id: `j${i}`, vendor_id: VENDOR, submitted_at: null }));
    tables.submissions.push({ id: "direct", job_id: "j249", vendor_id: null, submitted_at: null });
    expect((await remove()).error).toMatch(/direct application/);
    expect(longestList).toBe(100);
  });
  it("still deletes a company with only unsent submissions, or none", async () => {
    await expect(remove()).rejects.toThrow("redirect /app/companies");
    expect(tables.companies).toHaveLength(0);
  });
  describe("the history of its contacts and jobs", () => {
    const entry = (id: string, links: Row) => ({ id, company_id: VENDOR, contact_id: null, job_id: null, submission_id: null, ...links });
    const linked = () => tables.activities!.filter((a) => a.company_id === VENDOR).map((a) => a.id);
    beforeEach(() => {
      tables.activities = [entry("contact", { contact_id: "c1" }), entry("job", { job_id: JOB }), entry("submission", { submission_id: ID }), entry("company", {})];
    });

    it("is taken off the company before the company is deleted", async () => {
      let left: unknown[] = [];
      refuse = (table, change) => {
        if (table === "companies" && change === "delete") left = linked();
        return null;
      };
      await expect(remove()).rejects.toThrow("redirect /app/companies");
      expect(left).toEqual(["company"]); // the database deletes what is still linked
      expect(tables.activities).toHaveLength(4);
    });
    it("stops the delete when it cannot be taken off", async () => {
      refuse = (table) => (table === "activities" ? "57014" : null);
      expect((await remove()).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
      expect(tables.companies).toHaveLength(1);
      expect(linked()).toHaveLength(4);
    });
    it("stays linked when a direct application stops the delete", async () => {
      tables.submissions!.push({ id: "direct", job_id: JOB, vendor_id: null, status: "prospect", submitted_at: null });
      expect((await remove()).error).toMatch(/^Nothing was deleted\. .*direct application.*Remove/);
      expect(tables.companies).toHaveLength(1);
      expect(linked()).toHaveLength(4);
    });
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
