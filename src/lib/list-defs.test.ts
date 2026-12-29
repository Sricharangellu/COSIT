import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { listCsv, SUBMISSION_LIST, type SubmissionListRow } from "./list-defs";

const row: SubmissionListRow = {
  id: "1", workspace_id: "w", job_id: "j", vendor_id: null, recruiter_id: null, status: "screening", pipeline_stage: "submitted", rate: 65, rate_unit: "hourly", rtr: "signed", rtr_expires_on: "2027-01-15",
  contacted_at: null, submitted_at: "2026-12-29T03:00:00Z", follow_up_on: null, next_step: null, notes: null, duplicate_of: null, duplicate_reason: null, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z",
  job_title: '=HYPERLINK("x"), Dev', reference_id: null, source_url: null, location: "Austin", work_mode: null, employment_type: "contract", source: null, job_status: "open", end_client_id: null, platform: null, company_name: null,
  vendor_name: null, vendor_relationship: null, recruiter_name: null, recruiter_email: null, recruiter_phone: null, activity_kinds: null, last_activity_at: "2026-12-29T03:00:00Z",
};
const csv = (columns: string[] | null, rows = [row]) => parseCsv(listCsv(SUBMISSION_LIST, { columns }, rows, "America/Chicago"));

describe("the file", () => {
  it("has the columns of the table, with the person's days, and what marks an exception", () => {
    expect(csv(["title", "vendor", "rate", "stage", "rtr", "submitted"], [row, { ...row, rate: null, duplicate_reason: "Asked to" }])).toEqual([
      ["Job title", "Vendor", "Rate", "Status", "RTR", "Submitted", "Exception", "Exception reason"],
      [`'=HYPERLINK("x"), Dev`, "Direct application", "$65.00/hr", "Submitted: screening", "Signed, until 2027-01-15", "2026-12-28", "No", ""],
      [`'=HYPERLINK("x"), Dev`, "Direct application", "", "Submitted: screening", "Signed, until 2027-01-15", "2026-12-28", "Yes", "Asked to"],
    ]);
  });
  it("has the usual columns when none were chosen", () => expect(csv(null)[0]).toHaveLength(12));
});
