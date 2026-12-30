import { describe, expect, it } from "vitest";
import { archiveCompanyQuestion, archiveContactQuestion, contactFilter, contactReasons, count, earlierCompanies, submissionMark } from "./vendors";

const none = { submission_count: 0, open_submission_count: 0, recruiter_count: 0 };

describe("the question before archiving", () => {
  it("says what stays and what is still open", () => {
    expect(archiveCompanyQuestion({ name: "TechStaff", kind: "vendor", submission_count: 5, open_submission_count: 2, recruiter_count: 1 }, 0)).toBe(
      "Archive TechStaff? It leaves the vendor lists and pickers. Its 5 submissions, 1 recruiter and history stay. 2 submissions are still open.",
    );
    expect(archiveCompanyQuestion({ name: "New Co", kind: "vendor", ...none }, 0)).toBe("Archive New Co? It leaves the vendor lists and pickers. Its history stays.");
    expect(archiveCompanyQuestion({ name: "Big Bank", kind: "client", ...none, recruiter_count: 2 }, 1)).toBe("Archive Big Bank? It leaves the company lists and pickers. Its 1 job, 2 contacts and history stay.");
    expect(archiveContactQuestion("Rita", 1, 1)).toBe("Archive Rita? This person leaves the contact lists and pickers. Their 1 submission and history stay. 1 submission is still open.");
    expect(archiveContactQuestion("Rita", 0, 0)).toBe("Archive Rita? This person leaves the contact lists and pickers. Their history stays.");
  });
  it("writes large numbers readably", () => expect(count(1200, "submission")).toBe("1,200 submissions"));
});

describe("a contact that may be the same", () => {
  const saved = { full_name: "Rita  Verma", email: "Rita@TechStaff.invalid", phone: "+1 (555) 010-7150" };
  it("names every reason", () => {
    expect(contactReasons({ full_name: "rita verma ", email: "rita@techstaff.invalid", phone: "555.010.7150" }, saved)).toEqual(["same email", "same phone", "same name"]);
    expect(contactReasons({ full_name: "Rita V", email: null, phone: "555 010 7150" }, saved)).toEqual(["same phone"]);
    expect(contactReasons({ full_name: "Omar", email: null, phone: null }, { ...saved, email: null, phone: null })).toEqual([]);
  });
  it("asks the database for each of them, with every character as typed", () => {
    expect(contactFilter({ full_name: "Doe, J. (IT)", email: "a_b*@x.invalid", phone: "555 0100" })).toBe(
      String.raw`email.imatch."^a_b\\*@x\\.invalid$",phone.imatch."5\\D*5\\D*5\\D*0\\D*1\\D*0\\D*0",full_name.imatch."^\\s*Doe,\\s+J\\.\\s+\\(IT\\)\\s*$"`,
    );
    expect(contactFilter({ email: null, phone: "123" })).toBeNull();
  });
});

describe("where a person worked before", () => {
  const [a, b, c] = ["A", "B", "C"].map((name) => ({ id: name, name }));
  const moved = (company: { id: string; name: string } | null | undefined, day: string, summary = "Rita moved from Old Name to B.") => ({ kind: "note" as const, summary, occurred_at: `${day}T10:00:00Z`, company: company ?? null });
  it("takes the day from the note of the move and the name from the company", () => {
    expect(earlierCompanies("B", [moved(a, "2026-01-02")])).toEqual([{ ...a, until: "2026-01-02T10:00:00Z" }]);
  });
  it("leaves out the present one, other notes and companies that are gone, and keeps the last move", () => {
    expect(earlierCompanies("B", [moved(b, "2026-03-01"), moved(a, "2026-02-01"), moved(a, "2026-01-01"), moved(c, "2026-01-01", "Office moved"), moved(null, "2026-01-01")])).toEqual([{ ...a, until: "2026-02-01T10:00:00Z" }]);
  });
  it("covers a person who left without a new company", () => {
    expect(earlierCompanies(null, [moved(a, "2026-01-02", "Rita no longer works at A.")])).toHaveLength(1);
  });
});

it("marks later submissions and exceptions with the words of the job page", () => {
  expect([submissionMark(1, false), submissionMark(2, false), submissionMark(3, true), submissionMark(1, true), submissionMark(null, false), submissionMark(12, false)]).toEqual([
    null, "2nd submission", "Exception: 3rd submission", "Exception", null, "12th submission",
  ]);
});
