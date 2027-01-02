import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, JOB, OWNER, SEEN_AT, SENT_AT, VENDOR, db, form, startEachTest, submission, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { jobSearchEnabled } = await import("@/lib/env");
const { requireUser } = await import("@/lib/auth");
const { createSubmission, deleteSubmission, followedUp, saveNextStep, saveNotes, updateSubmission } = await import("./submission-actions");

startEachTest();
const OTHER = "6f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

describe.each([false, true])("updateSubmission, job search %s", (search) => {
  const save = (before: string, status: string, more: Record<string, string> = {}) =>
    updateSubmission({}, form({ id: ID, job_id: JOB, vendor_id: VENDOR, $status_before: before, $version: SEEN_AT, status, notes: "Typed", ...(search ? { sent_on: "", confirmed_on: "" } : {}), ...more }));
  const LATER = "2026-01-01T10:00:00.123457+00:00";
  const send = () => Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT, updated_at: LATER });
  const changed = "Nothing was saved: the status changed to Submitted after you opened this form. Check the form, then save again.";
  beforeEach(() => vi.mocked(jobSearchEnabled).mockReturnValue(search));

  it("refuses an old form whose submission was sent since", async () => {
    send();
    expect(await save("prospect", "prospect")).toEqual({ error: changed });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: SENT_AT, notes: null });
  });
  it("refuses it too when the other save arrives at the same moment", async () => {
    db.meanwhile = send;
    expect(await save("prospect", "prospect")).toEqual({ error: changed });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: SENT_AT, notes: null });
  });
  it("refuses a form that does not say which status it showed", async () => {
    send();
    expect((await save("", "prospect")).error).toMatch(/^Nothing was saved/);
    expect(submission().submitted_at).toBe(SENT_AT);
  });
  it("saves an up-to-date form and keeps the date sent", async () => {
    send();
    expect(await save("submitted", "interviewing", { $version: LATER, ...(search ? { sent_on: "2026-01-02" } : {}) })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "interviewing", submitted_at: SENT_AT, notes: "Typed" });
  });
  it("still sets a sent submission back to Prospect on purpose", async () => {
    send();
    expect(await save("submitted", "prospect", { $version: LATER, ...(search ? { sent_on: "2026-01-02" } : {}) })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("refuses an old form when anything else changed, even a millionth of a second later", async () => {
    const stale = { error: "Nothing was saved: this submission changed after you opened this form. Check the form, then save again." };
    Object.assign(submission(), { rtr: "signed", updated_at: LATER });
    expect(await save("prospect", "prospect", { rtr: "pending" })).toEqual(stale);
    submission().updated_at = SEEN_AT;
    db.meanwhile = () => Object.assign(submission(), { rtr: "signed", updated_at: LATER });
    expect(await save("prospect", "prospect", { rtr: "pending" })).toEqual(stale);
    expect(submission()).toMatchObject({ rtr: "signed", notes: null });
  });
  it("never moves the submission to another job", async () => {
    expect(await save("prospect", "prospect", { job_id: OWNER })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ job_id: JOB, notes: "Typed" });
  });
  it("says so when the submission is gone", async () => {
    db.meanwhile = () => (db.tables.submissions = []);
    expect(await save("prospect", "prospect")).toEqual({ error: "That no longer exists. Refresh the page." });
  });
});

