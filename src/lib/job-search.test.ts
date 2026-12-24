import { describe, expect, it } from "vitest";
import { addDays, dayStart, doneToday, followUpDay, planDay, reachedStats, weekStart, weeklyTrend, type JobEvent, type WorkItem } from "@/lib/job-search";

const NY = "America/New_York";
let n = 0;
const status = (submission_id: string, old_value: string | null, new_value: string, created_at = "2026-12-22T15:00:00Z") =>
  ({ id: ++n, job_id: "j", submission_id, kind: "status", old_value, new_value, created_at }) as JobEvent;
const stage = (job_id: string, old_value: string | null, new_value: string) =>
  ({ id: ++n, job_id, submission_id: null, kind: "stage", old_value, new_value, created_at: "2026-12-22T15:00:00Z" }) as JobEvent;
const app = (id: string, s: string, submitted_at: string | null = "2026-12-14T15:00:00Z", job_id = "j") =>
  ({ id, job_id, status: s, submitted_at, follow_up_on: null }) as Parameters<typeof followUpDay>[0];
const job = (id: string, s: string, st = "open") => ({ id, stage: s, status: st }) as Parameters<typeof reachedStats>[0][number];

describe("days", () => {
  it("weeks start on Monday, also across a year", () => {
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("a day starts at local midnight, also when the clock changes", () => {
    expect(dayStart("2026-03-08", NY)).toBe("2026-03-08T05:00:00.000Z");
    expect(dayStart("2026-03-09", NY)).toBe("2026-03-09T04:00:00.000Z");
  });
});

describe("reachedStats", () => {
  it("counts an interview that ended in a rejection", () => {
    const s = reachedStats([job("j", "approved")], [app("a", "rejected"), app("b", "submitted")], [status("a", "interviewing", "rejected")]);
    expect(s).toMatchObject({ sent: 2, replies: 1, interviewRate: 0.5, offerRate: 0 });
  });
  it("does not count a step that was set by mistake and set back", () => {
    const events = [status("a", "submitted", "rejected"), status("a", "offer", "submitted"), status("a", "submitted", "offer")];
    expect(reachedStats([], [app("a", "rejected")], events)).toMatchObject({ interviewRate: 0, offerRate: null, replies: 1 });
  });
  it("uses the step before the first closing when a closed application changes again", () => {
    const events = [status("a", "rejected", "withdrawn"), status("a", "offer", "rejected")];
    expect(reachedStats([], [app("a", "withdrawn")], events).offerRate).toBe(1);
  });
  it("counts jobs by stage", () => {
    const jobs = [job("a", "discovered"), job("b", "qualified"), job("c", "approved"), job("d", "skipped"), job("e", "skipped"), job("f", "discovered"), job("g", "approved", "closed")];
    const s = reachedStats(jobs, [app("x", "submitted", undefined, "f")], [stage("e", "qualified", "skipped"), stage("d", "discovered", "skipped")]);
    expect(s).toMatchObject({ discovered: 7, qualified: 5, waiting: 2, sent: 1 });
  });
  it("has no rates without data", () => {
    expect(reachedStats([], [], [])).toEqual({ discovered: 0, qualified: 0, sent: 0, waiting: 0, replies: 0, interviewing: 0, interviewRate: null, offerRate: null });
  });
});

describe("weeklyTrend", () => {
  it("puts late Sunday evening in the week that is ending there", () => {
    const weeks = weeklyTrend([app("a", "submitted", "2026-12-21T04:30:00Z"), app("b", "submitted", "2026-12-21T05:30:00Z")], [], new Date("2026-12-24T12:00:00Z"), NY);
    expect(weeks).toHaveLength(8);
    expect(weeks.slice(-2)).toEqual([{ start: "2026-12-14", sent: 1, interviews: 0 }, { start: "2026-12-21", sent: 1, interviews: 0 }]);
  });
  it("counts each interview once, when it was reached, and leaves out older weeks", () => {
    const events = [status("a", "interviewing", "offer", "2026-12-23T15:00:00Z"), status("a", "submitted", "interviewing", "2026-12-16T15:00:00Z")];
    const weeks = weeklyTrend([app("a", "offer"), app("old", "submitted", "2026-01-05T15:00:00Z")], events, new Date("2026-12-24T12:00:00Z"), NY);
    expect(weeks.map((w) => w.interviews)).toEqual([0, 0, 0, 0, 0, 0, 1, 0]);
    expect(weeks.reduce((s, w) => s + w.sent, 0)).toBe(1);
  });
});

describe("followUpDay", () => {
  it("is some days after sending, in the person's time zone, unless they chose a date", () => {
    const sent = app("a", "submitted", "2026-12-15T03:00:00Z");
    expect(followUpDay(sent, 7, NY)).toBe("2026-12-21");
    expect(followUpDay({ ...sent, follow_up_on: "2026-12-30" }, 7, NY)).toBe("2026-12-30");
  });
  it("is empty once there is news, or nothing was sent", () => {
    expect(followUpDay(app("a", "screening"), 7, NY)).toBeNull();
    expect(followUpDay({ ...app("a", "rejected"), follow_up_on: "2026-12-01" }, 7, NY)).toBeNull();
    expect(followUpDay(app("a", "prospect", null), 7, NY)).toBeNull();
  });
});

describe("planDay", () => {
  const item = (key: string, kind: WorkItem["kind"], overdue = false) => ({ key, kind, overdue }) as WorkItem;
  const keys = (xs: WorkItem[]) => xs.map((x) => x.key).join();
  const items = [item("review", "review"), item("apply", "apply"), item("late", "follow_up", true), item("reply", "reply"), item("approve", "approve")];
  it("lists everything in order without a budget", () => {
    const d = planDay(items, null);
    expect([keys(d.now), d.later, d.minutes]).toEqual(["reply,late,approve,apply,review", [], 45]);
  });
  it("fills the budget exactly", () => {
    const d = planDay(items, 40);
    expect([keys(d.now), keys(d.later), d.minutes]).toEqual(["reply,late,approve,apply", "review", 40]);
  });
  it("lets a shorter item in when a longer one does not fit", () => {
    const d = planDay(items, 25);
    expect([keys(d.now), keys(d.later), d.minutes]).toEqual(["reply,late,approve,review", "apply", 25]);
  });
  it("never hides overdue work", () => {
    const d = planDay([item("a", "follow_up", true), item("b", "follow_up", true), item("c", "reply")], 5);
    expect([keys(d.now), keys(d.later), d.minutes]).toEqual(["a,b", "c", 10]);
  });
  it("copes with nothing to do", () => expect(planDay([], 30)).toEqual({ now: [], later: [], minutes: 0 }));
});

it("doneToday counts each thing once", () => {
  const events = [stage("j", null, "discovered"), stage("j", "discovered", "approved"), status("a", null, "prospect"), status("a", "prospect", "submitted"), status("b", null, "submitted"), status("b", "submitted", "screening"), status("c", "prospect", "withdrawn")];
  expect(doneToday(events, 2, 3)).toEqual({ added: 1, sent: 2, moved: 3, tasksDone: 2, logged: 3 });
});
