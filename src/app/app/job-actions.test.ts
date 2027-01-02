import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { ID, JOB, OWNER, db, form, from, startEachTest, testDeletingFrom } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
vi.mock("./_components/search-data", async (original) => ({ ...(await original<object>()), loadMe: vi.fn() }));
const { JOB_FORM, seenOf } = await import("@/lib/seen");
const { createJob, deleteJob, updateJob } = await import("./job-actions");

startEachTest();

testDeletingFrom({ table: "jobs", column: "job_id", remove: deleteJob, id: JOB, keeps: ["contact_id", "company_id"] });

describe("entries logged on a submission", () => {
  beforeEach(() => {
    db.tables.activities = [{ id: "contact", company_id: null, contact_id: "c1", job_id: null, submission_id: ID }];
    db.tables.jobs = [{ id: JOB }];
  });

  it("stay with their contact when the job is deleted with its submissions", async () => {
    await expect(deleteJob({}, form({ id: JOB }))).rejects.toThrow("redirect /app/jobs");
    expect(db.tables.activities!.find((a) => a.id === "contact")).toMatchObject({ submission_id: null, job_id: null, contact_id: "c1" });
  });
});

describe("saving a job", () => {
  type Call = { table: string; insert: Record<string, unknown> | Record<string, unknown>[] };
  let inserts: Call[];
  let asked: Record<string, unknown>[];
  let matches: { data: unknown; error: { code: string; message: string } | null };
  const match = (over = {}) => ({ id: OWNER, title: "Data Engineer", company: "Acme", status: "open", score: 90, reasons: ["Same reference ID", "Same company"], ...over });
  const opened = (values: Record<string, string>) => form({ $seen: seenOf(db.tables.jobs![0]!, JOB_FORM), ...values });
  const found = (...list: object[]) => (matches = { data: list, error: null });

  beforeEach(() => {
    [inserts, asked] = [[], []];
    found();
    db.tables.jobs = [
      { id: JOB, title: "Developer", end_client_id: null, source_url: null, reference_id: null, description: "One\nTwo", more_links: [] },
      { id: OWNER, title: "Data Engineer", location: "Austin, TX", reference_id: "JR-1042", source_url: "https://a.test/1", more_links: [], submissions: [{ status: "interviewing", pipeline_stage: "interview", vendor: { name: "Vendor A" } }, { status: "prospect", pipeline_stage: "rtr_signed", vendor: null }] },
    ];
    db.tables.companies = [{ id: ID, name: "Example Labs, Inc.", kind: "client" }];
    const table = (name: string) => {
      const done = (insert: Call["insert"]) => {
        inserts.push({ table: name, insert });
        const rows = [insert].flat().map((r, i) => ({ ...r, id: `new-${i}` }));
        const result = { data: rows, error: null };
        return { select: () => ({ ...result, single: async () => ({ data: rows[0], error: null }) }) };
      };
      const query = from(name) as unknown as Record<string, unknown>;
      return Object.assign(query, {
        insert: done,
        order: () => query,
        neq: () => query,
        range: () => query,
      });
    };
    const rpc = async (name: string, args: Record<string, unknown>) => (asked.push({ name, ...args }), matches);
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from: table, rpc }, user: { id: "u1" } } as never);
  });
  const save = (values: Record<string, string>) => createJob({}, form(values));
  const jobs = () => inserts.filter((i) => i.table === "jobs").map((i) => i.insert as Record<string, unknown>);

  for (const on of [true, false])
    it(`needs only a title, and stores what the form says and nothing it read itself, with the job search ${on ? "on" : "off"}`, async () => {
      vi.mocked(jobSearchEnabled).mockReturnValue(on);
      await expect(save({ title: "Developer" })).rejects.toThrow("redirect /app/jobs/new-0?created=1");
      await expect(save({ title: "Developer", description: "Requirements\n5+ years of experience with Python", skills: "", preferred_skills: "COBOL, Go", min_years: "", pay_note: "", reference_id: "" })).rejects.toThrow("redirect");
      expect(jobs()[0]).toMatchObject({ title: "Developer", employment_type: null, end_client_id: null, source_url: null });
      expect(jobs()[0]).not.toHaveProperty("skills");
      expect(jobs()[1]).toMatchObject({ skills: [], preferred_skills: ["COBOL", "Go"], min_years: null, pay_note: null, reference_id: null });
    });

  it("uses the company that is there, and adds one that is new", async () => {
    await expect(save({ title: "Developer", company_name: "example labs" })).rejects.toThrow("redirect");
    expect(jobs()[0]).toMatchObject({ end_client_id: ID });
    expect(inserts.some((i) => i.table === "companies")).toBe(false);
    await expect(save({ title: "Developer", company_name: "New Co", employment_type: "contract" })).rejects.toThrow("redirect");
    expect(inserts.find((i) => i.table === "companies")!.insert).toEqual([{ user_id: "u1", name: "New Co", kind: "client" }]);
    expect(jobs()[1]).toMatchObject({ end_client_id: "new-0" });
  });

  it("asks about similar jobs, with reasons, status and submissions, before anything is saved", async () => {
    found(match(), match({ id: JOB, company: null, status: "closed", score: 55, reasons: ["Same link"] }));
    const state = await save({ title: "Data Engineer", company_name: "New Co", source_url: "https://b.test/1", reference_id: "jr 1042", location: "Dallas, TX" });
    expect(asked[0]).toMatchObject({ name: "match_jobs", p_link: "https://b.test/1", p_reference: "jr 1042", p_title: "Data Engineer", p_company: "New Co", p_except: null });
    expect(inserts).toEqual([]);
    expect(state.fieldErrors).toHaveProperty("similar");
    expect(state.similar).toEqual([
      {
        href: `/app/jobs/${OWNER}`, label: "Data Engineer · Acme · Open", reasons: ["same reference ID (JR-1042)", "same company"], differs: "Different location: Austin, TX",
        lines: ["Vendor A: Interview", "Direct application: RTR signed"], strong: true, addLinkTo: OWNER,
      },
      { href: `/app/jobs/${JOB}`, label: "Data Engineer · Closed", reasons: ["same link"], differs: undefined, lines: [], strong: false, addLinkTo: undefined },
    ]);
    await expect(save({ title: "Data Engineer", $allowDuplicate: "1" })).rejects.toThrow("redirect /app/jobs/new-0");
  });

  it("keeps the link at the job that is there, when the person says it is the same", async () => {
    await expect(save({ title: "Data Engineer", source_url: "https://b.test/1", $addLinkTo: OWNER })).rejects.toThrow(`redirect /app/jobs/${OWNER}`);
    expect(db.tables.jobs![1]).toMatchObject({ source_url: "https://a.test/1", more_links: ["https://b.test/1"] });
    expect(inserts).toEqual([]);
  });

  it("saves nothing when the check fails", async () => {
    matches = { data: null, error: { code: "57014", message: "timeout" } };
    const failed = "We couldn't check for similar jobs. Nothing was saved. Try again. Reference: abcd1234";
    expect(await save({ title: "Data Engineer", company_name: "New Co" })).toEqual({ error: failed });
    expect(await updateJob({}, opened({ id: JOB, title: "Data Engineer", employment_type: "" }))).toEqual({ error: failed });
    expect(inserts).toEqual([]);
    expect(db.tables.jobs![0]!.title).toBe("Developer");
  });

  it("asks when an edit makes the job like another one, and not when nothing that is compared changed", async () => {
    found(match());
    const edit = (values: Record<string, string>) => updateJob({}, opened({ id: JOB, title: "Developer", employment_type: "", description: "One\r\nTwo", ...values }));
    expect(await edit({ location: "Dallas" })).toEqual({ ok: true });
    expect(asked).toEqual([]);
    const state = await edit({ title: "Data Engineer", end_client_id: ID });
    expect(asked[0]).toMatchObject({ p_except: JOB, p_company: "Example Labs, Inc." });
    expect(state.similar![0]!.addLinkTo).toBeUndefined();
    expect(db.tables.jobs![0]!.title).toBe("Developer");
    expect(await edit({ title: "Data Engineer", $allowDuplicate: "1" })).toEqual({ ok: true });
    expect(db.tables.jobs![0]!.title).toBe("Data Engineer");
  });

  it("does not overwrite what was saved elsewhere, and ignores what this form does not write", async () => {
    Object.assign(db.tables.jobs![0]!, { skills: ["SQL"] });
    const values = { id: JOB, title: "Developer", employment_type: "", description: "Mine" };
    const page = opened(values);
    Object.assign(db.tables.jobs![0]!, { skills: ["SQL", "Rust"], description: "Newer" });
    expect(await updateJob({}, page)).toMatchObject({ error: expect.stringMatching(/opened this form: Description\. /), unsaved: [{ label: "Description", value: "Mine" }] });
    expect(db.tables.jobs![0]!.description).toBe("Newer");
  });

  it("does not clear what the edit form does not show", async () => {
    Object.assign(db.tables.jobs![0]!, { skills: ["SQL"], reference_id: "R-1", employment_type: "contract" });
    expect(await updateJob({}, opened({ id: JOB, title: "Developer 2", employment_type: "contract" }))).toEqual({ ok: true });
    expect(db.tables.jobs![0]).toMatchObject({ title: "Developer 2", skills: ["SQL"], reference_id: "R-1" });
  });
});