describe("a job that was already sent through another vendor", () => {
  const move = (status: string, more: Record<string, string> = {}) =>
    updateSubmission({}, form({ id: ID, job_id: JOB, vendor_id: VENDOR, status, $status_before: String(submission().status), $version: SEEN_AT, ...more }));
  const asks = { fieldErrors: { duplicate: expect.stringMatching(/^Already sent by Apex\./), duplicateStatus: "submitted" } };
  beforeEach(() => {
    db.tables.submissions!.push({ id: "other", job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "interviewing", submitted_at: SENT_AT });
  });

  it("asks before the status becomes sent, and saves nothing", async () => {
    expect(await move("submitted")).toMatchObject(asks);
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("saves as usual once confirmed", async () => {
    expect(await move("submitted", { $allowDuplicate: "submitted" })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: expect.any(String) });
  });
  it("refuses when the status changed elsewhere meanwhile, also after Save anyway", async () => {
    const changed = { error: expect.stringMatching(/^Nothing was saved: the status changed to Rejected/) };
    submission().status = "rejected";
    expect(await move("submitted", { $status_before: "prospect", $allowDuplicate: "submitted" })).toEqual(changed);
    submission().status = "prospect";
    db.meanwhile = () => (submission().status = "rejected");
    expect(await move("withdrawn")).toEqual(changed);
    expect(submission().status).toBe("rejected");
  });
  it("does not ask when it stays unsent, was sent already, or the other one is closed", async () => {
    expect(await move("withdrawn")).toEqual({ ok: true });
    Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT });
    expect(await move("interviewing")).toEqual({ ok: true });
    Object.assign(submission(), { status: "prospect", submitted_at: null });
    db.tables.submissions![1]!.status = "rejected";
    expect(await move("submitted")).toEqual({ ok: true });
  });
});

const again = (more: Record<string, string> = {}) => createSubmission({}, form({ job_id: JOB, vendor_id: VENDOR, status: "prospect", notes: "Typed", ...more }));
const rows = () => db.tables.submissions!;

