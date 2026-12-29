import { beforeEach, describe, expect, it, vi } from "vitest";
import { ID, JOB, SENT_AT, VENDOR, db, form, startEachTest, submission, type Row } from "./_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`redirect ${path}`); }) }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { jobSearchEnabled } = await import("@/lib/env");
const { deleteSubmission, setSubmissionStatus, updateSubmission } = await import("./submission-actions");

startEachTest();

describe.each([false, true])("updateSubmission, job search %s", (search) => {
  const save = (before: string, status: string, more: Record<string, string> = {}) =>
    updateSubmission({}, form({ id: ID, job_id: JOB, vendor_id: VENDOR, $status_before: before, status, notes: "Typed", ...(search ? { sent_on: "", confirmed_on: "" } : {}), ...more }));
  const send = () => Object.assign(submission(), { status: "submitted", submitted_at: SENT_AT });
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
    expect(await save("submitted", "interviewing", search ? { sent_on: "2026-01-02" } : {})).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "interviewing", submitted_at: SENT_AT, notes: "Typed" });
  });
  it("still sets a sent submission back to Prospect on purpose", async () => {
    send();
    expect(await save("submitted", "prospect", search ? { sent_on: "2026-01-02" } : {})).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("says so when the submission is gone", async () => {
    db.meanwhile = () => (db.tables.submissions = []);
    expect(await save("prospect", "prospect")).toEqual({ error: "That no longer exists. Refresh the page." });
  });
});

describe("a job that was already sent through another vendor", () => {
  const OTHER = "6f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  const move = (status: string, more: Record<string, string> = {}) =>
    setSubmissionStatus({}, form({ id: ID, status, $status_before: String(submission().status), ...more }));
  const asks = { fieldErrors: { duplicate: expect.stringMatching(/^Already sent by Apex\./), duplicateStatus: "submitted" } };
  beforeEach(() => {
    db.tables.submissions!.push({ id: "other", job_id: JOB, vendor_id: OTHER, vendor: { name: "Apex" }, status: "interviewing", submitted_at: SENT_AT });
  });

  it("asks before the status becomes sent, and saves nothing", async () => {
    expect(await move("submitted")).toMatchObject(asks);
    expect(submission()).toMatchObject({ status: "prospect", submitted_at: null });
  });
  it("saves as usual once confirmed, although the list shows the old status again", async () => {
    expect(await move("prospect", { $allowDuplicate: "submitted" })).toEqual({ ok: true });
    expect(submission()).toMatchObject({ status: "submitted", submitted_at: expect.any(String) });
  });
  it("refuses when the status changed elsewhere meanwhile, also after Save anyway", async () => {
    const changed = { error: expect.stringMatching(/^Nothing was saved: the status changed to Rejected/) };
    submission().status = "rejected";
    expect(await move("prospect", { $status_before: "prospect", $allowDuplicate: "submitted" })).toEqual(changed);
    submission().status = "prospect";
    db.meanwhile = () => (submission().status = "rejected");
    expect(await move("withdrawn")).toEqual(changed);
    expect(submission().status).toBe("rejected");
  });
  it("asks in the edit form too", async () => {
    const values = { id: ID, job_id: JOB, vendor_id: VENDOR, $status_before: "prospect", status: "submitted" };
    expect(await updateSubmission({}, form(values))).toMatchObject(asks);
    expect(submission().status).toBe("prospect");
    expect(await updateSubmission({}, form({ ...values, $allowDuplicate: "submitted" }))).toEqual({ ok: true });
    expect(submission().status).toBe("submitted");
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

describe("entries logged on a submission", () => {
  const entry = (id: string, links: Row) => ({ company_id: null, contact_id: null, job_id: null, submission_id: ID, id, ...links });
  const linked = () => db.tables.activities!.filter((a) => a.submission_id === ID).map((a) => a.id);
  const remove = () => deleteSubmission({}, form({ id: ID }));
  beforeEach(() => {
    db.tables.activities = [entry("alone", {}), entry("contact", { contact_id: "c1" }), entry("job", { job_id: JOB })];
    db.tables.jobs = [{ id: JOB }];
  });

  it("stay when they also belong elsewhere and the submission is deleted", async () => {
    expect(await remove()).toEqual({ ok: true });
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
