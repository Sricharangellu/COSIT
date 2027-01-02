import { describe, expect, it } from "vitest";
import type { RtrStatus, SubmissionStatus } from "./domain";
import { ACTIVE_STATUSES, backTo, duplicateReasonSchema, firstOnRoute, isActive, routeNames, rtrQuestion, sameRoute, submissionHref, submissionMark, submissionMarks } from "./submission-rules";

const row = (id: string, status: SubmissionStatus, day: number, vendor_id: string | null = "a", duplicate_reason: string | null = null) => ({
  id, status, vendor_id, duplicate_reason, created_at: `2026-01-0${day}T10:00:00+00:00`,
});

describe("isActive", () => {
  it("counts every status except Rejected and Withdrawn, also Accepted", () => {
    expect(ACTIVE_STATUSES).toEqual(["prospect", "submitted", "screening", "interviewing", "offer", "accepted"]);
    expect(isActive({ status: "accepted" })).toBe(true);
    expect(isActive({ status: "withdrawn" })).toBe(false);
  });
});

describe("sameRoute", () => {
  it("finds the newest active one, also when a closed one is newer", () => {
    const rows = [row("old", "submitted", 1), row("newer", "prospect", 2), row("closed", "rejected", 3)];
    expect(sameRoute(rows, { vendor_id: "a" })).toEqual({ kind: "active", row: rows[1] });
  });
  it("finds the newest closed one when none is active", () => {
    const rows = [row("newest", "withdrawn", 3), row("old", "rejected", 1)];
    expect(sameRoute(rows, { vendor_id: "a" })).toEqual({ kind: "closed", row: rows[0] });
  });
  it("ignores other vendors and the submission itself", () => {
    expect(sameRoute([row("b", "submitted", 1, "b"), row("me", "submitted", 2)], { id: "me", vendor_id: "a" })).toBeNull();
  });
  it("counts direct applications as one route of their own", () => {
    const rows = [row("vendor", "submitted", 1), row("direct", "submitted", 1, null)];
    expect(sameRoute(rows, { vendor_id: null })?.row.id).toBe("direct");
  });
});

describe("duplicateReasonSchema", () => {
  const error = (text: string) => duplicateReasonSchema.safeParse(text).error?.issues[0]?.message;
  it("wants 3 to 500 characters, without the spaces around them", () => {
    expect(error("")).toBe("Write a reason, or cancel.");
    expect(error("   ")).toBe("Write a reason, or cancel.");
    expect(error(" ab ")).toBe("Write at least 3 characters");
    expect(error("x".repeat(501))).toBe("Must be 500 characters or fewer");
    expect(duplicateReasonSchema.parse(` ${"x".repeat(500)} `)).toHaveLength(500);
  });
});

describe("submissionMarks", () => {
  it("numbers the later ones of a route in the order they were added, and says which are exceptions", () => {
    const rows = [row("third", "submitted", 3), row("first", "withdrawn", 1), row("second", "submitted", 2, "a", "New team"), row("other", "submitted", 4, "b"), row("direct", "submitted", 5, null)];
    expect(Object.fromEntries(submissionMarks(rows))).toEqual({ second: "Exception: 2nd submission", third: "3rd submission" });
  });
  it("still marks an exception whose original was removed", () => {
    expect(submissionMarks([row("left", "submitted", 1, "a", "New team")]).get("left")).toBe("Exception");
  });
  it("writes the numbers as people do", () => {
    const rows = Array.from({ length: 23 }, (_, i) => ({ ...row(`s${i + 1}`, "withdrawn", 1), created_at: `2026-01-${String(i + 1).padStart(2, "0")}T10:00:00+00:00` }));
    const marks = submissionMarks(rows);
    expect([4, 11, 12, 13, 21, 22, 23].map((n) => marks.get(`s${n}`))).toEqual(["4th", "11th", "12th", "13th", "21st", "22nd", "23rd"].map((n) => `${n} submission`));
  });
});

describe("routeNames", () => {
  const named = (id: string, vendor_id: string | null, name?: string) => ({ ...row(id, "submitted", 1, vendor_id), vendor: name ? { name } : null });
  it("names every vendor once, however often it was used, and two vendors with one name twice", () => {
    expect(routeNames([named("1", "a", "Apex"), named("2", "b", "Best"), named("3", "a", "Apex"), named("4", null), named("5", null), named("6", "c", "Apex")], "direct")).toEqual(["Apex", "Best", "direct", "Apex"]);
  });
});

describe("firstOnRoute", () => {
  const s = (id: string, day: number, vendor: string | null = "a", of: string | null = null) => ({ ...row(id, "submitted", day, vendor), duplicate_of: of });
  it("finds the oldest one through the same vendor, also from the third", () => {
    const rows = [s("third", 3, "a", "second"), s("second", 2, "a", "first"), s("first", 1), s("other", 0, "b")];
    expect(firstOnRoute(rows, rows[0]!)?.id).toBe("first");
    expect(firstOnRoute(rows, rows[2]!)).toBeNull();
  });
  it("without a vendor it follows only what was recorded: it may be a direct application or one whose vendor was deleted", () => {
    const rows = [s("direct", 1, null), s("exception", 3, null, "original"), s("original", 2, null)];
    expect(firstOnRoute(rows, rows[1]!)?.id).toBe("original");
    expect(firstOnRoute(rows, rows[2]!)).toBeNull();
  });
});