describe("the same job through the same vendor again", () => {
  beforeEach(() => Object.assign(submission(), { vendor: { name: "Vendor A" }, recruiter: { full_name: "Rita" }, job: { title: "Data Engineer" }, rate: 65, rate_unit: "hourly", rtr: "signed", status: "submitted", submitted_at: "2026-01-02T10:00:00+00:00" }));

  it("says where the new one is", async () => {
    rows().length = 0;
    const saved = await again();
    expect(saved).toEqual({ ok: true, open: `/app/submissions/${rows()[0]!.id}?from=${encodeURIComponent(`/app/jobs/${JOB}`)}` });
  });

  it("asks first, shows the existing one and saves nothing", async () => {
    const state = await again();
    expect(state.error).toBe("Nothing was saved. This job already has a submission through this vendor.");
    expect(state.fieldErrors).toEqual({ duplicate: state.error });
    expect(state.conflict).toMatchObject({ mode: "create", kind: "active", id: ID, job_id: JOB, title: "Data Engineer", vendor: "Vendor A", submitAs: "prospect" });
    expect(state.conflict!.facts.map((f) => f.value)).toEqual(["Submitted", "$65.00/hr", expect.stringMatching(/^Submitted Jan 2\b/), "RTR signed", "Recruiter Rita"]);
    expect(rows()).toHaveLength(1);
  });
  it("says what is missing on the existing one", async () => {
    Object.assign(submission(), { status: "prospect", submitted_at: null, rate: null, rtr: "not_requested", recruiter: null });
    expect((await again()).conflict!.facts.map((f) => f.value)).toEqual(["New opportunity", "No rate", expect.stringMatching(/^Not sent yet, added Jan 1\b/), "RTR not requested"]);
  });
  it("treats a direct application the same way", async () => {
    Object.assign(submission(), { vendor_id: null, vendor: null });
    const state = await again({ vendor_id: "" });
    expect(state.error).toBe("Nothing was saved. This job already has a direct application.");
    expect(state.conflict).toMatchObject({ kind: "active", vendor: null });
  });
  it.each([["", "Write a reason, or cancel."], ["   ", "Write a reason, or cancel."], ["ab", "Write at least 3 characters"], ["x".repeat(501), "Must be 500 characters or fewer"]])("refuses the reason %j at its field", async (reason, message) => {
    const state = await again({ $duplicateOf: ID, duplicate_reason: reason });
    expect(state.fieldErrors?.duplicate_reason).toBe(message);
    expect(state.conflict?.id).toBe(ID);
    expect(rows()).toHaveLength(1);
  });
  it("does not take a reason without the button that says so", async () => {
    const state = await again({ duplicate_reason: "Another team" });
    expect(state.conflict?.id).toBe(ID);
    expect(state.fieldErrors).not.toHaveProperty("duplicate_reason");
    expect(rows()).toHaveLength(1);
  });
  it("saves an exception with its reason, and leaves the first one as it is", async () => {
    const before = { ...submission() };
    expect(await again({ $duplicateOf: ID, duplicate_reason: " Another team " })).toEqual({ ok: true, open: expect.any(String) });
    expect(rows()[1]).toMatchObject({ duplicate_of: ID, duplicate_reason: "Another team", notes: "Typed", vendor_id: VENDOR });
    expect(submission()).toEqual(before);
  });
  it("asks about the newest one, so that a third has its own reason", async () => {
    rows().push({ ...submission(), id: OTHER, duplicate_of: ID, duplicate_reason: "Another team", created_at: "2026-01-03T10:00:00+00:00" });
    const state = await again({ $duplicateOf: ID, duplicate_reason: "Another team" });
    expect(state.conflict).toMatchObject({ id: OTHER, others: [{ id: ID, label: expect.stringMatching(/^Submitted, Jan 2\b/) }] });
    expect(rows()).toHaveLength(2);
  });
  it("warns about a closed one without asking for a reason", async () => {
    submission().status = "withdrawn";
    const state = await again();
    expect(state.conflict).toMatchObject({ kind: "closed", id: ID });
    expect(rows()).toHaveLength(1);
    expect(await again({ $again: ID })).toEqual({ ok: true, open: expect.any(String) });
    expect(rows()[1]).not.toHaveProperty("duplicate_reason");
  });
  it("says when it was closed, if the history knows", async () => {
    submission().status = "withdrawn";
    const event = { submission_id: ID, kind: "status", created_at: "2026-01-11T10:00:00+00:00" };
    db.tables.job_events = [{ ...event, old_value: null, new_value: "withdrawn" }, { ...event, old_value: "submitted", new_value: "rejected" }];
    expect((await again()).conflict).not.toHaveProperty("closedOn"); // added as withdrawn: nobody knows the day
    db.tables.job_events.push({ ...event, old_value: "rejected", new_value: "withdrawn" });
    expect((await again()).conflict?.closedOn).toMatch(/^Jan 11\b/);
    db.refuse = (table) => (table === "job_events" ? "57014" : null);
    expect((await again()).error).toMatch(/^We couldn't check for an existing submission\. Nothing was saved\./);
    expect(rows()).toHaveLength(1);
  });
  it("does not take the answer about a closed one for an active one", async () => {
    expect((await again({ $again: ID })).conflict?.kind).toBe("active");
    expect(rows()).toHaveLength(1);
  });
  it("asks about the other vendor in the same question, so that people answer once", async () => {
    rows().push({ id: OTHER, job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "submitted", submitted_at: SENT_AT, created_at: SENT_AT });
    const also = "Apex has also sent you to this job. Many clients reject candidates who arrive twice.";
    expect((await again()).conflict).not.toHaveProperty("alsoSent"); // a prospect is not sent
    expect((await again({ status: "submitted" })).conflict).toMatchObject({ alsoSent: also, submitAs: "submitted" });
    const reason = { status: "submitted", $duplicateOf: ID, duplicate_reason: "Another team" };
    expect((await again(reason)).conflict?.alsoSent).toBe(also); // the status changed while the first question was open
    expect(rows()).toHaveLength(2);
    expect(await again({ ...reason, $allowDuplicate: "submitted" })).toEqual({ ok: true, open: expect.any(String) });
  });
  it("shows the one that another tab saved at the same moment", async () => {
    const saved = rows().pop()!;
    db.refuse = (_, change) => (change === "insert" ? (rows().push(saved), "23505") : null);
    expect((await again()).conflict).toMatchObject({ mode: "create", kind: "active", id: ID });
    expect(rows()).toHaveLength(1);
  });
  it("passes on what the database says when the first one changed meanwhile", async () => {
    db.refuse = (_, change) => (change === "insert" ? "P0001" : null);
    expect(await again({ $duplicateOf: ID, duplicate_reason: "Another team" })).toEqual({ error: "refused by the test" });
  });
  it("saves nothing when it cannot check", async () => {
    db.refuse = (_, change) => (change === "read" ? "57014" : null);
    expect(await again()).toEqual({ error: "We couldn't check for an existing submission. Nothing was saved. Try again. Reference: abcd1234" });
    db.refuse = () => null;
    expect(rows()).toHaveLength(1);
  });
});

describe("a change that would make two active submissions through one vendor", () => {
  const edit = (more: Record<string, string>) => updateSubmission({}, form({ id: ID, vendor_id: VENDOR, $status_before: String(submission().status), $version: SEEN_AT, status: String(submission().status), ...more }));
  beforeEach(() => {
    rows().push({ id: OTHER, job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, job: { title: "Data Engineer" }, rate: null, rtr: "pending", status: "submitted", submitted_at: SENT_AT, created_at: SENT_AT });
  });
  const conflict = { conflict: { mode: "update", kind: "active", id: OTHER, vendor: "Apex" } };

  it("is refused when the vendor changes, and no reason helps", async () => {
    expect(await edit({ vendor_id: OTHER })).toMatchObject(conflict);
    expect(await edit({ vendor_id: OTHER, $duplicateOf: OTHER, duplicate_reason: "Another team" })).toMatchObject(conflict);
    expect(submission().vendor_id).toBe(VENDOR);
  });
  it("is refused when a closed one is reopened", async () => {
    Object.assign(submission(), { vendor_id: OTHER, status: "withdrawn" });
    expect(await edit({ vendor_id: OTHER, status: "prospect" })).toMatchObject(conflict);
    expect(submission().status).toBe("withdrawn");
  });
  it("is explained too when only the database sees it", async () => {
    db.refuse = (_, change) => (change === "update" ? "23505" : null);
    Object.assign(submission(), { vendor_id: OTHER, duplicate_reason: "Another team", status: "withdrawn" });
    expect(await edit({ vendor_id: OTHER, status: "prospect" })).toMatchObject(conflict);
  });
  it("lets a closed exception be reopened: its reason was given", async () => {
    Object.assign(submission(), { vendor_id: OTHER, duplicate_reason: "Another team", status: "withdrawn" });
    expect(await edit({ vendor_id: OTHER, status: "prospect" })).toEqual({ ok: true });
  });
  it("only warns when the one through the new vendor is closed", async () => {
    rows()[1]!.status = "rejected";
    expect(await edit({ vendor_id: OTHER })).toMatchObject({ conflict: { mode: "update", kind: "closed", id: OTHER } });
    expect(submission().vendor_id).toBe(VENDOR);
    expect(await edit({ vendor_id: OTHER, $again: OTHER })).toEqual({ ok: true });
    expect(submission().vendor_id).toBe(OTHER);
  });
  it("does not ask when neither vendor nor status changes", async () => {
    submission().vendor_id = OTHER; // an exception from before
    expect(await edit({ vendor_id: OTHER, notes: "Typed" })).toEqual({ ok: true });
  });
});

describe("the date sent, from the form without a date, job search off", () => {
  const move = (status: string) => updateSubmission({}, form({ id: ID, status, $status_before: String(submission().status), vendor_id: VENDOR, $version: SEEN_AT }));
  it.each(["rejected", "withdrawn"])("does not appear when an unsent submission is %s", async (status) => {
    expect(await move(status)).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status, submitted_at: null });
  });
  it.each(["rejected", "withdrawn", "offer"])("stays when a sent submission becomes %s", async (status) => {
    Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT });
    expect(await move(status)).toEqual({ ok: true });
    expect(submission().submitted_at).toBe(SENT_AT);
  });
  it("is today for a status that means it was sent, and is cleared by Prospect", async () => {
    await move("screening");
    expect(submission().submitted_at).toEqual(expect.any(String));
    await move("prospect");
    expect(submission().submitted_at).toBeNull();
  });
});

