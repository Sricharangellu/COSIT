import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { requireUser } from "@/lib/auth";
import { ID, SEEN_AT, db, form, startEachTest, submission } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "America/Chicago" }));
const { addInterview, updateInterview } = await import("./interview-actions");

startEachTest();
const INTERVIEW = "8f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const interviews = () => db.tables.interviews!;
beforeEach(() => {
  db.tables.interviews = [];
  submission().status = "submitted";
});

describe("addInterview", () => {
  const add = (more: Record<string, string> = {}) => addInterview({}, form({ submission_id: ID, starts_at: "2027-01-05T14:30", kind: "video", interviewer: "Dana", round: "", notes: "Bring examples", ...more }));
  /** As the database does, after an interview was added. */
  const advance = () => {
    db.refuse = (table, change) => {
      if (table === "submissions" && change === "read" && interviews().length && submission().status !== "offer") submission().status = "interviewing";
      return null;
    };
  };

  it("saves the time in the person's zone, for the person", async () => {
    advance();
    expect((await add()).ok).toBe(true);
    expect(interviews()).toEqual([expect.objectContaining({ submission_id: ID, user_id: "u1", starts_at: "2027-01-05T20:30:00.000Z", kind: "video", interviewer: "Dana", round: null, notes: "Bring examples" })]);
    expect(interviews()[0]).not.toHaveProperty("status"); // the database starts it as scheduled
  });
  it("says that the status moved, but only when it did", async () => {
    // The message leaves out the year when the date falls in the current year, so "today" is fixed in 2026 to keep "2027" in it.
    vi.useFakeTimers({ now: new Date("2026-12-20T18:00:00Z"), toFake: ["Date"] });
    onTestFinished(() => { vi.useRealTimers(); });
    advance();
    expect((await add()).message).toMatch(/^Interview added for Jan 5, 2027, 2:30\sPM CST\. The status is now Interview\.$/);
    expect((await add()).message).toMatch(/2:30\sPM CST\.$/);
    submission().status = "offer";
    expect((await add()).message).toMatch(/2:30\sPM CST\.$/);
  });
  it("uses the zone that the form showed", async () => {
    await add({ $time_zone: "Asia/Kolkata" });
    await add({ $time_zone: "Nowhere/None" });
    expect(interviews().map((i) => i.starts_at)).toEqual(["2027-01-05T09:00:00.000Z", "2027-01-05T20:30:00.000Z"]);
  });
  it.each([["", "Date and time is required"], ["2027-03-14T02:30", "This time does not exist: the clocks go forward then. Choose another time."], ["soon", "Enter a valid date and time"]])("refuses the time %j at its field", async (starts_at, message) => {
    expect((await add({ starts_at })).fieldErrors).toEqual({ starts_at: message });
    expect(interviews()).toEqual([]);
  });
  it.each(["prospect", "accepted", "rejected", "withdrawn"])("refuses a submission that is %s, and says what to do", async (status) => {
    submission().status = status;
    expect((await add()).error).toMatch(/^Nothing was saved\. .*(Set its status to Submitted|Change its status) first\.$/);
    expect(interviews()).toEqual([]);
  });
  it("explains it too when the status changed at the same moment", async () => {
    db.refuse = (table, change) => {
      if (table !== "interviews" || change !== "insert") return null;
      submission().status = "withdrawn";
      return "P0001";
    };
    expect((await add()).error).toMatch(/^Nothing was saved\. This submission is closed \(Withdrawn\)/);
  });
  it("gives one answer for a submission that is gone or belongs to someone else", async () => {
    db.tables.submissions = [];
    expect((await add()).error).toBe("That no longer exists. Refresh the page.");
  });
  it("says that nothing was saved when the save or the check before it fails", async () => {
    for (const failing of ["interviews", "submissions"]) {
      db.refuse = (table) => (table === failing ? "57014" : null);
      expect((await add()).error).toBe("Nothing was saved. Please try again. Reference: abcd1234");
    }
  });
  it("is still saved when only the look at the new status fails", async () => {
    db.refuse = (table, change) => (table === "submissions" && change === "read" && interviews().length ? "57014" : null);
    expect(await add()).toMatchObject({ ok: true });
  });
});

describe("updateInterview", () => {
  const saved = () => interviews()[0]!;
  const change = (more: Record<string, string> = {}) =>
    updateInterview({}, form({ id: INTERVIEW, $version: SEEN_AT, starts_at: "2027-11-07T01:30", status: "scheduled", kind: "phone", interviewer: "", round: "", notes: "", ...more }));
  beforeEach(() => {
    // In the second of two equal hours: 1:30 AM CST.
    db.tables.interviews = [{ id: INTERVIEW, submission_id: ID, starts_at: "2027-11-07T07:30:00+00:00", status: "scheduled", updated_at: SEEN_AT }];
    submission().status = "interviewing";
  });

  it.each(["completed", "cancelled", "no_show"])("records %s, without moving the time or the submission", async (status) => {
    expect(await change({ status })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ status, starts_at: "2027-11-07T07:30:00+00:00" });
    expect(submission().status).toBe("interviewing");
  });
  it("moves it", async () => {
    expect(await change({ starts_at: "2027-07-05T09:00", notes: "Moved by them" })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ starts_at: "2027-07-05T14:00:00.000Z", notes: "Moved by them", status: "scheduled" });
  });
  it("saves nothing from an old form", async () => {
    saved().updated_at = "2026-01-01T10:00:00.123457+00:00";
    expect((await change({ status: "cancelled" })).error).toBe("Nothing was saved: this interview changed after you opened this form. Check the form, then save again.");
    expect(saved().status).toBe("scheduled");
  });
  it("saves nothing when another tab saves at the same moment", async () => {
    db.meanwhile = () => Object.assign(saved(), { status: "completed", updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect((await change({ status: "cancelled" })).error).toMatch(/^Nothing was saved: this interview changed/);
    expect(saved().status).toBe("completed");
  });
  it("refuses a result that does not exist and an interview that is gone", async () => {
    expect((await change({ status: "won" })).fieldErrors).toEqual({ status: "Choose a result" });
    db.tables.interviews = [];
    expect((await change()).error).toBe("That no longer exists. Refresh the page.");
  });
  it("says it when the save fails", async () => {
    db.refuse = (_, how) => (how === "update" ? "57014" : null);
    expect((await change({ status: "completed" })).error).toBe("Nothing was saved. Please try again. Reference: abcd1234");
  });
});

it.each([addInterview, updateInterview])("does nothing without a signed-in person", async (action) => {
  vi.mocked(requireUser).mockRejectedValue(new Error("redirect /login"));
  await expect(action({}, form({ id: INTERVIEW, submission_id: ID }))).rejects.toThrow("redirect /login");
  expect(interviews()).toEqual([]);
});
