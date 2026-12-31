import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, SEEN_AT, startEachTest, type Row } from "../_lib/test-support";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/log", async (original) => ({ ...(await original<typeof import("@/lib/log")>()), logError: () => "abcd1234" }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ jobSearchEnabled: vi.fn() }));
vi.mock("@/lib/request-timezone", () => ({ getTimeZone: async () => "UTC" }));
const { bulkFollowUp, bulkMove } = await import("./bulk-actions");

startEachTest();
const id = (n: number) => `3f1c2d4e-5a6b-4c7d-8e9f-${String(n).padStart(12, "0")}`;
const add = (n: number, pipeline_stage: string, status: string, more: Row = {}) => {
  const row = { id: id(n), pipeline_stage, status, updated_at: SEEN_AT, rtr: "not_requested", contacted_at: null, submitted_at: null, follow_up_on: null, vendor_id: "v", vendor_name: "TechStaff", job_title: `Job ${n}`, ...more };
  db.tables.submissions!.push(row);
  return row;
};
const send = (stage: string, ...items: string[]) => {
  const f = new FormData();
  f.set("stage", stage);
  for (const i of items) f.append("item", i);
  return f;
};
beforeEach(() => {
  // The view shows the same rows as the table.
  db.tables.submissions = [];
  db.tables.submission_list = db.tables.submissions;
});