describe("the date sent without the fields of the job search", () => {
  it("is kept, and going back to Prospect clears the confirmation with it", async () => {
    Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT, confirmed_on: "2026-01-04" });
    const save = (status: string) => updateSubmission({}, form({ id: ID, vendor_id: VENDOR, $status_before: "submitted", $version: SEEN_AT, status, sent_on: "2026-01-02" }));
    expect(await save("submitted")).toEqual({ ok: true });
    expect(submission()).toMatchObject({ submitted_at: SENT_AT, confirmed_on: "2026-01-04" });
    expect(await save("prospect")).toEqual({ ok: true });
    expect(submission()).toMatchObject({ submitted_at: null, confirmed_on: null });
  });
});

describe("entries logged on a submission", () => {
  const entry = (id: string, links: Row) => ({ company_id: null, contact_id: null, job_id: null, submission_id: ID, id, ...links });
  const linked = () => db.tables.activities!.filter((a) => a.submission_id === ID).map((a) => a.id);
  const remove = () => deleteSubmission({}, form({ id: ID }));
  beforeEach(() => {
    db.tables.activities = [entry("alone", {}), entry("contact", { contact_id: "c1" }), entry("job", { job_id: JOB })];
    db.tables.jobs = [{ id: JOB }];
  });

  it("stay when they also belong elsewhere and the submission is deleted", async () => {
    await expect(remove()).rejects.toThrow(`redirect /app/jobs/${JOB}`); // its page is gone
    expect(db.tables.submissions).toHaveLength(0);
    expect(linked()).toEqual(["alone"]);
  });
  it("keep their link when the submission was sent, and it stays", async () => {
    submission().submitted_at = SENT_AT;
    expect((await remove()).error).toMatch(/^A submission that was sent cannot be deleted/);
    expect(linked()).toHaveLength(3);
  });
  it("stop the delete when they cannot be detached", async () => {
    db.refuse = (table) => (table === "activities" ? "57014" : null);
    expect((await remove()).error).toMatch(/^Nothing was deleted\./);
    expect(db.tables.submissions).toHaveLength(1);
  });
});

