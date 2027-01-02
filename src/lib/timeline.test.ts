import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { JobEvent } from "@/lib/job-search";
import { describeEvent, historyComplete, JOB_HISTORY, jobHistory, mergeTimeline, wasDeleted, type Part, type TimelineActivity } from "@/lib/timeline";

const ME = "me";
let n = 0;
const event = (kind: string, old_value: string | null, new_value: string | null, over: Partial<JobEvent> = {}) =>
  ({ id: ++n, job_id: "j", submission_id: "s", kind, old_value, new_value, created_at: "2026-12-22T15:00:00+00:00", actor_id: ME, ...over }) as JobEvent;
const activity = (id: string, over: Partial<TimelineActivity> = {}): TimelineActivity => ({
  id, kind: "call", summary: `Call ${id}`, link_url: null, occurred_at: "2026-12-22T15:00:00+00:00", company_id: null, contact_id: null, job_id: "j", submission_id: "s", user_id: ME, ...over,
});

/** Values as the triggers write them. The compiler asks for a line per kind. */
const SENTENCES: Record<JobEvent["kind"], [string | null, string | null, Part[]][]> = {
  stage: [
    [null, "discovered", ["Job added"]],
    ["discovered", "approved", ["Stage changed from Discovered to Approved"]],
  ],
  status: [
    [null, "submitted", ["Submission added as Submitted"]],
    ["submitted", "rejected", ["Status changed from Submitted to Rejected"]],
    ["prospect", "screening", ["Status changed from New opportunity to Submitted: screening"]],
    ["interviewing", "accepted", ["Status changed from Interview to Hired"]],
  ],
  resume: [
    [null, "a", ["Resume chosen: ", { version: "a" }]],
    ["a", "b", ["Resume changed from ", { version: "a" }, " to ", { version: "b" }]],
    ["a", null, ["Resume removed: ", { version: "a" }]],
  ],
  rate: [
    [null, "65.00 hourly", ["Rate set to ", "$65.00/hr"]],
    ["65.00 hourly", "72.50 hourly", ["Rate changed from ", "$65.00/hr", " to ", "$72.50/hr"]],
    ["65.00 hourly", "140000.00 annual", ["Rate changed from ", "$65.00/hr", " to ", "$140,000/yr"]],
    ["65.00 hourly", null, ["Rate removed: ", "$65.00/hr"]],
  ],
  rtr: [
    [null, "pending", ["RTR requested"]],
    ["not_requested", "pending", ["RTR requested"]],
    ["pending", "signed", ["RTR signed"]],
    ["pending", "declined", ["RTR declined"]],
    ["signed", "pending", ["RTR changed from Signed to Pending"]],
    ["signed", "not_requested", ["RTR changed from Signed to Not requested"]],
  ],
  rtr_expiry: [
    [null, "2027-01-15", ["RTR expiry set to ", { day: "2027-01-15" }]],
    ["2027-01-15", "2027-02-15", ["RTR expiry changed from ", { day: "2027-01-15" }, " to ", { day: "2027-02-15" }]],
    ["2027-01-15", null, ["RTR expiry removed: ", { day: "2027-01-15" }]],
  ],
  sent_on: [
    [null, "2026-12-30T02:30:00Z", ["Date sent set to ", { dayOf: "2026-12-30T02:30:00Z" }]],
    ["2026-12-30T02:30:00Z", "2026-12-28T17:00:00Z", ["Date sent changed from ", { dayOf: "2026-12-30T02:30:00Z" }, " to ", { dayOf: "2026-12-28T17:00:00Z" }]],
    ["2026-12-30T02:30:00Z", null, ["Date sent removed"]],
  ],
  contacted: [
    [null, "yes", ["Vendor contacted"]],
    ["yes", null, ["Vendor set back to not contacted"]],
  ],
  vendor: [
    [null, "Acme", ["Vendor set to ", "Acme"]],
    ["Acme", "Apex", ["Vendor changed from ", "Acme", " to ", "Apex"]],
    ["Acme", null, ["Vendor was removed: ", "Acme"]],
    ["a deleted company", null, ["Vendor was removed"]],
  ],
  recruiter: [
    ["Rita", "Quinn", ["Recruiter changed from ", "Rita", " to ", "Quinn"]],
    ["Rita", null, ["Recruiter was removed: ", "Rita"]],
    ["a deleted contact", null, ["Recruiter was removed"]],
  ],
  follow_up: [
    [null, "2026-12-30", ["Follow-up date set to ", { day: "2026-12-30" }]],
    ["2026-12-30", null, ["Follow-up date removed: ", { day: "2026-12-30" }]],
  ],
  notes: [[null, null, ["Notes updated"]]],
  override: [[null, "The first one expired", ["Added although a submission existed. Reason: The first one expired"]]],
  deleted: [["Acme", "prospect", ["Submission deleted: Acme, last status New opportunity"]]],
  interview: [
    [null, "scheduled 2026-12-30T15:00:00Z", ["Interview scheduled for ", { at: "2026-12-30T15:00:00Z" }]],
    ["scheduled 2026-12-30T15:00:00Z", "scheduled 2026-12-31T15:00:00Z", ["Interview moved from ", { at: "2026-12-30T15:00:00Z" }, " to ", { at: "2026-12-31T15:00:00Z" }]],
    ["scheduled 2026-12-30T15:00:00Z", "completed 2026-12-30T15:00:00Z", ["Interview completed: ", { at: "2026-12-30T15:00:00Z" }]],
    ["scheduled 2026-12-30T15:00:00Z", "cancelled 2026-12-30T15:00:00Z", ["Interview cancelled: ", { at: "2026-12-30T15:00:00Z" }]],
    ["scheduled 2026-12-30T15:00:00Z", "no_show 2026-12-30T15:00:00Z", ["Interview missed: ", { at: "2026-12-30T15:00:00Z" }]],
  ],
};

