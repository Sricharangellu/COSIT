import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { COMPANY_LIST, CONTACT_LIST, JOB_LIST, JOB_LIST_MATCHED, JOB_LIST_PLAIN, LISTS, listCsv, SUBMISSION_LIST } from "./list-defs";
import { parseList, sortOptions, tableColumns, type ListDef } from "./filters";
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
  // A wrong column still gives a list, only with the wrong records. So each is written down here a second time.
  const JOB_DETAILS = "company:company_name reference:reference_id link:source_url location:location work_mode:work_mode type:employment_type";
  it.each([
    ["submissions", SUBMISSION_LIST,
      `title:job_title ${JOB_DETAILS} vendor:vendor_id relationship:vendor_relationship recruiter:recruiter_id recruiter_name:recruiter_name recruiter_email:recruiter_email recruiter_phone:recruiter_phone stage:pipeline_stage rate:rate rate_unit:rate_unit exception:duplicate_reason rtr:rtr rtr_expires:rtr_expires_on added:created_at submitted:submitted_at follow_up:follow_up_on last_activity:last_activity_at activity:activity_kinds source:source platform:platform`,
      "title:job_title company:company_name vendor:vendor_name recruiter:recruiter_name rate:rate stage:status,rtr,pipeline_stage rtr:rtr,rtr_expires_on submitted:submitted_at follow_up:follow_up_on last_activity:last_activity_at location:location work_mode:work_mode type:employment_type reference:reference_id source:source next_step:next_step added:created_at"],
    ["companies", COMPANY_LIST,
      "name:name kind:kind relationship:relationship location:location show:archived_at last_activity:last_activity_at added:created_at",
      "name:name kind:kind relationship:relationship recruiters:recruiter_count submissions:submission_count open:open_submission_count last_activity:last_activity_at location:location email:email added:created_at"],
    ["contacts", CONTACT_LIST,
      "who:company_kind show:archived_at name:full_name email:email phone:phone company:company_id last_contact:last_contacted_at last_activity:last_activity_at added:created_at",
      "name:full_name company:company_name title:title email:email submissions:submission_count last_contact:last_contacted_at last_activity:last_activity_at added:created_at"],
    ["jobs", JOB_LIST,
      `title:title ${JOB_DETAILS} status:status stage:stage has_submissions:submission_count added:created_at posted:posted_on source:source platform:platform`,
      "title:title company:company_name status:status stage:stage submissions:submission_count sent:sent_count location:location work_mode:work_mode type:employment_type reference:reference_id source:source posted:posted_on added:created_at"],
  ] as [string, ListDef, string, string][])("%s filter and sort by the right columns", (_, def, fields, sorts) => {
    expect(def.fields.map((f) => `${f.key}:${f.column}`)).toEqual(fields.split(" "));
    expect(def.columns.filter((c) => c.sort).map((c) => `${c.key}:${c.sort!.join(",")}`)).toEqual(sorts.split(" "));
  });
  it("nothing is expired or overdue once a submission is over", () => {
    const late = SUBMISSION_LIST.fields.flatMap((f) => (f.late ? [[f.key, f.late.word, f.late.column, f.late.over]] : []));
    const over = ["hired", "rejected", "withdrawn"];
    expect(late).toEqual([["rtr_expires", "Expired", "pipeline_stage", over], ["follow_up", "Overdue", "pipeline_stage", over]]);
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
