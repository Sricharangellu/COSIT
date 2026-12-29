import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, JOB_LIST_MATCHED, JOB_LIST_PLAIN, LISTS, listCsv, SUBMISSION_LIST } from "./list-defs";
import { parseList, sortOptions, tableColumns } from "./filters";
import type { SubmissionListRow } from "./types";

const row: SubmissionListRow = {
  id: "1", workspace_id: "w", job_id: "j", vendor_id: null, recruiter_id: null, status: "screening", pipeline_stage: "submitted", rate: 65, rate_unit: "hourly", rtr: "signed", rtr_expires_on: "2027-01-15",
  contacted_at: null, submitted_at: "2026-12-29T03:00:00Z", follow_up_on: null, next_step: null, notes: null, duplicate_of: null, duplicate_reason: null, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z",
  job_title: '=HYPERLINK("x"), Dev', reference_id: null, source_url: null, location: "Austin", work_mode: null, employment_type: "contract", source: null, job_status: "open", end_client_id: null, platform: null, company_name: null,
  vendor_name: null, vendor_relationship: null, recruiter_name: null, recruiter_email: null, recruiter_phone: null, activity_kinds: null, last_activity_at: "2026-12-29T03:00:00Z", submission_number: 1,
};
const csv = (columns: string[] | null, rows = [row]) => parseCsv(listCsv(SUBMISSION_LIST, { columns }, rows, "America/Chicago"));

describe("the file", () => {
  it("has the columns of the table, with the person's days, and what marks an exception", () => {
    expect(csv(["title", "vendor", "rate", "stage", "rtr", "submitted"], [row, { ...row, rate: null, duplicate_reason: "Asked to", submission_number: 2 }])).toEqual([
      ["Job title", "Vendor", "Rate", "Status", "RTR", "Submitted", "Submission number", "Exception", "Exception reason"],
      [`'=HYPERLINK("x"), Dev`, "Direct application", "$65.00/hr", "Submitted: screening", "Signed, until 2027-01-15", "2026-12-28", "1", "No", ""],
      [`'=HYPERLINK("x"), Dev`, "Direct application", "", "Submitted: screening", "Signed, until 2027-01-15", "2026-12-28", "2", "Yes", "Asked to"],
    ]);
  });
  it("has the usual columns when none were chosen", () => expect(csv(null)[0]).toHaveLength(13));
});

describe("the lists", () => {
  it("read the flat views, which hold the names and counts", () => {
    expect([SUBMISSION_LIST, JOB_LIST, COMPANY_LIST, CONTACT_LIST].map((d) => d.source)).toEqual(["submission_list", "job_list", "company_list", "contact_list"]);
  });
  it("open with a sorting that exists, and every key is used once", () => {
    for (const [name, def] of Object.entries(LISTS)) {
      expect([name, parseList(def, new URLSearchParams(`sort=${def.defaultSort}`)).ignored]).toEqual([name, []]);
      for (const keys of [def.fields.map((f) => f.key), def.columns.map((c) => c.key)]) expect(new Set(keys).size).toBe(keys.length);
    }
  });
  it("without the job search a job has no stage, and that is said", () => {
    expect(parseList(JOB_LIST_PLAIN, new URLSearchParams("stage=in:approved&status=in:open"))).toMatchObject({ filters: [{ key: "status" }], ignored: ["stage"] });
    expect(parseList(JOB_LIST_PLAIN, new URLSearchParams("sort=-match")).ignored).toEqual(["Sorting"]);
  });
  it("the best match only sorts", () => {
    expect(tableColumns(JOB_LIST_MATCHED).map((c) => c.key)).not.toContain("match");
    expect(listCsv(JOB_LIST_MATCHED, { columns: null }, [], "UTC")).not.toMatch(/match/i);
    expect(sortOptions(JOB_LIST_MATCHED)[0]).toEqual({ value: "-match", label: "Best match" });
  });
  it("say in words how they sort", () => {
    const words = new Map(sortOptions(SUBMISSION_LIST).map((o) => [o.value, o.label]));
    expect(["title", "-title", "-last_activity", "last_activity", "rate", "-rate"].map((k) => words.get(k))).toEqual([
      "Job title, A to Z", "Job title, Z to A", "Last activity, newest first", "Last activity, oldest first", "Rate, lowest first", "Rate, highest first",
    ]);
  });
});