/** Kinds that the database allows only from the second migration on. */
const WITH_WORKFLOW = { file: "20261230100000_submission_workflow.sql", kinds: ["sent_on"] };

describe("describeEvent", () => {
  it.each(Object.entries(SENTENCES).flatMap(([kind, cases]) => cases.map(([from, to, text]) => [kind, from, to, text] as const)))("%s: %s to %s", (kind, from, to, text) =>
    expect(describeEvent(event(kind, from, to))).toEqual(text),
  );
  it("has a sentence for every kind the database allows", () => {
    const folder = new URL("../../supabase/migrations/", import.meta.url);
    const files = readdirSync(folder).sort();
    const later = files.includes(WITH_WORKFLOW.file) ? [] : WITH_WORKFLOW.kinds;
    const lists = files.flatMap((f) => [...readFileSync(new URL(f, folder), "utf8").matchAll(/job_events_kind_check check \(kind in\s*\(([^)]*)\)/g)]);
    const allowed = [...lists.at(-1)![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect([...allowed, ...later].sort()).toEqual(Object.keys(SENTENCES).sort());
  });
  it("does not fail on a kind from a newer database", () => expect(describeEvent(event("later", null, "x"))).toEqual(["Something changed"]));
});

describe("mergeTimeline", () => {
  const keys = (events: JobEvent[], activities: TimelineActivity[] = []) => mergeTimeline(events, activities, ME).map((e) => e.key);
  it("puts the newest first, whatever the order it was read in and the way the time is written", () => {
    const events = [event("notes", null, null, { id: 1, created_at: "2026-12-22T10:00:00+00:00" }), event("notes", null, null, { id: 2, created_at: "2026-12-22T09:30:00-05:00" })];
    expect(keys(events, [activity("a", { occurred_at: "2026-12-22T12:00:00.123456+00:00" })])).toEqual(["event-2", "activity-a", "event-1"]);
  });
  it("orders the same instant by what was recorded last, always the same way", () => {
    const events = [1, 2, 10].map((id) => event("notes", null, null, { id }));
    const activities = [activity("a"), activity("b")];
    const expected = ["event-10", "event-2", "event-1", "activity-b", "activity-a"];
    expect(keys(events, activities)).toEqual(expected);
    expect(keys(events.toReversed(), activities.toReversed())).toEqual(expected);
  });
  it("says who did it", () => {
    const by = (over: object) => mergeTimeline([event("notes", null, null, over)], [], ME)[0]!.by;
    expect([by({}), by({ actor_id: null }), by({ actor_id: undefined }), by({ actor_id: "x" })]).toEqual(["you", "unknown", "unknown", "other"]);
    const logged = (over: object) => mergeTimeline([], [activity("a", over)], ME)[0]!.by;
    expect([logged({}), logged({ external_id: "gmail:1" }), logged({ user_id: null })]).toEqual(["you", "gmail", "unknown"]);
  });
  it("keeps what an activity says, with whom, and its link", () => {
    expect(mergeTimeline([], [activity("a", { contact: { full_name: "Rita" }, link_url: "https://example.com/1" })], ME)).toEqual([
      { key: "activity-a", id: "a", at: "2026-12-22T15:00:00+00:00", by: "you", source: "activity", kind: "call", text: ["Call a"], with: "Rita", link: "https://example.com/1" },
    ]);
  });
  it("keeps every entry of a long history", () => expect(new Set(keys(Array.from({ length: 2500 }, () => event("notes", null, null)))).size).toBe(2500));
});

it("historyComplete looks for the first event of its kind", () => {
  const added = event("status", null, "prospect");
  expect(historyComplete([event("status", "prospect", "submitted"), added])).toBe(true);
  expect(historyComplete([event("status", "prospect", "submitted"), event("rate", null, "65.00 hourly")])).toBe(false);
  expect([historyComplete([]), historyComplete([added], "stage"), historyComplete([event("stage", null, "discovered")], "stage")]).toEqual([false, false, true]);
});

describe("jobHistory", () => {
  const vendors = new Map([["a", "Acme"], ["b", null]]);
  const of = (...events: JobEvent[]) => jobHistory(events, vendors, ME);
  const lines = (...events: JobEvent[]) => of(...events).entries.map((e) => [e.text.join(""), e.about, e.by]);
  const own = { submission_id: null };
  const about = (id: string, text: string) => ({ text, href: `/app/submissions/${id}?from=%2Fapp%2Fjobs%2Fj` });
  it("asks for what belongs to the job itself, and only the main steps of its submissions", () => {
    expect(JOB_HISTORY).toBe("submission_id.is.null,kind.in.(status,sent_on,override,rtr,contacted)");
    expect(lines(event("rtr", "pending", "signed", { submission_id: "a" }), event("contacted", null, "yes", { submission_id: "a" }))).toEqual([]);
  });
  it("names the stage a submission had, not only its status", () => {
    const a = { submission_id: "a" };
    const later = { ...a, created_at: "2026-12-23T15:00:00+00:00" };
    const texts = (...events: JobEvent[]) => lines(...events).map((l) => l[0]);
    expect(texts(event("status", null, "prospect", a), event("rtr", null, "pending", a))).toEqual(["Submission added as RTR pending"]);
    expect(texts(event("status", null, "prospect", a), event("contacted", null, "yes", a))).toEqual(["Submission added as Vendor contacted"]);
    // What was saved later, or for another submission, was not so when it was added.
    expect(texts(event("status", null, "prospect", a), event("rtr", "not_requested", "pending", later), event("rtr", null, "signed", { submission_id: "b" }))).toEqual(["Submission added as New opportunity"]);
    expect(texts(event("status", null, "prospect", a), event("rtr", null, "pending", a), event("status", "prospect", "submitted", later), event("rtr", "pending", "signed", later))).toEqual([
      "Status changed from RTR pending to Submitted",
      "Submission added as RTR pending",
    ]);
    // Older than the history: the first change says what it was before.
    expect(texts(event("status", "submitted", "prospect", a), event("rtr", "signed", "declined", later))).toEqual(["Status changed from Submitted to RTR signed"]);
  });
  it("holds the changes of the job and of its submissions, newest first, each with a link to its submission, and the person", () => {
    expect(lines(event("stage", null, "discovered", own), event("status", null, "prospect", { submission_id: "a" }), event("status", null, "submitted", { submission_id: "b", actor_id: null }), event("deleted", "Apex", "prospect", own))).toEqual([
      ["Submission deleted: Apex, last status New opportunity", null, "you"],
      ["Submission added as Submitted", about("b", "without a vendor"), "unknown"],
      ["Submission added as New opportunity", about("a", "Acme"), "you"],
      ["Job added", null, "you"],
    ]);
  });
  it("names a submission that was added while the page loaded", () => {
    expect(lines(event("status", null, "prospect", { submission_id: "new" }))[0]![1]).toEqual(about("new", "a submission"));
  });
  it("shows a kind it does not know, and says whether it is complete", () => {
    expect(lines(event("later", "x", "y", own))).toEqual([["Something changed", null, "you"]]);
    expect([of().complete, of(event("stage", null, "discovered", own)).complete]).toEqual([false, true]);
  });
});

describe("wasDeleted", () => {
  const of = (...events: JobEvent[]) => ({ entries: mergeTimeline(events, [], ME), complete: true });
  it("tells a deleted vendor from one the person took out", () => {
    expect(wasDeleted(of(event("vendor", "Acme", "Beta"), event("vendor", "a deleted company", null)), "vendor")).toBe(true);
    expect(wasDeleted(of(event("vendor", "Acme", null)), "vendor")).toBe(false);
    expect(wasDeleted(of(event("vendor", "a deleted company", null), event("vendor", null, "Beta"), event("vendor", "Beta", null)), "vendor")).toBe(false);
    expect(wasDeleted(of(event("recruiter", "a deleted contact", null)), "vendor")).toBe(false);
    expect(wasDeleted(of(event("recruiter", "a deleted contact", null)), "recruiter")).toBe(true);
    expect(wasDeleted({ failed: "abcd1234" }, "vendor")).toBe(false);
  });
});
