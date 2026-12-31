import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, JOB, db, form, startEachTest, testDeletingFrom } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
vi.mock("./_components/search-data", () => ({ loadMe: vi.fn() }));
const { deleteJob } = await import("./job-actions");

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