describe("the page of a submission", () => {
  const id = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  it("has an address, with the list to go back to", () => {
    expect(submissionHref({ id })).toBe(`/app/submissions/${id}`);
    const href = submissionHref({ id }, "/app/submissions?stage=interview&q=a%26b");
    expect(new URL(href, "http://x").searchParams.get("from")).toBe("/app/submissions?stage=interview&q=a%26b");
  });
  it("goes back only to a list of COSIT", () => {
    expect(backTo("/app/submissions?stage=interview")).toEqual({ href: "/app/submissions?stage=interview", label: "Submissions" });
    expect(backTo("/app/pipeline")).toEqual({ href: "/app/pipeline", label: "Pipeline" });
    expect(backTo("/app")).toEqual({ href: "/app", label: "Dashboard" });
    expect(backTo(`/app/companies/${id}`)).toEqual({ href: `/app/companies/${id}`, label: "Vendor" });
    expect(["?kind=vendor", "?view=all&kind=in:vendor&sort=name", "?view=all", "?kind=in:vendor,client"].map((q) => backTo(`/app/companies${q}`)?.label)).toEqual(["Vendors", "Vendors", "Companies", "Companies"]);
    for (const bad of [undefined, "", ["/app", "/app"], "https://evil.test", "//evil.test", "/app/../w/1", "/app\\evil", "javascript:alert(1)", "/app/export", "/application", "/app/companies/x", `/app/tasks/${id}`, `/app?${"x".repeat(5000)}`])
      expect(backTo(bad), String(bad).slice(0, 40)).toBeNull();
  });
});

it("submissionMark says the same for a row that knows its number", () => {
  expect([submissionMark(1, false), submissionMark(null, false), submissionMark(2, false), submissionMark(3, true), submissionMark(1, true)]).toEqual([null, null, "2nd submission", "Exception: 3rd submission", "Exception"]);
});

describe("rtrQuestion", () => {
  const today = "2027-01-02";
  const s = (more: object = {}) => ({ id: "x", status: "prospect" as SubmissionStatus, vendor_id: "b" as string | null, rtr: "not_requested" as RtrStatus, rtr_expires_on: null as string | null, vendor: { name: "Best" }, ...more });
  const apex = s({ id: "a", vendor_id: "a", vendor: { name: "Apex" }, rtr: "signed" });
  const ask = (next: object, before: object | undefined = {}, others: object = {}) => rtrQuestion([{ ...apex, ...others }, s()], s(next), before && s(before), today, (d) => d);
  it("asks when a vendor comes a step further", () => {
    for (const [next, before] of [[{ rtr: "pending" }], [{ rtr: "signed" }], [{ rtr: "signed" }, { rtr: "pending" }], [{ status: "submitted" }], [{ rtr: "signed", vendor_id: "c" }, { rtr: "signed" }], [{ rtr: "signed" }, { rtr: "signed", status: "withdrawn" }], [{ rtr: "signed", rtr_expires_on: "2027-05-01" }, { rtr: "signed", rtr_expires_on: "2027-01-01" }], [{ status: "submitted", vendor_id: null }, { vendor_id: null }]] as [object, object?][])
      expect(ask(next, before), JSON.stringify([next, before])).not.toBeNull();
    expect(rtrQuestion([apex], s({ rtr: "pending" }), undefined, today, (d) => d)).toHaveLength(2);
  });
  it("does not ask when it stays, goes back, ends, or no vendor is meant", () => {
    for (const [next, before] of [[{}], [{ rtr: "declined" }], [{ rtr: "signed" }, { rtr: "signed" }], [{ rtr: "pending" }, { rtr: "signed" }], [{ rtr: "signed", status: "withdrawn" }], [{ rtr: "signed", vendor_id: null }], [{ rtr: "signed", rtr_expires_on: "2027-01-01" }], [{ status: "interviewing" }, { status: "submitted" }]] as [object, object?][])
      expect(ask(next, before), JSON.stringify([next, before])).toBeNull();
  });
  it("counts the last day of an RTR, one that was sent without any, and a direct application", () => {
    const signs = { rtr: "signed" };
    expect(ask(signs, {}, { rtr_expires_on: today })![0]).toBe("Apex has your signed right to represent (RTR) for this job until 2027-01-02.");
    expect(ask(signs, {}, { rtr_expires_on: "2027-01-01" })).toBeNull();
    expect(ask(signs, {}, { rtr: "not_requested", status: "submitted" })![0]).toBe("Apex already sent you to this job.");
    expect(ask(signs, {}, { rtr: "not_requested", status: "submitted", vendor_id: null, vendor: null })![0]).toBe("You already applied directly to this job.");
    for (const none of [{ rtr: "pending" }, { status: "rejected" }, { status: "withdrawn" }, { vendor_id: "b" }]) expect(ask(signs, {}, none), JSON.stringify(none)).toBeNull();
    expect(ask({ status: "submitted" }, {}, { status: "submitted" })).toBeNull(); // that is the older question
  });
  it("keeps one line for each vendor, whatever the name holds, and another reason for each step", () => {
    expect(ask({ rtr: "pending" }, {}, { vendor: { name: "Apex\n  Staffing" } })![0]).toMatch(/^Apex Staffing has/);
    expect(new Set([{ rtr: "pending" }, { rtr: "signed" }, { status: "submitted" }].map((n) => ask(n)!.at(-1))).size).toBe(3);
  });
});
