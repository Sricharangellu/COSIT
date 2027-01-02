import { beforeEach, describe, expect, it, vi } from "vitest";
import { MOVES, type Move } from "@/lib/stages";
import { ID, JOB, SEEN_AT, SENT_AT, VENDOR, db, form, startEachTest, submission, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "America/Chicago" }));
const { moveSubmission } = await import("./move-actions");

startEachTest();
const OTHER = "6f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const start = (more: Row = {}) =>
  Object.assign(submission(), { rtr: "not_requested", rtr_expires_on: null, contacted_at: null, confirmed_on: null, vendor: { name: "Vendor A" }, job: { title: "Data Engineer", end_client: { name: "Acme" } } }, more);
const SENT = { status: "submitted", submitted_at: SENT_AT, rtr: "signed" };
const other = (more: Row = {}) => db.tables.submissions!.push({ id: OTHER, job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, job: { title: "Data Engineer" }, status: "interviewing", submitted_at: SENT_AT, created_at: SENT_AT, rate: null, rtr: "signed", ...more });
const move = (from: string, stage: string, more: Record<string, string> = {}) => moveSubmission({}, form({ id: ID, stage, $from: from, ...more }));
/** Asks, then answers the question as the form does. FormData sends line ends as CR LF. */
const confirm = async (from: string, stage: Move, more: Record<string, string> = {}) => {
  const asked = await move(from, stage);
  expect(asked.confirm).toEqual(expect.any(String));
  return move(from, stage, { $confirmed: asked.confirm!.replaceAll("\n", "\r\n"), ...(asked.twice ? { $allowDuplicate: "1" } : {}), ...more });
};
beforeEach(() => void start());