describe("first contact and the end of a right to represent", () => {
  const save = (more: Record<string, string>) =>
    updateSubmission({}, form({ id: ID, vendor_id: VENDOR, $status_before: "prospect", $version: SEEN_AT, status: "prospect", rtr: "not_requested", contacted_on: "", ...more }));
  const add = (more: Record<string, string>) => {
    db.tables.submissions = [];
    return createSubmission({}, form({ job_id: JOB, vendor_id: VENDOR, ...more }));
  };
  const today = new Date().toISOString().slice(0, 10);

  it("saves the day of the first contact, and keeps its time while the day is the same", async () => {
    expect(await save({ contacted_on: "2026-01-05" })).toEqual({ ok: true });
    expect(submission().contacted_at).toBe("2026-01-05T12:00:00.000Z");
    submission().contacted_at = SENT_AT;
    expect(await save({ contacted_on: "2026-01-02" })).toEqual({ ok: true });
    expect(submission().contacted_at).toBe(SENT_AT);
    expect(await save({ contacted_on: "" })).toEqual({ ok: true });
    expect(submission().contacted_at).toBeNull();
    expect(submission()).not.toHaveProperty("contacted_on");
  });
  it("saves today as now, also for a new submission", async () => {
    expect(await add({ contacted_on: today })).toEqual({ ok: true, open: expect.any(String) });
    expect(Math.abs(Date.parse(String(submission().contacted_at)) - Date.now())).toBeLessThan(5000);
  });
  it("refuses a day in the future and a contact without a vendor", async () => {
    expect((await save({ contacted_on: "2999-01-01" })).fieldErrors).toEqual({ contacted_on: "The first contact cannot be in the future" });
    expect((await save({ contacted_on: "2026-01-05", vendor_id: "" })).fieldErrors).toEqual({ contacted_on: "Choose a vendor, or leave this empty" });
    expect(submission().contacted_at).toBeUndefined();
  });
  it("lets a submission whose vendor was deleted keep the day", async () => {
    Object.assign(submission(), { vendor_id: null, contacted_at: SENT_AT });
    expect(await save({ contacted_on: "2026-01-02", vendor_id: "" })).toEqual({ ok: true });
    expect(submission().contacted_at).toBe(SENT_AT);
  });
  it("keeps the expiry only while the RTR is signed", async () => {
    expect(await save({ rtr: "signed", rtr_expires_on: "2027-02-01" })).toEqual({ ok: true });
    expect(submission().rtr_expires_on).toBe("2027-02-01");
    for (const rtr of ["pending", "not_requested", "declined"]) {
      submission().rtr_expires_on = "2027-02-01";
      expect(await save({ rtr, rtr_expires_on: "2027-02-01" })).toEqual({ ok: true });
      expect(submission().rtr_expires_on).toBeNull();
    }
    expect(await add({ rtr: "pending", rtr_expires_on: "2027-02-01" })).toEqual({ ok: true, open: expect.any(String) });
    expect(submission().rtr_expires_on).toBeNull();
  });
  it("leaves both alone when the form does not have them", async () => {
    Object.assign(submission(), { rtr: "signed", rtr_expires_on: "2027-02-01", contacted_at: SENT_AT });
    expect(await updateSubmission({}, form({ id: ID, vendor_id: VENDOR, $status_before: "prospect", $version: SEEN_AT, status: "prospect", rtr: "signed" }))).toEqual({ ok: true });
    expect(submission()).toMatchObject({ rtr_expires_on: "2027-02-01", contacted_at: SENT_AT });
  });
});

