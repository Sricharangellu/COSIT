import { describe, expect, it } from "vitest";
import { SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/domain";
import { addDays, dayStart, doneToday, furthestStep, followUpDay, planDay, reachedStats, sentDates, weekStart, weeklyTrend, type JobEvent, type WorkItem } from "@/lib/job-search";

const NY = "America/New_York";
let n = 0;
const status = (submission_id: string, old_value: string | null, new_value: string, created_at = "2026-12-22T15:00:00Z") =>
  ({ id: ++n, job_id: "j", submission_id, kind: "status", old_value, new_value, created_at }) as JobEvent;
const stage = (job_id: string, old_value: string | null, new_value: string) =>
  ({ id: ++n, job_id, submission_id: null, kind: "stage", old_value, new_value, created_at: "2026-12-22T15:00:00Z" }) as JobEvent;
/** The kinds of 20261230000000 and 20261230100000. They belong to the timeline and must not change any number. */
const others = (submission_id: string, created_at = "2026-12-22T15:00:00Z") =>
  [
    ["rate", "60.00 hourly", "65.00 hourly"],
    ["rtr", "pending", "signed"],
    ["rtr_expiry", "2026-12-30", "2027-01-30"],
    ["sent_on", "2026-12-20T15:00:00Z", "2026-12-21T15:00:00Z"],
    ["contacted", "yes", null],
    ["vendor", "Vendor A", "Vendor B"],
    ["recruiter", "Rita", null],
    ["follow_up", "2026-12-20", "2026-12-28"],
    ["notes", null, null],
    ["override", null, "interviewing"],
    ["deleted", "Vendor A", "rejected"],
    ["interview", "scheduled 2026-12-23T15:00:00Z", "completed 2026-12-23T15:00:00Z"],
    ["resume", "a", "b"],
  ].map(([kind, old_value, new_value]) => ({ id: ++n, job_id: "j", submission_id: kind === "deleted" ? null : submission_id, kind, old_value, new_value, created_at, actor_id: "me" }) as JobEvent);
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

const rate = (value: number | null, waiting = 0, unknown = 0) => ({ value, waiting, unknown });

describe("reachedStats", () => {
  it("counts an interview that ended in a rejection", () => {
    const s = reachedStats([job("j", "approved")], [app("a", "rejected"), app("b", "rejected")], [status("a", "interviewing", "rejected"), status("b", "submitted", "rejected")]);
    expect(s).toMatchObject({ sent: 2, replies: 2, interviewRate: rate(0.5), offerRate: rate(0) });
  });
  it("leaves out what still waits for an answer, and counts it", () => {
    const waiting = [app("w1", "submitted"), app("w2", "screening")];
    expect(reachedStats([], waiting, [])).toMatchObject({ interviewRate: rate(null, 2), offerRate: rate(null) });
    const s = reachedStats([], [...waiting, app("i", "interviewing"), app("o", "offer"), app("r", "rejected")], [status("r", "submitted", "rejected")]);
    expect(s).toMatchObject({ interviewRate: rate(2 / 3, 2), offerRate: rate(1, 1) });
  });
  it("does not call an ending without a known result a failure", () => {
    // Withdrawn by the person, and a rejection from before the history: nobody knows whether there was an interview.
    const apps = [app("w", "withdrawn"), app("old", "rejected"), app("i", "withdrawn")];
    expect(reachedStats([], apps, [status("w", "submitted", "withdrawn"), status("i", "interviewing", "withdrawn")])).toMatchObject({ interviewRate: rate(1, 0, 2), offerRate: rate(null, 0, 1) });
  });
  it("counts the same with every other kind of event in between", () => {
    const apps = [app("a", "rejected"), app("b", "withdrawn")];
    const events = [status("a", "interviewing", "rejected"), status("b", "offer", "withdrawn")];
    const mixed = [...others("a"), events[0]!, ...others("b"), events[1]!, ...others("a")];
    expect(reachedStats([job("j", "skipped")], apps, mixed)).toEqual(reachedStats([job("j", "skipped")], apps, events));
    expect(furthestStep(apps[0]!, others("a"))).toBe("submitted");
    const now = new Date("2026-12-24T12:00:00Z");
    expect(weeklyTrend(apps, mixed, now, NY)).toEqual(weeklyTrend(apps, events, now, NY));
  });
  it("does not count a step that was set by mistake and set back", () => {
    const events = [status("a", "submitted", "rejected"), status("a", "offer", "submitted"), status("a", "submitted", "offer")];
    expect(reachedStats([], [app("a", "rejected")], events)).toMatchObject({ interviewRate: rate(0), offerRate: rate(null), replies: 1 });
  });
  it("uses the step before the first closing when a closed application changes again", () => {
    const events = [status("a", "rejected", "withdrawn"), status("a", "offer", "rejected")];
    expect(reachedStats([], [app("a", "withdrawn")], events).offerRate).toEqual(rate(1));
  });
  it("counts jobs by stage", () => {
    const jobs = [job("a", "discovered"), job("b", "qualified"), job("c", "approved"), job("d", "skipped"), job("e", "skipped"), job("f", "discovered"), job("g", "approved", "closed")];
    const s = reachedStats(jobs, [app("x", "submitted", undefined, "f")], [stage("e", "qualified", "skipped"), stage("d", "discovered", "skipped")]);
    expect(s).toMatchObject({ discovered: 7, qualified: 5, waiting: 2, sent: 1 });
  });
  it("has no rates without data", () => {
    expect(reachedStats([], [], [])).toEqual({ discovered: 0, qualified: 0, sent: 0, waiting: 0, replies: 0, interviewing: 0, interviewRate: rate(null), offerRate: rate(null) });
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
it("doneToday counts no detail of a submission as a stage", () => {
  expect(doneToday(others("a"), 0, 0)).toEqual({ added: 0, sent: 0, moved: 0, tasksDone: 0, logged: 0 });
});
it("doneToday does not call a rejection before sending an application sent", () => {
  expect(doneToday([status("a", "prospect", "rejected")], 0, 0)).toMatchObject({ sent: 0, moved: 1 });
});

describe("sentDates", () => {
  const now = new Date("2026-12-26T03:00:00Z"); // still Dec 25 in New York
  const dates = (over: Partial<Parameters<typeof sentDates>[0]>, before: string | null = null) =>
    sentDates({ status: "submitted", sent_on: null, confirmed_on: null, ...over }, before, now, NY);
  it("uses now when no day is given, and keeps a saved day", () => {
    expect(dates({})).toEqual({ submitted_at: now.toISOString(), confirmed_on: null });
    expect(dates({ sent_on: "2026-12-25" })).toEqual({ submitted_at: now.toISOString(), confirmed_on: null });
    const before = "2026-12-20T03:30:00+00:00"; // Dec 19 in New York
    expect(dates({ sent_on: "2026-12-19" }, before)).toEqual({ submitted_at: before, confirmed_on: null });
    expect(dates({}, before)).toEqual({ submitted_at: before, confirmed_on: null });
  });
  it("saves another day as noon there", () => {
    expect(dates({ sent_on: "2026-12-18" })).toEqual({ submitted_at: "2026-12-18T17:00:00.000Z", confirmed_on: null });
    expect(dates({ sent_on: "2026-07-01" })).toEqual({ submitted_at: "2026-07-01T16:00:00.000Z", confirmed_on: null });
  });
  it("refuses the future, also when it is tomorrow only in UTC", () => {
    expect(dates({ sent_on: "2026-12-26" })).toMatchObject({ field: "sent_on" });
    expect(dates({ confirmed_on: "2026-12-26" })).toMatchObject({ field: "confirmed_on" });
  });
  it("refuses a confirmation before the date sent, and accepts the same day", () => {
    expect(dates({ sent_on: "2026-12-18", confirmed_on: "2026-12-17" })).toMatchObject({ field: "confirmed_on" });
    expect(dates({ sent_on: "2026-12-18", confirmed_on: "2026-12-18" })).toMatchObject({ confirmed_on: "2026-12-18" });
  });
  it("clears both dates when it is set back to prospect, and refuses new ones", () => {
    const before = "2026-12-20T15:00:00Z";
    expect(dates({ status: "prospect", sent_on: "2026-12-20", confirmed_on: "2026-12-21" }, before)).toEqual({ submitted_at: null, confirmed_on: null });
    expect(dates({ status: "prospect", sent_on: "2026-12-20" })).toMatchObject({ field: "sent_on" });
    expect(dates({ status: "prospect", confirmed_on: "2026-12-20" })).toMatchObject({ field: "confirmed_on" });
  });
  it("never gives a date by itself to what is not known to be sent", () => {
    const sent = SUBMISSION_STATUSES.filter((status) => (dates({ status }) as { submitted_at: string | null }).submitted_at);
    expect(sent).toEqual(["submitted", "screening", "interviewing", "offer", "accepted"]);
    // A stage that is added later counts as not sent until someone says otherwise.
    const later = "vendor_contacted" as SubmissionStatus;
    expect(dates({ status: later }, "2026-12-20T15:00:00Z")).toEqual({ submitted_at: null, confirmed_on: null });
    expect(dates({ status: later, sent_on: "2026-12-20" })).toMatchObject({ field: "sent_on" });
  });
  it("keeps the date of something rejected, and takes one that is given", () => {
    expect(dates({ status: "rejected" }, "2026-12-20T15:00:00Z")).toMatchObject({ submitted_at: "2026-12-20T15:00:00Z" });
    expect(dates({ status: "rejected", sent_on: "2026-12-18" })).toMatchObject({ submitted_at: "2026-12-18T17:00:00.000Z" });
  });
  it("does not mark something withdrawn as sent", () => {
    expect(dates({ status: "withdrawn" })).toEqual({ submitted_at: null, confirmed_on: null });
    expect(dates({ status: "withdrawn", confirmed_on: "2026-12-20" })).toMatchObject({ field: "confirmed_on" });
  });
});
