import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, JOB, SENT_AT, VENDOR, db, form, from, startEachTest, submission, type Answer, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { requireUser } = await import("@/lib/auth");
const { COMPANY_FORM, seenOf } = await import("@/lib/seen");
const { archiveCompany, createCompany, deleteCompany, updateCompany } = await import("./company-actions");

startEachTest();

describe("deleteCompany", () => {
  beforeEach(() => void (db.tables.submission_list = []));
  const remove = () => deleteCompany({}, form({ id: VENDOR }));

  it("refuses while a submission was sent through it, and says what to do", async () => {
    submission().submitted_at = SENT_AT;
    expect((await remove()).error).toMatch(/^Nothing was deleted\. This company is the vendor of a submission that was sent.*Archive it instead\..*choose another vendor for that submission\.$/);
    expect(db.tables.companies).toHaveLength(1);
  });
  it("refuses while it is the client of a sent submission, and takes nothing off the history", async () => {
    submission().vendor_id = null;
    db.tables.submission_list = [{ id: ID, end_client_id: VENDOR, submitted_at: SENT_AT }];
    db.tables.activities = [{ id: "call", company_id: VENDOR, contact_id: "c1", job_id: null, submission_id: null }];
    expect((await remove()).error).toMatch(/^Nothing was deleted\. This company is the client of a submission that was sent.*Archive it instead\..*choose another end client for that job\.$/);
    expect(db.tables.companies).toHaveLength(1);
    expect(db.tables.activities[0]).toMatchObject({ company_id: VENDOR });
  });
  it("deletes nothing when that cannot be read", async () => {
    db.refuse = (table) => (table === "submission_list" ? "57014" : null);
    expect((await remove()).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
    expect(db.tables.companies).toHaveLength(1);
  });
  it("passes on the refusal of the database, and asks to try again after a deadlock", async () => {
    db.refuse = (table, change) => (table === "companies" && change === "delete" ? "P0001" : null);
    expect((await remove()).error).toBe("refused by the test");
    db.refuse = (table, change) => (table === "companies" && change === "delete" ? "40P01" : null);
    expect((await remove()).error).toMatch(/^Nothing was deleted\. .*changed at the same moment\. Try again\.$/);
  });
  it("explains the clash with a direct application that was added at the same moment", async () => {
    db.refuse = (table, change) => {
      if (table !== "companies" || change !== "delete") return null;
      db.tables.submissions!.push({ id: "direct", job_id: JOB, vendor_id: null, status: "prospect", submitted_at: null });
      return "23505";
    };
    expect((await remove()).error).toMatch(/^Nothing was deleted\. .*direct application.*Remove/);
  });
  it("still says that nothing was deleted when the clash is gone again", async () => {
    db.refuse = (table, change) => (table === "companies" && change === "delete" ? "23505" : null);
    expect((await remove()).error).toMatch(/^Nothing was deleted\. .*changed at the same moment/);
  });
  it("explains the clash of two unsent submissions through it for one job", async () => {
    db.tables.submissions!.push({ id: "exception", job_id: JOB, vendor_id: VENDOR, status: "prospect", submitted_at: null });
    expect((await remove()).error).toMatch(/^Nothing was deleted\. A job has two unsent submissions through this company/);
    expect(db.tables.companies).toHaveLength(1);
  });
  it("does not count closed submissions as a clash, as the database does not", async () => {
    db.tables.submissions!.push(
      { id: "again", job_id: JOB, vendor_id: VENDOR, status: "withdrawn", submitted_at: null },
      { id: "direct", job_id: JOB, vendor_id: null, status: "rejected", submitted_at: SENT_AT },
    );
    await expect(remove()).rejects.toThrow("redirect /app/companies");
  });
  it("finds the clash among many submissions, asking for at most 100 jobs at a time", async () => {
    db.tables.submissions = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}`, job_id: `j${i}`, vendor_id: VENDOR, status: "prospect", submitted_at: null }));
    db.tables.submissions.push({ id: "direct", job_id: "j249", vendor_id: null, status: "prospect", submitted_at: null });
    expect((await remove()).error).toMatch(/direct application/);
    expect(db.longestList).toBe(100);
  });
  it("still deletes a company with only unsent submissions, or none", async () => {
    await expect(remove()).rejects.toThrow("redirect /app/companies");
    expect(db.tables.companies).toHaveLength(0);
  });
  describe("the history of its contacts and jobs", () => {
    const entry = (id: string, links: Row) => ({ id, company_id: VENDOR, contact_id: null, job_id: null, submission_id: null, ...links });
    const linked = () => db.tables.activities!.filter((a) => a.company_id === VENDOR).map((a) => a.id);
    beforeEach(() => {
      db.tables.activities = [entry("contact", { contact_id: "c1" }), entry("job", { job_id: JOB }), entry("submission", { submission_id: ID }), entry("company", {})];
    });

    it("is taken off the company before the company is deleted", async () => {
      let left: unknown[] = [];
      db.refuse = (table, change) => {
        if (table === "companies" && change === "delete") left = linked();
        return null;
      };
      await expect(remove()).rejects.toThrow("redirect /app/companies");
      expect(left).toEqual(["company"]); // the database deletes what is still linked
      expect(db.tables.activities).toHaveLength(4);
    });
    it("stops the delete when it cannot be taken off", async () => {
      db.refuse = (table) => (table === "activities" ? "57014" : null);
      expect((await remove()).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
      expect(db.tables.companies).toHaveLength(1);
      expect(linked()).toHaveLength(4);
    });
    it("stays linked when a direct application stops the delete", async () => {
      db.tables.submissions!.push({ id: "direct", job_id: JOB, vendor_id: null, status: "prospect", submitted_at: null });
      expect((await remove()).error).toMatch(/^Nothing was deleted\. .*direct application.*Remove/);
      expect(db.tables.companies).toHaveLength(1);
      expect(linked()).toHaveLength(4);
    });
  });
  it("deletes nothing when the submissions cannot be read", async () => {
    const real = db.tables;
    vi.mocked(requireUser).mockResolvedValue({
      supabase: { from: (t: string) => (t === "submissions" ? new Proxy({}, { get: (_, k, self) => (k === "then" ? (done: (a: Answer) => void) => done({ data: null, error: { code: "57014", message: "x" } }) : () => self) }) : from(t)) },
      user: { id: "u1" },
    } as never);
    expect((await remove()).error).toBe("Nothing was deleted. Please try again. Reference: abcd1234");
    expect(real.companies).toHaveLength(1);
  });
});

describe("saving a company", () => {
  let found: Row[] | null;
  const rpc = vi.fn<(name: string, values: Row) => Promise<Answer>>(async () => (found ? { data: found, error: null } : { data: null, error: { code: "57014", message: "x" } }));
  const match = (more: Row = {}) => ({ id: VENDOR, name: "TechStaff", kind: "vendor", archived: false, reason: "Same name", ...more });
  const vendor = { name: "Tech Staff, Inc.", kind: "vendor", website: "" };
  /** An edit form that was opened a moment ago. */
  const opened = (values: Record<string, string>) => form({ $seen: seenOf(db.tables.companies![0]!, COMPANY_FORM), ...values });
  beforeEach(() => {
    found = [];
    rpc.mockClear();
    db.tables.companies = [{ id: VENDOR, name: "TechStaff", kind: "vendor", website: null, archived_at: null }];
    db.tables.company_list = [{ id: VENDOR, location: "Dallas, TX", submission_count: 5 }];
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from, rpc }, user: { id: "u1" } } as never);
  });

  it("shows a similar one with its reason, and saves only when told to", async () => {
    found = [match()];
    const result = await createCompany({}, form(vendor));
    expect(result.fieldErrors).not.toHaveProperty("name");
    expect(result.similar).toEqual([{ href: `/app/companies/${VENDOR}`, label: "TechStaff", reasons: ["same name"], lines: ["Dallas, TX", "5 submissions"], strong: false }]);
    expect(db.tables.companies).toHaveLength(1);
    expect(await createCompany({}, form({ ...vendor, $allowDuplicate: "1" }))).toEqual({ ok: true });
    expect(db.tables.companies).toHaveLength(2);
  });
  it("never saves the same name and type twice, and links to the one there is", async () => {
    found = [match({ archived: true })];
    const result = await createCompany({}, form({ name: "techstaff", kind: "vendor", $allowDuplicate: "1" }));
    expect(result).toMatchObject({ error: "You already have a company with that name and type.", similar: [{ href: `/app/companies/${VENDOR}`, archivedId: VENDOR }] });
    expect(result.fieldErrors).toHaveProperty("name");
    expect(db.tables.companies).toHaveLength(1);
  });
  it("explains the same when another tab was faster", async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null });
    found = [match()];
    db.refuse = (table, change) => (table === "companies" && change === "insert" ? "23505" : null);
    expect(await createCompany({}, form({ name: "TechStaff", kind: "vendor" }))).toMatchObject({ error: "You already have a company with that name and type.", similar: [{ label: "TechStaff" }] });
  });
  it("saves nothing when it cannot be checked", async () => {
    found = null;
    expect((await createCompany({}, form(vendor))).error).toMatch(/^We couldn't check for a similar company\. Nothing was saved\..*Reference: abcd1234/);
    expect((await updateCompany({}, opened({ ...vendor, id: VENDOR }))).error).toMatch(/Nothing was saved/);
    expect(db.tables.companies).toMatchObject([{ name: "TechStaff" }]);
  });
  it("asks when renaming, only about what changed", async () => {
    found = [match({ id: ID, name: "Tech Staff" })];
    await updateCompany({}, opened({ id: VENDOR, name: "TechStaff", kind: "vendor", location: "Plano" }));
    expect(rpc).not.toHaveBeenCalled();
    expect((await updateCompany({}, opened({ id: VENDOR, name: "TechStaff", kind: "vendor", website: "https://x.invalid" }))).similar).toHaveLength(1);
    expect(rpc).toHaveBeenLastCalledWith("similar_companies", { p_name: "", p_website: "https://x.invalid", p_except: VENDOR });
    expect((await updateCompany({}, opened({ ...vendor, id: VENDOR }))).similar).toHaveLength(1);
    expect(rpc).toHaveBeenLastCalledWith("similar_companies", { p_name: "Tech Staff, Inc.", p_website: null, p_except: VENDOR });
    expect(db.tables.companies).toMatchObject([{ name: "TechStaff", location: "Plano" }]);
    expect(await updateCompany({}, opened({ ...vendor, id: VENDOR, $allowDuplicate: "1" }))).toEqual({ ok: true });
  });
  it("does not overwrite what was saved elsewhere, and shows the newer text beside what was typed", async () => {
    Object.assign(db.tables.companies![0]!, { notes: "Old", phone: "1", updated_at: "a" });
    const page = opened({ id: VENDOR, name: "TechStaff", kind: "vendor", notes: "Mine", phone: "1", location: "Plano" });
    Object.assign(db.tables.companies![0]!, { notes: "Newer", phone: "2", updated_at: "b" });
    expect(await updateCompany({}, page)).toEqual({
      error: "Nothing was saved. Changed elsewhere after you opened this form: Notes and Phone. Check the form, then save again.",
      newer: [{ label: "Notes", value: "Newer" }],
      seen: { notes: expect.stringMatching(/^[0-9a-f]{16}$/), phone: expect.stringMatching(/^[0-9a-f]{16}$/) },
    });
    expect(db.tables.companies![0]).toMatchObject({ notes: "Newer", phone: "2" });
    expect(db.tables.companies![0]).not.toHaveProperty("location");
  });
  it("asks about a change elsewhere before it asks about a similar company", async () => {
    found = [match({ id: ID })];
    const page = opened({ ...vendor, id: VENDOR });
    db.tables.companies![0]!.name = "Renamed elsewhere";
    expect((await updateCompany({}, page)).error).toMatch(/^Nothing was saved\. Changed elsewhere .*: Name\./);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("sees a save at the same moment, and lets one pass that is about something else", async () => {
    const row = db.tables.companies![0]!;
    const edit = () => updateCompany({}, opened({ id: VENDOR, name: "TechStaff", kind: "vendor", location: "Plano" }));
    db.meanwhile = () => Object.assign(row, { location: "Austin", updated_at: "b" });
    expect((await edit()).error).toMatch(/: Location\. Check the form, then save again\./);
    db.meanwhile = () => Object.assign(row, { archived_at: SENT_AT, updated_at: "c" });
    expect(await edit()).toEqual({ ok: true });
    expect(row).toMatchObject({ location: "Plano", archived_at: SENT_AT });
  });
  it("saves nothing from a page that does not say what it showed", async () => {
    for (const $seen of ["", "x", "[]", "{}"]) expect((await updateCompany({}, form({ ...vendor, id: VENDOR, $seen }))).error).toMatch(/^Nothing was saved\..*reload the page/);
    expect(db.tables.companies).toMatchObject([{ name: "TechStaff" }]);
  });
  it("is archived, and brought back from the question", async () => {
    await archiveCompany({}, form({ id: VENDOR, $archive: "1" }));
    expect(db.tables.companies![0]!.archived_at).toMatch(/^\d{4}-/);
    await expect(createCompany({}, form({ ...vendor, $bringBack: VENDOR }))).rejects.toThrow(`redirect /app/companies/${VENDOR}`);
    expect(db.tables.companies![0]!.archived_at).toBeNull();
    db.refuse = (table, change) => (table === "companies" && change === "update" ? "57014" : null);
    expect((await archiveCompany({}, form({ id: VENDOR, $archive: "1" }))).error).toBe("Nothing was changed. Please try again. Reference: abcd1234");
  });
});
