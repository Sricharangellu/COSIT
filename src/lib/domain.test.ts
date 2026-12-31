import { localToIso } from "./timezone";
import { describe, expect, it } from "vitest";
import {
  containsText,
  findDuplicateSubmissions,
  formatRate,
  furthestSubmission,
  needsFollowUp,
  pipelineStats,
  taskState,
  wouldDuplicate,
  type SubmissionStatus,
} from "./domain";

const sub = (id: string, status: SubmissionStatus, vendor_id: string | null = id) => ({ id, status, vendor_id });

describe("findDuplicateSubmissions", () => {
  it("flags a job sent to the client by two vendors", () => {
    const subs = [sub("a", "submitted"), sub("b", "interviewing"), sub("c", "prospect")];
    expect(findDuplicateSubmissions(subs).map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("does not flag prospects or closed submissions", () => {
    expect(findDuplicateSubmissions([sub("a", "submitted"), sub("b", "prospect"), sub("c", "rejected"), sub("d", "withdrawn")])).toEqual([]);
  });

  it("counts a direct application as a route to the client", () => {
    expect(findDuplicateSubmissions([sub("a", "submitted"), sub("b", "screening", null)])).toHaveLength(2);
  });

  it("does not flag an exception through the same vendor: the client sees one vendor", () => {
    expect(findDuplicateSubmissions([sub("a", "submitted", "v"), sub("b", "submitted", "v")])).toEqual([]);
    expect(findDuplicateSubmissions([sub("a", "submitted", "v"), sub("b", "submitted", "v"), sub("c", "submitted", "w")])).toHaveLength(3);
  });
});

describe("wouldDuplicate", () => {
  const subs = [sub("a", "submitted"), sub("b", "prospect")];
  it("warns when moving a second vendor into a sent status", () => {
    expect(wouldDuplicate(subs, "b", "submitted")?.id).toBe("a");
  });
  it("is quiet for non-sent statuses and for the same submission", () => {
    expect(wouldDuplicate(subs, "b", "withdrawn")).toBeNull();
    expect(wouldDuplicate(subs, "a", "interviewing")).toBeNull();
  });
});

describe("pipelineStats", () => {
  it("counts the submissions by their current status", () => {
    const stats = pipelineStats([
      { status: "submitted" },
      { status: "rejected" },
      { status: "interviewing" },
      { status: "offer" },
      { status: "prospect" },
      { status: "withdrawn" },
    ]);
    expect(stats.byStatus).toEqual({ prospect: 1, submitted: 1, screening: 0, interviewing: 1, offer: 1, accepted: 0, rejected: 1, withdrawn: 1 });
    expect(stats.active).toBe(4); // excludes rejected and withdrawn
  });

  it("offers no rates: a rejected submission does not say how far it got", () => {
    expect(Object.keys(pipelineStats([{ status: "rejected" }, { status: "accepted" }])).sort()).toEqual(["active", "byStatus", "total"]);
  });
});

describe("furthestSubmission", () => {
  const furthest = (...all: SubmissionStatus[]) => furthestSubmission(all.map((status) => ({ status })))?.status;
  it("prefers the one that got furthest, whatever the order", () => {
    expect(furthest("rejected", "interviewing", "submitted")).toBe("interviewing");
    expect(furthest("submitted", "offer", "withdrawn")).toBe("offer");
    expect(furthest("rejected", "prospect")).toBe("prospect");
  });
  it("shows a closed one only when nothing else is left", () => {
    expect(furthest("withdrawn", "rejected")).toBe("rejected");
    expect(furthest("withdrawn")).toBe("withdrawn");
    expect(furthest()).toBeUndefined();
  });
});

describe("containsText", () => {
  it("searches several columns and takes every character literally", () => {
    expect(containsText(["full_name", "email"], "rita")).toBe('full_name.ilike."%rita%",email.ilike."%rita%"');
    // ilike needs a backslash before _ % and backslash. Inside the quotes, every backslash and " needs one more.
    expect(containsText(["email"], "john_doe@x.com")).toBe(String.raw`email.ilike."%john\\_doe@x.com%"`);
    expect(containsText(["title"], "Doe, John (IT)")).toBe('title.ilike."%Doe, John (IT)%"');
    // PostgREST reads * as "any text" and has no way to escape it, so it stands for exactly one character.
    expect(containsText(["title"], "C*")).toBe('title.ilike."%C_%"');
    expect(containsText(["title"], '5" 100% \\')).toBe(String.raw`title.ilike."%5\" 100\\% \\\\%"`);
  });
});

describe("formatRate", () => {
  it("formats hourly and annual rates", () => {
    expect(formatRate(65, "hourly")).toBe("$65.00/hr");
    expect(formatRate("120000", "annual")).toBe("$120,000/yr");
    expect(formatRate(null)).toBe("—");
  });
});

describe("taskState", () => {
  const now = new Date(2026, 11, 21, 12, 0);
  it("classifies tasks by due date", () => {
    expect(taskState({ due_at: null, completed_at: null }, now)).toBe("someday");
    expect(taskState({ due_at: new Date(2026, 11, 20, 9).toISOString(), completed_at: null }, now)).toBe("overdue");
    expect(taskState({ due_at: new Date(2026, 11, 21, 9).toISOString(), completed_at: null }, now)).toBe("today");
    expect(taskState({ due_at: new Date(2026, 11, 21, 18).toISOString(), completed_at: null }, now)).toBe("today");
    expect(taskState({ due_at: new Date(2026, 11, 25).toISOString(), completed_at: null }, now)).toBe("upcoming");
    expect(taskState({ due_at: null, completed_at: now.toISOString() }, now)).toBe("done");
  });
});

describe("needsFollowUp", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  it("flags contacts never contacted or quiet for 14+ days", () => {
    expect(needsFollowUp(null, now)).toBe(true);
    expect(needsFollowUp("2026-12-01T12:00:00Z", now)).toBe(true);
    expect(needsFollowUp("2026-12-15T12:00:00Z", now)).toBe(false);
  });
});

describe("time zones", () => {
  const zone = "America/Chicago";
  const now = new Date("2026-12-23T02:00:00Z"); // 8 p.m. Dec 22 in Chicago

  it("reads datetime-local input as the user's wall clock", () => {
    expect(localToIso("2026-12-22T23:00", zone)).toBe("2026-12-23T05:00:00.000Z");
    expect(localToIso("2026-07-01T09:00", zone)).toBe("2026-07-01T14:00:00.000Z");
    expect(localToIso("tomorrow-ish", zone)).toBe("tomorrow-ish");
  });

  it("classifies due dates by the user's calendar day", () => {
    const due = (at: string) => taskState({ due_at: localToIso(at, zone), completed_at: null }, now, zone);
    expect(due("2026-12-22T23:00")).toBe("today");
    expect(due("2026-12-22T09:00")).toBe("today");
    expect(due("2026-12-21T23:00")).toBe("overdue");
    expect(due("2026-12-23T00:30")).toBe("upcoming");
  });
});