describe("the short forms on the page of a submission", () => {
  const seen = { id: ID, $status_before: "prospect", $version: SEEN_AT };
  it("save their own fields only", async () => {
    Object.assign(submission(), { notes: "Old", next_step: "Call" });
    expect(await saveNotes({}, form({ ...seen, notes: "New", status: "accepted", next_step: "Changed" }))).toEqual({ ok: true });
    expect(submission()).toMatchObject({ notes: "New", next_step: "Call", status: "prospect" });
    expect(await saveNextStep({}, form({ ...seen, next_step: "Write", follow_up_on: "2027-01-05", notes: "Changed" }))).toEqual({ ok: true });
    expect(submission()).toMatchObject({ notes: "New", next_step: "Write", follow_up_on: "2027-01-05" });
  });
  it("save nothing when the submission changed meanwhile, is gone, or the form is damaged", async () => {
    submission().updated_at = "2026-01-01T10:00:00.123457+00:00";
    expect((await saveNotes({}, form({ ...seen, notes: "New" }))).error).toMatch(/^Nothing was saved: this submission changed/);
    submission().status = "submitted";
    expect((await saveNotes({}, form({ ...seen, notes: "New" }))).error).toMatch(/^Nothing was saved: the status changed to Submitted/);
    expect((await saveNotes({}, form({ id: ID, notes: "New" }))).error).toMatch(/^Nothing was saved/);
    expect(submission().notes).toBeNull();
    db.tables.submissions = [];
    expect((await saveNextStep({}, form({ ...seen, next_step: "x" }))).error).toBe("That no longer exists. Refresh the page.");
  });
  it("say it when the save fails", async () => {
    db.refuse = (_, change) => (change === "update" ? "57014" : null);
    expect((await saveNotes({}, form({ ...seen, notes: "New" }))).error).toMatch(/^Nothing was saved\./);
  });
  it("record a follow-up without the job search, and say when the next one is", async () => {
    db.tables.search_preferences = [];
    const state = await followedUp({}, form({ id: ID }));
    const next = String(submission().follow_up_on);
    expect(Date.parse(next) - Date.parse(new Date().toISOString().slice(0, 10))).toBe(7 * 86_400_000);
    expect(state).toEqual({ ok: true, message: expect.stringMatching(/^Follow-up recorded\. Next one on [A-Z][a-z]{2} \d+(, \d{4})?\.$/) });
  });
});