describe("changing the status of several", () => {
  it("changes what it can and says of each other one why not", async () => {
    const rows = [add(1, "submitted", "submitted", { submitted_at: "2026-01-02" }), add(2, "new", "prospect"), add(3, "hired", "accepted"), add(4, "offer", "offer")];
    const state = await bulkMove({}, send("withdrawn", `${id(1)}:submitted`, `${id(2)}:new`, `${id(3)}:hired`, `${id(4)}:interview`, `${id(9)}:new`));
    expect(state).toEqual({
      ok: true,
      message: "2 submissions withdrawn. 3 were not changed:",
      skipped: ["Job 3 via TechStaff: it is Hired. Change that on its own", "Job 4 via TechStaff: its status changed to Offer meanwhile", "1 no longer exists"],
      failed: [id(3), id(4)],
    });
    expect(rows.map((r) => r.status)).toEqual(["withdrawn", "withdrawn", "accepted", "offer"]);
    expect(rows[0]!.submitted_at).toBe("2026-01-02");
    expect(rows[1]!.submitted_at).toBeNull();
  });
  it("notices a change between reading and saving", async () => {
    const row = add(1, "new", "prospect");
    db.meanwhile = () => Object.assign(row, { status: "offer", pipeline_stage: "offer" });
    expect(await bulkMove({}, send("rejected", `${id(1)}:new`))).toMatchObject({ message: "Nothing was saved. 1 was not changed:", skipped: ["Job 1 via TechStaff: its status changed to Offer meanwhile"], failed: [id(1)] });
    expect(row.status).toBe("offer");
  });
  it("does not replace a first contact recorded between reading and saving", async () => {
    const row = add(1, "new", "prospect");
    db.meanwhile = () => Object.assign(row, { contacted_at: "2026-12-01T18:00:00Z" });
    expect(await bulkMove({}, send("vendor_contacted", `${id(1)}:new`))).toMatchObject({ failed: [id(1)], skipped: ["Job 1 via TechStaff: it was changed meanwhile"] });
    expect(row).toMatchObject({ contacted_at: "2026-12-01T18:00:00Z" });
  });
  it("does not contact a vendor after another edit makes a submission direct", async () => {
    const row = add(1, "new", "prospect");
    db.meanwhile = () => Object.assign(row, { vendor_id: null, vendor_name: null, updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await bulkMove({}, send("rtr_pending", `${id(1)}:new`))).toMatchObject({ failed: [id(1)], skipped: ["Job 1 via TechStaff: it was changed meanwhile"] });
    expect(row).toMatchObject({ vendor_id: null, contacted_at: null, rtr: "not_requested", status: "prospect" });
  });
  it.each(["2026-12-02T18:00:00Z", null])("keeps a concurrent correction or removal of a recorded contact date (%s)", async (corrected) => {
    const row = add(1, "vendor_contacted", "prospect", { contacted_at: "2026-12-01T18:00:00Z" });
    db.meanwhile = () => Object.assign(row, { contacted_at: corrected, updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await bulkMove({}, send("rtr_pending", `${id(1)}:vendor_contacted`))).toMatchObject({ failed: [id(1)] });
    expect(row).toMatchObject({ contacted_at: corrected, rtr: "not_requested" });
  });
  it("saves the unchanged member of a batch and reports a stale member separately", async () => {
    const [stale, unchanged] = [add(1, "new", "prospect"), add(2, "new", "prospect")];
    db.meanwhile = () => Object.assign(stale!, { vendor_id: null, vendor_name: null, updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await bulkMove({}, send("rtr_pending", `${id(1)}:new`, `${id(2)}:new`))).toMatchObject({
      message: "1 submission moved to RTR pending. 1 was not changed:", failed: [id(1)],
    });
    expect(stale).toMatchObject({ vendor_id: null, rtr: "not_requested", contacted_at: null });
    expect(unchanged).toMatchObject({ vendor_id: "v", rtr: "pending" });
  });
  it("says which ones were not saved when the database refuses", async () => {
    add(1, "new", "prospect");
    db.refuse = (_, change) => (change === "update" ? "57014" : null);
    expect(await bulkMove({}, send("rejected", `${id(1)}:new`))).toMatchObject({ message: "Nothing was saved. 1 was not changed:", skipped: ["Job 1 via TechStaff: it could not be saved. Reference: abcd1234"] });
  });
  it("takes no other status, no foreign text and no more than 100", async () => {
    const row = add(1, "new", "prospect");
    for (const to of ["submitted", "interview", "offer", "hired", "new", "rtr_signed", ""]) expect(await bulkMove({}, send(to, `${id(1)}:new`))).toEqual({ error: "Choose a status from the list." });
    for (const items of [[], ["x:new"], [id(1)], [`${id(1)}:none`], Array.from({ length: 101 }, (_, i) => `${id(i)}:new`)]) expect(await bulkMove({}, send("rejected", ...items))).toEqual({ error: "Select 1 to 100 submissions." });
    expect(row.status).toBe("prospect");
  });
  it("counts the same submission once", async () => {
    add(1, "new", "prospect");
    expect((await bulkMove({}, send("rtr_pending", `${id(1)}:new`, `${id(1)}:new`))).message).toBe("1 submission moved to RTR pending.");
  });
});

describe("setting a follow-up date for several", () => {
  const set = (day: string, ...items: string[]) => {
    const f = send("", ...items);
    f.set("day", day);
    return bulkFollowUp({}, f);
  };
  it("leaves out closed ones and names them", async () => {
    const rows = [add(1, "submitted", "submitted"), add(2, "rejected", "rejected")];
    expect(await set("2027-01-05", `${id(1)}:submitted`, `${id(2)}:rejected`)).toEqual({
      ok: true, message: "Follow-up date set for 1 submission. 1 was not changed:", skipped: ["Job 2 via TechStaff: it is Rejected"], failed: [id(2)],
    });
    expect(rows.map((r) => r.follow_up_on)).toEqual(["2027-01-05", null]);
  });
  it("does not overwrite a concurrently changed follow-up date", async () => {
    const row = add(1, "submitted", "submitted", { follow_up_on: "2027-01-03" });
    db.meanwhile = () => Object.assign(row, { follow_up_on: "2027-01-10", updated_at: "2026-01-01T10:00:00.123457+00:00" });
    expect(await set("2027-01-05", `${id(1)}:submitted`)).toMatchObject({ failed: [id(1)], skipped: ["Job 1 via TechStaff: it was changed meanwhile"] });
    expect(row.follow_up_on).toBe("2027-01-10");
  });
  it("needs a date that exists", async () => {
    add(1, "submitted", "submitted");
    expect(await set("", `${id(1)}:submitted`)).toMatchObject({ fieldErrors: { day: "Choose a date." } });
    expect(await set("2027-02-30", `${id(1)}:submitted`)).toMatchObject({ fieldErrors: { day: "Enter a valid date" } });
  });
});
