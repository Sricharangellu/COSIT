import { describe, expect, it } from "vitest";
import type { SubmissionStatus } from "./domain";
import { ACTIVE_STATUSES, duplicateReasonSchema, isActive, routeNames, sameRoute, submissionMarks } from "./submission-rules";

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