describe("a second vendor gets the RTR, in a form", () => {
  const save = (more: Record<string, string>) => updateSubmission({}, form({ id: ID, vendor_id: VENDOR, status: "prospect", $status_before: "prospect", $version: SEEN_AT, ...more }));
  beforeEach(() => {
    Object.assign(submission(), { rtr: "not_requested", rtr_expires_on: null });
    rows().push({ id: "other", job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "prospect", submitted_at: null, rtr: "signed", rtr_expires_on: null, created_at: SEEN_AT });
  });
  it("asks, and saves with the answer to exactly this question", async () => {
    const asked = await save({ rtr: "signed" });
    expect(asked.fieldErrors).toEqual({ duplicate: expect.stringMatching(/^Apex has your signed right/), rtrAlso: expect.any(String) });
    expect(await save({ rtr: "signed", $allowDuplicate: "prospect" })).toEqual(asked);
    expect(submission().rtr).toBe("not_requested");
    const answer = { $rtrAlso: asked.fieldErrors!.rtrAlso! };
    rows()[1]!.rtr_expires_on = "2999-01-01"; // it changed since
    expect((await save({ rtr: "signed", ...answer })).fieldErrors).toHaveProperty("rtrAlso");
    rows()[1]!.rtr_expires_on = null;
    expect(await save({ rtr: "signed", ...answer })).toEqual({ ok: true });
  });
  it("does not ask again about one that was signed, whatever else is edited", async () => {
    submission().rtr = "signed";
    expect(await save({ rtr: "signed", notes: "New" })).toEqual({ ok: true });
  });
  it("asks for a new one too, next to the question about the same vendor", async () => {
    Object.assign(submission(), { status: "withdrawn", vendor: { name: "Vendor A" } });
    const asked = await again({ rtr: "signed" });
    expect(asked.conflict).toMatchObject({ kind: "closed", rtrAlso: expect.stringMatching(/^Apex has/) });
    expect((await again({ rtr: "signed", $again: ID })).conflict).toBeDefined();
    expect(await again({ rtr: "signed", $again: ID, $rtrAlso: asked.conflict!.rtrAlso! })).toMatchObject({ ok: true });
  });
});