describe("moving a submission", () => {
  it("saves an ordinary move at once and says what changed", async () => {
    expect(await move("new:prospect", "rtr_signed")).toMatchObject({
      ok: true, id: ID, now: "rtr_signed", message: expect.stringMatching(/^Data Engineer moved to RTR signed\. RTR is now Signed\. First contact: /), next: { field: `${ID}-rtr_expires_on` },
    });
    expect(submission()).toMatchObject({ status: "prospect", rtr: "signed", contacted_at: expect.any(String), submitted_at: null, notes: null });
  });
  it("asks before the first one that says it was sent, and saves nothing until then", async () => {
    const asked = await move("new:prospect", "submitted");
    expect(asked).toEqual({ confirm: "This records that Vendor A sent you to Acme. After that it cannot be deleted, only withdrawn.\nRight to represent is not signed yet.", sentOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
    expect(await confirm("new:prospect", "submitted")).toMatchObject({ ok: true, now: "submitted" });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: expect.any(String) });
  });
  it("saves the day that was chosen, at noon where the person is, and refuses one in the future", async () => {
    expect(await confirm("new:prospect", "offer", { sent_on: "2999-01-01" })).toEqual({ error: "The date sent cannot be in the future", fieldErrors: { sent_on: "The date sent cannot be in the future" } });
    expect((await confirm("new:prospect", "offer", { sent_on: "tomorrow" })).fieldErrors).toHaveProperty("sent_on");
    expect(submission().submitted_at).toBeNull();
    expect(await confirm("new:prospect", "offer", { sent_on: "2026-07-01" })).toMatchObject({ ok: true });
    expect(submission()).toMatchObject({ status: "offer", submitted_at: "2026-07-01T17:00:00.000Z" });
  });
  it("never changes a date sent that is there", async () => {
    start(SENT);
    expect(await move("submitted:submitted", "interview", { sent_on: "2026-07-01" })).toMatchObject({ ok: true, next: { field: "interview-new-starts_at" } });
    expect(submission().submitted_at).toBe(SENT_AT);
  });
  it("asks before a date sent is taken back, and an answer to another question does not count", async () => {
    start({ ...SENT, rtr_expires_on: "2027-01-15" });
    const asked = await move("submitted:submitted", "rtr_pending", { $confirmed: "This closes the submission." });
    expect(asked.confirm).toMatch(/^This removes the date sent \(Jan 2.*\nThis sets RTR back to Pending and removes its expiry date \(Jan 15/);
    expect(submission()).toMatchObject({ ...SENT, rtr_expires_on: "2027-01-15" });
    // The date was corrected in another tab after the question.
    submission().submitted_at = "2026-01-05T18:00:00+00:00";
    expect((await move("submitted:submitted", "rtr_pending", { $confirmed: asked.confirm! })).confirm).toMatch(/Jan 5/);
    expect(await confirm("submitted:submitted", "rtr_pending")).toMatchObject({ ok: true, message: expect.stringMatching(/Removed: date sent \(Jan 5.*RTR expiry \(Jan 15/) });
    expect(submission()).toMatchObject({ status: "prospect", rtr: "pending", submitted_at: null, rtr_expires_on: null });
  });
  it("is refused for a direct application where a vendor is needed", async () => {
    start({ vendor_id: null, vendor: null });
    expect((await move("new:prospect", "rtr_signed")).error).toMatch(/^Nothing was saved\. This is a direct application/);
    expect(submission().rtr).toBe("not_requested");
  });
  it("takes only what the menu offers", async () => {
    for (const stage of ["prospect", "accepted", "", "interviewing"]) expect(await move("new:prospect", stage)).toEqual({ error: "Choose a status from the list." });
    expect(await moveSubmission({}, form({ id: "1", stage: "offer", $from: "new:prospect" }))).toEqual({ error: "Choose a status from the list." });
  });
  it("says so when it is gone, and when the database refuses", async () => {
    db.refuse = (_, change) => (change === "update" ? "57014" : null);
    expect(await move("new:prospect", "rtr_pending")).toEqual({ error: "Nothing was saved. Please try again. Reference: abcd1234" });
    db.refuse = () => "57014";
    expect(await move("new:prospect", "rtr_pending")).toEqual({ error: "Nothing was saved. Please try again. Reference: abcd1234" });
    db.refuse = () => null;
    db.meanwhile = () => (db.tables.submissions = []);
    expect(await move("new:prospect", "rtr_pending")).toEqual({ error: "That no longer exists. Refresh the page." });
    expect(await move("new:prospect", "rtr_pending")).toEqual({ error: "That no longer exists. Refresh the page." });
  });
});

describe("a card that moved elsewhere", () => {
  const now = { error: "Nothing was saved: the status is now Rejected.", id: ID, now: "rejected" };
  it("is not moved again, also not with the answer to the old question", async () => {
    const asked = await move("new:prospect", "submitted");
    start({ status: "rejected" });
    expect(await move("new:prospect", "submitted")).toEqual(now);
    expect(await move("new:prospect", "submitted", { $confirmed: asked.confirm!, $allowDuplicate: "1" })).toEqual(now);
    expect(await move("", "submitted")).toEqual(now);
    expect(submission().status).toBe("rejected");
  });
  it("is not moved when both save at the same moment", async () => {
    db.meanwhile = () => Object.assign(submission(), { status: "rejected", updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await move("new:prospect", "rtr_pending")).toEqual(now);
    expect(submission()).toMatchObject({ status: "rejected", rtr: "not_requested" });
  });
  it("does not lose an RTR that was signed at the same moment", async () => {
    db.meanwhile = () => Object.assign(submission(), { rtr: "signed", updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await move("new:prospect", "vendor_contacted")).toEqual({ error: "Nothing was saved: the status is now RTR signed.", id: ID, now: "rtr_signed" });
    expect(submission()).toMatchObject({ rtr: "signed", contacted_at: null });
  });
  it("is noticed between Submitted and screening too, which share a column", async () => {
    start({ ...SENT, status: "screening" });
    expect(await move("submitted:submitted", "interview")).toMatchObject({ error: "Nothing was saved: the status is now Submitted: screening." });
  });
});

describe("a job that was already sent through another vendor", () => {
  it("asks once, with everything there is to know, before it is sent", async () => {
    other();
    const asked = await move("new:prospect", "submitted");
    expect(asked).toMatchObject({ twice: true, confirm: expect.stringMatching(/^This records that Vendor A(.|\n)*\nAlready sent by Apex\. Many clients reject candidates who arrive twice\./) });
    expect(asked.error).toBeUndefined();
    // The first question alone is no answer to the second.
    expect(await move("new:prospect", "submitted", { $confirmed: asked.confirm! })).toMatchObject({ twice: true });
    expect(await move("new:prospect", "submitted", { $allowDuplicate: "1" })).toHaveProperty("confirm");
    expect(submission().status).toBe("prospect");
    expect(await confirm("new:prospect", "submitted")).toMatchObject({ ok: true });
    expect(submission().status).toBe("submitted");
  });
  it("does not ask when it stays unsent, was sent already, or the other one is closed", async () => {
    other();
    expect((await move("new:prospect", "withdrawn")).twice).toBeUndefined();
    start(SENT);
    expect(await move("submitted:submitted", "interview")).toMatchObject({ ok: true });
    start({ status: "prospect", submitted_at: null });
    db.tables.submissions![1]!.status = "rejected";
    expect((await move("rtr_signed:prospect", "submitted")).twice).toBeUndefined();
  });
  it("saves nothing when it cannot be checked", async () => {
    let reads = 0;
    db.refuse = (_, change) => (change === "read" && ++reads === 2 ? "57014" : null);
    expect(await move("new:prospect", "submitted")).toMatchObject({ error: expect.stringMatching(/^We couldn't check for an existing submission\. Nothing was saved\./) });
  });
});

describe("a second active submission through the same vendor", () => {
  const conflict = { conflict: { mode: "update", kind: "active", id: OTHER, vendor: "Apex" } };
  beforeEach(() => {
    other({ status: "submitted" });
    start({ vendor_id: OTHER, status: "withdrawn", vendor: { name: "Apex" } });
  });
  it("cannot come from opening a closed one again, whatever was confirmed", async () => {
    expect(await move("withdrawn:withdrawn", "submitted")).toMatchObject({ ...conflict, error: expect.any(String) });
    expect(await move("withdrawn:withdrawn", "new", { $confirmed: "This opens the submission again.", $allowDuplicate: "1", $again: OTHER })).toMatchObject(conflict);
    expect(submission().status).toBe("withdrawn");
  });
  it("is explained too when only the database sees it", async () => {
    start({ duplicate_reason: "Another team" });
    db.refuse = (_, change) => (change === "update" ? "23505" : null);
    expect(await confirm("withdrawn:withdrawn", "new")).toMatchObject(conflict);
  });
  it("is fine for a closed exception: its reason was given", async () => {
    start({ duplicate_reason: "Another team" });
    expect(await confirm("withdrawn:withdrawn", "new")).toMatchObject({ ok: true });
    expect(submission()).toMatchObject({ status: "prospect", vendor_id: VENDOR.replace("5f", "6f") });
  });
});

describe("the date sent", () => {
  it("never appears before Submitted, nor when an unsent one is closed", async () => {
    for (const to of ["vendor_contacted", "rtr_pending", "rtr_signed", "new"]) {
      const { status, rtr, contacted_at } = submission();
      const from = rtr === "signed" ? "rtr_signed" : rtr === "pending" ? "rtr_pending" : contacted_at ? "vendor_contacted" : "new";
      const asked = await move(`${from}:${status}`, to);
      if (asked.confirm) await confirm(`${from}:${status}`, to as Move);
      expect(submission().submitted_at, to).toBeNull();
    }
    for (const to of ["rejected", "withdrawn"] as const) {
      start({ status: "prospect" });
      expect(await confirm("new:prospect", to)).toMatchObject({ ok: true });
      expect(submission()).toMatchObject({ status: to, submitted_at: null });
    }
  });
  it("stays through every status after it", async () => {
    start(SENT);
    let from = "submitted:submitted";
    for (const to of ["screening", "interview", "offer", "hired", "rejected", "withdrawn", "submitted"] as const) {
      const asked = await move(from, to);
      expect(asked.ok ? asked : await confirm(from, to), to).toMatchObject({ ok: true });
      expect(submission().submitted_at).toBe(SENT_AT);
      from = `${to === "screening" ? "submitted" : to}:${submission().status}`;
    }
    expect(MOVES).toHaveLength(11);
  });
  it("keeps the version as the database wrote it", async () => {
    submission().updated_at = SEEN_AT;
    expect(await move("new:prospect", "vendor_contacted")).toMatchObject({ ok: true });
  });
});

describe("sending an exception", () => {
  beforeEach(() => {
    start({ duplicate_reason: "Another team" });
    db.tables.submissions!.push({ id: "original", job_id: JOB, vendor_id: VENDOR, vendor: { name: "Vendor A" }, status: "submitted", submitted_at: SENT_AT, created_at: SENT_AT });
  });
  it("does not call its own vendor a second one", async () => {
    const asked = await move("new:prospect", "submitted");
    expect(asked.twice).toBeUndefined();
    expect(asked.confirm).not.toMatch(/Already sent/);
    expect(await confirm("new:prospect", "submitted")).toMatchObject({ ok: true, now: "submitted" });
  });
  it("still asks about another vendor, and names that one", async () => {
    other();
    const asked = await move("new:prospect", "submitted");
    expect(asked).toMatchObject({ twice: true, confirm: expect.stringMatching(/Already sent by Apex\./) });
    expect(submission().status).toBe("prospect");
  });
});

describe("a second vendor gets the RTR for a job", () => {
  const unsent = { status: "prospect", submitted_at: null };
  const yes = (asked: { confirm?: string; rtrAlso?: string; twice?: boolean }) => ({ $confirmed: asked.confirm!, ...(asked.rtrAlso ? { $rtrAlso: asked.rtrAlso.replaceAll("\n", "\r\n") } : {}), ...(asked.twice ? { $allowDuplicate: "1" } : {}) });
  it("asks at RTR pending and again at RTR signed, and never blocks", async () => {
    other(unsent);
    const pending = await move("new:prospect", "rtr_pending");
    expect(pending.confirm).toMatch(/^Apex has your signed right to represent \(RTR\) for this job, without an end date\. .*Decide before you sign\. Nothing was saved yet\.$/);
    expect(pending.twice).toBeUndefined();
    expect(submission().rtr).toBe("not_requested");
    expect(await move("new:prospect", "rtr_pending", { $allowDuplicate: "1", $confirmed: pending.confirm! })).toHaveProperty("rtrAlso"); // the yes to another question
    expect(await move("new:prospect", "rtr_pending", yes(pending))).toMatchObject({ ok: true });
    const signed = await move("rtr_pending:prospect", "rtr_signed", yes(pending));
    expect(signed).toHaveProperty("rtrAlso"); // a yes to asking is none to signing
    expect(await move("rtr_pending:prospect", "rtr_signed", yes(signed))).toMatchObject({ ok: true, now: "rtr_signed" });
  });
  it("names it before sending too, with the other questions, in one step", async () => {
    other({ ...unsent, rtr_expires_on: "2999-03-03" });
    db.tables.submissions!.push({ ...db.tables.submissions![1]!, id: "third", vendor_id: "third", vendor: { name: "Best" }, status: "submitted", rtr: "not_requested" });
    const asked = await move("new:prospect", "submitted");
    expect(asked).toMatchObject({ twice: true, confirm: expect.stringMatching(/\nAlready sent by Best\. Apex has your signed right to represent \(RTR\) for this job until Mar 3, 2999\. Many clients/) });
    expect(await move("new:prospect", "submitted", { ...yes(asked), $allowDuplicate: "" })).toMatchObject({ twice: true, rtrAlso: asked.rtrAlso });
    expect(await move("new:prospect", "submitted", yes(asked))).toMatchObject({ ok: true });
  });
  it("does not ask for a step back, or when nothing is checked", async () => {
    other(unsent);
    start({ rtr: "signed" });
    expect(await confirm("rtr_signed:prospect", "rtr_pending")).toMatchObject({ ok: true });
  });
});
