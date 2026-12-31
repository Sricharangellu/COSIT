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
const { deleteCompany } = await import("./company-actions");

startEachTest();

describe("deleteCompany", () => {
  const remove = () => deleteCompany({}, form({ id: VENDOR }));

  it("refuses while a submission was sent through it, and says what to do", async () => {
    submission().submitted_at = SENT_AT;
    expect((await remove()).error).toMatch(/^Nothing was deleted\. You were sent to a job through this company.*Keep it.*change the vendor of that submission first/);
    expect(db.tables.companies).toHaveLength(1);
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