describe("a new vendor in the form of a submission", () => {
  const companies = () => db.tables.companies!;
  let alike: Row[] = [];
  const add = (name: string, more: Record<string, string> = {}) => createSubmission({}, form({ job_id: JOB, vendor_id: "new", new_vendor: name, status: "prospect", ...more }));
  beforeEach(async () => {
    alike = [];
    rows().length = 0;
    db.tables.company_list = [];
    const { from } = await import("./_lib/test-support");
    vi.mocked(requireUser).mockResolvedValue({ supabase: { from, rpc: async () => ({ data: alike, error: null }) }, user: { id: "u1" } } as never);
    Object.assign(companies()[0]!, { kind: "vendor", relationship: null, archived_at: null });
  });
  it("is added with the submission", async () => {
    expect(await add(" NewStaff ", { contacted_on: "2026-01-01" })).toMatchObject({ ok: true, message: "Submission added. NewStaff is now in your vendors." });
    expect(companies()[1]).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: "NewStaff", kind: "vendor", user_id: "u1" });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ vendor_id: companies()[1]!.id, contacted_at: expect.any(String) });
    expect(rows()[0]).not.toHaveProperty("new_vendor");
  });
  it("needs a name, and the name alone does nothing", async () => {
    expect((await add("  ")).fieldErrors).toHaveProperty("new_vendor");
    expect(await add("NewStaff", { vendor_id: VENDOR })).toMatchObject({ ok: true });
    expect(companies()).toHaveLength(1);
  });
  it("uses the one with the same name, and then asks what it asks for any vendor", async () => {
    expect(await add("vendor a")).toMatchObject({ ok: true });
    expect(rows()[0]!.vendor_id).toBe(VENDOR);
    expect((await add("VENDOR A")).conflict).toMatchObject({ kind: "active" });
    expect(companies()).toHaveLength(1);
  });
  it("brings an archived one back only when asked to, and only when nothing else is open", async () => {
    companies()[0]!.archived_at = SEEN_AT;
    const asked = await add("Vendor A");
    expect(asked.vendorQuestion).toMatchObject({ text: "You have this vendor already, and it is archived. Nothing was saved yet.", found: [{ use: { label: "Bring back and use Vendor A" } }] });
    const answer = { $vendorAnswer: asked.vendorQuestion!.found[0]!.use!.value };
    rows().push({ id: "other", job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "submitted", submitted_at: SENT_AT, rtr: "not_requested", created_at: SEEN_AT });
    const sent = await add("Vendor A", { ...answer, status: "submitted" });
    expect(sent).toMatchObject({ vendorAnswer: answer.$vendorAnswer, fieldErrors: { duplicateStatus: "submitted" } });
    expect(companies()[0]!.archived_at).toBe(SEEN_AT);
    expect(await add("Vendor A", { ...answer, status: "submitted", $allowDuplicate: "submitted" })).toMatchObject({ ok: true });
    expect(companies()[0]!.archived_at).toBeNull();
  });
  it("asks about one marked as do not use", async () => {
    companies()[0]!.relationship = "avoid";
    expect((await add("Vendor A")).error).toMatch(/do not use/);
  });
  it("asks about a similar one. Its answer counts for this name only, and for no other question", async () => {
    alike = [{ id: VENDOR, name: "Vendor A", kind: "vendor", archived: false, reason: "Similar name" }, { id: OTHER, name: "Vendor", kind: "client", archived: false, reason: "Similar name" }];
    const asked = await add("Vendor A Inc");
    expect(asked.vendorQuestion!.found.map((f) => f.use?.label)).toEqual(["Use Vendor A", undefined]);
    expect(await add("Vendor A Inc", { $allowDuplicate: "1" })).toEqual(asked);
    const [use, fresh] = [asked.vendorQuestion!.found[0]!.use!.value, asked.vendorQuestion!.add!];
    expect(await add("Vendor A Ltd", { $vendorAnswer: fresh })).toHaveProperty("vendorQuestion");
    expect(await add("Vendor A Inc", { $vendorAnswer: use.replace(VENDOR, OTHER) })).toHaveProperty("vendorQuestion"); // a client, or somebody else's
    expect(await add("Vendor A Inc", { $vendorAnswer: use })).toMatchObject({ ok: true });
    expect([companies().length, rows()[0]!.vendor_id]).toEqual([1, VENDOR]);
    expect(await add("Vendor A Inc", { $vendorAnswer: fresh })).toMatchObject({ ok: true });
    expect(companies()).toHaveLength(2);
  });
  it("says what was saved when the submission was not, and a second try adds nothing twice", async () => {
    db.refuse = (table, change) => (table === "submissions" && change === "insert" ? "57014" : null);
    expect((await add("NewStaff")).error).toMatch(/^NewStaff is now in your vendors, but the submission was not saved\. Try again\./);
    db.refuse = () => null;
    expect(await add("NewStaff")).toMatchObject({ ok: true });
    expect([companies().length, rows().length]).toEqual([2, 1]);
  });
  it("saves nothing when the vendors cannot be read or it was added at the same moment", async () => {
    db.refuse = (table) => (table === "companies" ? "57014" : null);
    expect((await add("NewStaff")).error).toMatch(/^We couldn't check your vendors\. Nothing was saved\./);
    db.refuse = (table, change) => (table === "companies" && change === "insert" ? "23505" : null);
    expect((await add("NewStaff")).error).toMatch(/a moment ago\. The submission was not saved/);
    expect(rows()).toHaveLength(0);
  });
});
