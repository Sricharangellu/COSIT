import { describe, expect, it } from "vitest";
import { approvalState, canSkipCheck, interviewSchema, newSubmissionSchema, offerSchema, orgJobSchema, submissionChecksSchema, termsSchema } from "./recruiting";

const offer = (rate: string) => offerSchema.safeParse({ rate, rate_unit: "hourly" });

describe("amounts", () => {
  it("stay text, so they are never rounded", () => {
    expect(offer("$1,072.10").data?.rate).toBe("1072.10");
    expect(offer("99999999.99").data?.rate).toBe("99999999.99");
  });
  it("refuses anything that is not a plain amount", () => {
    for (const bad of ["", "72.505", "-5", "1e5", "abc", "999999999"]) expect(offer(bad).success, bad).toBe(false);
  });
  it("may be empty on a submission", () => {
    expect(termsSchema.parse({ rate: "" })).toMatchObject({ rate: null, rate_unit: "hourly", vendor_name: null });
  });
});

describe("approval", () => {
  it("counts only while every check is valid", () => {
    expect(approvalState({ approved_at: "2026-12-01", missing_checks: [] }).label).toBe("Approved");
    expect(approvalState({ approved_at: "2026-12-01", missing_checks: ["Candidate consent"] })).toEqual({ label: "A check expired", tone: "red" });
    expect(approvalState({ approved_at: null, missing_checks: [] }).label).toBe("Ready to approve");
    expect(approvalState({ approved_at: null, missing_checks: ["a", "b"] }).label).toBe("2 of 5 checks open");
  });
  it("never lets consent, work authorization or a C2C employer's authorization be skipped", () => {
    expect(canSkipCheck("consent", "w2")).toBe(false);
    expect(canSkipCheck("work_authorization", "w2")).toBe(false);
    expect(canSkipCheck("employer_authorization", "c2c")).toBe(false);
    expect(canSkipCheck("employer_authorization", "w2")).toBe(true);
    expect(canSkipCheck("transfer", "c2c")).toBe(true);
  });
});

describe("forms", () => {
  it("counts eligibility as confirmed only when the box is ticked", () => {
    expect(submissionChecksSchema.parse({ rtr: "signed", agreed_on: "", note: "" }).eligible).toBe(false);
    expect(submissionChecksSchema.parse({ rtr: "signed", eligible: "yes" }).eligible).toBe(true);
  });
  it("explains what is missing", () => {
    expect(newSubmissionSchema.safeParse({ job_id: "", candidate_id: "" }).error?.issues[0]?.message).toBe("Choose a job");
    expect(interviewSchema.safeParse({ starts_at: "", kind: "video" }).error?.issues[0]?.message).toBe("Choose a date and time");
    expect(orgJobSchema.safeParse({ title: "Dev", employment_type: "contract", openings: "0" }).error?.issues[0]?.message).toBe("Enter at least 1 opening");
  });
  it("reads skills as a sorted list without repeats", () => {
    expect(orgJobSchema.parse({ title: "Dev", employment_type: "contract", openings: "2", skills: "SQL, java,java ," })).toMatchObject({ skills: ["java", "sql"], openings: 2 });
  });
});
