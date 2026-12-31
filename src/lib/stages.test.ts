import { describe, expect, it } from "vitest";
import type { RtrStatus, SubmissionStatus } from "./domain";
import { furthestSubmission, MOVES, moveLabel, moveOf, moveQuestion, movesFor, moveSummary, onlyStage, stageChange, stagesNamed, stagesShown, statusLabel, STAGES, STAGE_LABEL, type Movable, type Move } from "./stages";

describe("stages", () => {
  it("have ten labels, all different", () => {
    expect(STAGES).toHaveLength(10);
    expect(new Set(STAGES.map((s) => STAGE_LABEL[s])).size).toBe(10);
  });

  it.each([
    ["interview", ["interview"]],
    ["INTERVIEW", ["interview"]],
    ["  rtr   pending ", ["rtr_pending"]],
    ["rtr", ["rtr_pending", "rtr_signed"]],
    ["signed rtr", ["rtr_signed"]],
    ["reject", ["rejected"]],
    ["opportunity", ["new"]],
  ])("%s means %j", (typed, stages) => {
    expect(stagesNamed(typed)).toEqual(stages);
  });

  // A stage that fits brings every submission in it, so a few letters or one fitting word among others must not count.
  it.each(["", "  ", "in", "r", "view", "interview apex", "rtr_", "%", "*", ".*", "(", "java"])("%j names no stage", (typed) => {
    expect(stagesNamed(typed)).toEqual([]);
  });
});

/** As the database works it out: submissions.pipeline_stage in 20261230100000_submission_workflow.sql. tests/e2e/board.mjs moves one there for real. */
function stageOf(s: { status: SubmissionStatus; rtr: RtrStatus; contacted_at: string | null }): Movable["pipeline_stage"] {
  const sent = { submitted: "submitted", screening: "submitted", interviewing: "interview", offer: "offer", accepted: "hired", rejected: "rejected", withdrawn: "withdrawn" } as const;
  if (s.status !== "prospect") return sent[s.status];
  return s.rtr === "signed" ? "rtr_signed" : s.rtr === "pending" ? "rtr_pending" : s.rtr === "declined" || s.contacted_at ? "vendor_contacted" : "new";
}
const AT = "2027-01-10T15:00:00.000Z";
const SENT = "2026-12-03T10:00:00+00:00";
const CALLED = "2026-12-01T10:00:00+00:00";
const at = (more: Partial<Movable> = {}): Movable => {
  const s = { status: "prospect" as const, rtr: "not_requested" as const, rtr_expires_on: null, contacted_at: null, submitted_at: null, confirmed_on: null, vendor_id: "v", ...more };
  return { ...s, pipeline_stage: stageOf(s) };
};
const prospects = [at(), at({ contacted_at: CALLED }), at({ rtr: "declined" }), at({ rtr: "pending" }), at({ rtr: "signed", rtr_expires_on: "2027-01-15", contacted_at: CALLED })];
const later = (["submitted", "screening", "interviewing", "offer", "accepted", "rejected", "withdrawn"] as const).flatMap((status) => [
  at({ status, submitted_at: SENT }), at({ status, submitted_at: SENT, confirmed_on: "2026-12-04", rtr: "signed", rtr_expires_on: "2027-01-15", contacted_at: CALLED }), at({ status, rtr: "declined" }),
]);
const every = [...prospects, ...later];

describe("stageChange", () => {
  it("leads from every state to the stage that was asked for, or says that it is there", () => {
    for (const now of every)
      for (const to of MOVES) {
        const change = stageChange(to, now, AT);
        if (moveOf(now) === to) expect(change).toBeNull();
        else if (!change || "error" in change) expect.unreachable(`${moveOf(now)} to ${to}`);
        else expect(moveOf(at({ ...now, ...change.values })), `${moveOf(now)} to ${to}`).toBe(to);
      }
  });
  it("writes the status, RTR and the first contact, and what falls away with them, and nothing else", () => {
    const allowed = ["status", "rtr", "rtr_expires_on", "contacted_at", "submitted_at", "confirmed_on"];
    for (const now of every)
      for (const to of MOVES) {
        const change = stageChange(to, now, AT);
        if (change && "values" in change) expect(Object.keys(change.values).filter((k) => !allowed.includes(k))).toEqual([]);
      }
  });
  it("only names what really changes, so that the history has no empty lines", () => {
    for (const now of every)
      for (const to of MOVES) {
        const change = stageChange(to, now, AT);
        if (change && "values" in change) for (const [k, v] of Object.entries(change.values)) expect(v, `${moveOf(now)} to ${to}: ${k}`).not.toBe(now[k as keyof Movable]);
      }
  });
  it("never gives a stage before Submitted a date sent, and takes it back only there", () => {
    for (const now of every)
      for (const to of MOVES) {
        const change = stageChange(to, now, AT);
        if (!change || "error" in change) continue;
        const unsent = ["new", "vendor_contacted", "rtr_pending", "rtr_signed"].includes(to);
        const after = { ...now, ...change.values };
        if (unsent) expect([after.status, after.submitted_at, after.confirmed_on]).toEqual(["prospect", null, null]);
        else expect([after.submitted_at, after.confirmed_on, after.rtr, after.rtr_expires_on, after.contacted_at]).toEqual([now.submitted_at, now.confirmed_on, now.rtr, now.rtr_expires_on, now.contacted_at]);
      }
  });
  it("keeps the day of the first contact, and a refusal of RTR", () => {
    expect(stageChange("rtr_pending", at({ contacted_at: CALLED }), AT)).toEqual({ values: { rtr: "pending" } });
    expect(stageChange("rtr_signed", at(), AT)).toEqual({ values: { rtr: "signed", contacted_at: AT } });
    expect(stageChange("vendor_contacted", at({ status: "submitted", rtr: "declined", submitted_at: SENT }), AT)).toEqual({ values: { status: "prospect", submitted_at: null, contacted_at: AT } });
    expect(stageChange("new", at({ rtr: "pending", contacted_at: CALLED }), AT)).toEqual({ values: { rtr: "not_requested", contacted_at: null } });
  });
  it("has no RTR stages for a direct application, and does not offer them", () => {
    const direct = at({ vendor_id: null });
    for (const to of ["vendor_contacted", "rtr_pending", "rtr_signed"] as const) expect(stageChange(to, direct, AT)).toEqual({ error: expect.stringContaining("without a vendor") });
    expect(movesFor(direct)).toEqual(["new", "submitted", "screening", "interview", "offer", "hired", "rejected", "withdrawn"]);
    expect(movesFor(at())).toEqual(MOVES);
    // Its vendor was deleted: where it stands is in the list.
    expect(movesFor(at({ vendor_id: null, rtr: "signed" }))).toContain("rtr_signed");
  });
  it("offers screening right below Submitted", () => {
    expect(MOVES.map(moveLabel).slice(4, 7)).toEqual(["Submitted", "Submitted: screening", "Interview"]);
    expect(MOVES).toHaveLength(11);
  });
});

describe("moveQuestion", () => {
  const words = { vendor: "Apex", company: "Acme", day: (v: string) => v.slice(5, 10) };
  const ask = (to: Move, now: Partial<Movable>, more: Partial<Parameters<typeof moveQuestion>[2]> = {}) => moveQuestion(to, at(now), { ...words, ...more })?.split("\n") ?? null;
  const sent = { status: "submitted" as const, submitted_at: SENT, rtr: "signed" as const };

  it.each<[Move, Partial<Movable>]>([
    ["vendor_contacted", {}], ["rtr_pending", {}], ["rtr_signed", { rtr: "pending" }], ["vendor_contacted", { rtr: "pending" }], ["new", { contacted_at: CALLED }],
    ["screening", sent], ["interview", sent], ["offer", sent], ["submitted", { ...sent, status: "screening" }], ["submitted", { ...sent, status: "offer" }],
  ])("does not ask before an ordinary move to %s", (to, now) => expect(ask(to, now)).toBeNull());

  it.each(["submitted", "screening", "interview", "offer"] as const)("asks before the first one that says it was sent: %s", (to) => {
    expect(ask(to, { rtr: "signed" })).toEqual(["This records that Apex sent you to Acme. After that it cannot be deleted, only withdrawn."]);
    expect(ask(to, {})).toEqual(["This records that Apex sent you to Acme. After that it cannot be deleted, only withdrawn.", "Right to represent is not signed yet."]);
  });
  it("names no vendor and no company that nobody knows", () => {
    expect(ask("submitted", { vendor_id: null }, { vendor: null, company: null })).toEqual(["This records that you applied to the client. After that it cannot be deleted, only withdrawn."]);
  });
  it("asks before every end", () => {
    expect(ask("hired", sent)).toEqual(["This closes your search for this job. Your other submissions for it stay as they are."]);
    expect(ask("rejected", sent)).toEqual(["This closes the submission."]);
    expect(ask("withdrawn", sent)).toEqual(["This closes the submission. Tell Apex yourself: COSIT does not send anything."]);
    expect(ask("withdrawn", { ...sent, vendor_id: null }, { vendor: null })).toEqual(["This closes the submission. Tell them yourself: COSIT does not send anything."]);
    expect(ask("withdrawn", { ...sent, status: "rejected" })).toEqual(["This submission is closed already. Only its status changes."]);
  });
  it("asks before opening one again", () => {
    expect(ask("offer", { ...sent, status: "rejected" })).toEqual(["This opens the submission again."]);
    expect(ask("new", { status: "withdrawn" })).toEqual(["This opens the submission again."]);
  });
  it("names every date that goes", () => {
    expect(ask("rtr_signed", { ...sent, confirmed_on: "2026-12-04" })).toEqual(["This removes the date sent (12-03) and the day it was confirmed (12-04). Use it only to correct a mistake."]);
    expect(ask("rtr_pending", { rtr: "signed", rtr_expires_on: "2027-01-15" })).toEqual(["This sets RTR back to Pending and removes its expiry date (01-15)."]);
    expect(ask("vendor_contacted", { rtr: "signed" })).toEqual(["This sets RTR back to Not requested."]);
    expect(ask("new", { ...sent, status: "withdrawn", rtr_expires_on: "2027-01-15", contacted_at: CALLED })).toEqual([
      "This opens the submission again.",
      "This removes the date sent (12-03). Use it only to correct a mistake.",
      "This sets RTR back to Not requested and removes its expiry date (01-15).",
      "This removes the day of the first contact (12-01).",
    ]);
  });
  it("asks before every loss of a date sent or a signed RTR, from every state", () => {
    for (const now of every)
      for (const to of MOVES) {
        const change = stageChange(to, now, AT);
        if (!change || "error" in change) continue;
        const after = { ...now, ...change.values };
        const lost = (now.submitted_at && !after.submitted_at) || (now.rtr === "signed" && after.rtr !== "signed");
        if (lost) expect(moveQuestion(to, now, words), `${moveOf(now)} to ${to}`).toMatch(/removes the date sent|sets RTR back/);
      }
  });
});

describe("moveSummary", () => {
  const day = (v: string) => v.slice(5, 10);
  it("says what changed besides the status", () => {
    expect(moveSummary(at(), { rtr: "signed", contacted_at: AT }, day)).toBe("RTR is now Signed. First contact: 01-10.");
    expect(moveSummary(at({ rtr: "signed" }), { status: "submitted", submitted_at: SENT }, day)).toBe("Date sent: 12-03.");
    expect(moveSummary(at({ status: "submitted", submitted_at: SENT, rtr: "signed", rtr_expires_on: "2027-01-15", contacted_at: CALLED, confirmed_on: "2026-12-04" }), { status: "prospect", submitted_at: null, confirmed_on: null, rtr: "not_requested", rtr_expires_on: null, contacted_at: null }, day)).toBe(
      "RTR is now Not requested. Removed: date sent (12-03), confirmation (12-04), RTR expiry (01-15), first contact (12-01).",
    );
    expect(moveSummary(at({ status: "submitted", submitted_at: SENT }), { status: "offer" }, day)).toBe("");
  });
});

describe("stagesShown", () => {
  it("shows the columns that a status filter leaves", () => {
    expect(stagesShown([])).toEqual(STAGES);
    expect(stagesShown([{ key: "vendor", op: "in", value: "x" }])).toEqual(STAGES);
    expect(stagesShown([{ key: "stage", op: "in", value: "submitted,interview" }])).toEqual(["submitted", "interview"]);
    expect(stagesShown([{ key: "stage", op: "in", value: "screening" }])).toEqual(["submitted"]);
    expect(stagesShown([{ key: "stage", op: "out", value: "hired,rejected,withdrawn" }])).toEqual(STAGES.slice(0, 7));
    expect(stagesShown([{ key: "stage", op: "out", value: "screening" }])).toEqual(STAGES);
    expect(stagesShown([{ key: "stage", op: "in", value: "offer,hired" }, { key: "stage", op: "out", value: "hired" }])).toEqual(["offer"]);
  });
});

describe("onlyStage", () => {
  const vendor = { key: "vendor", op: "in" as const, value: "x" };
  const only = (stage: Parameters<typeof onlyStage>[1], ...given: { op: "in" | "out"; value: string }[]) =>
    onlyStage([vendor, ...given.map((g) => ({ key: "stage", ...g }))], stage).slice(1).map((f) => `${f.op}:${f.value}`);
  it("narrows the filters to one column, and keeps what they leave out of it", () => {
    expect(onlyStage([vendor], "offer")).toEqual([vendor, { key: "stage", op: "in", value: "offer" }]);
    expect(only("offer", { op: "in", value: "submitted,offer" })).toEqual(["in:offer"]);
    expect(only("submitted", { op: "in", value: "screening,offer" })).toEqual(["in:screening"]);
    expect(only("submitted", { op: "in", value: "submitted,screening" })).toEqual(["in:submitted"]);
    expect(only("submitted", { op: "out", value: "screening,hired" })).toEqual(["out:screening,hired", "in:submitted"]);
  });
});

describe("statusLabel", () => {
  it("says a stored status in the words of the personal pages", () => {
    expect((["prospect", "submitted", "screening", "interviewing", "offer", "accepted", "rejected", "withdrawn"] as const).map((s) => statusLabel(s))).toEqual([
      "New opportunity", "Submitted", "Submitted: screening", "Interview", "Offer", "Hired", "Rejected", "Withdrawn",
    ]);
  });
  it("says where a submission stands, like its badge, and only for the status it has", () => {
    const signed = { status: "prospect", pipeline_stage: "rtr_signed" } as const;
    expect(statusLabel("prospect", signed)).toBe("RTR signed");
    expect(statusLabel("submitted", signed)).toBe("Submitted");
    expect(statusLabel("prospect", { status: "submitted", pipeline_stage: "submitted" })).toBe("New opportunity");
  });
});

describe("furthestSubmission", () => {
  const at = (move: Move) => (move === "screening" ? { status: "screening" as const, pipeline_stage: "submitted" as const } : { status: "submitted" as const, pipeline_stage: move });
  const furthest = (...all: Move[]) => {
    const found = furthestSubmission(all.map(at));
    return found && moveOf(found);
  };
  it("prefers the one that got furthest, whatever the order", () => {
    expect(furthest("rejected", "interview", "submitted")).toBe("interview");
    expect(furthest("submitted", "offer", "withdrawn")).toBe("offer");
    expect(furthest("rejected", "new")).toBe("new");
    expect(furthest("submitted", "screening")).toBe("screening");
  });
  it("tells apart those that were not sent yet", () => {
    expect(furthest("new", "rtr_signed", "vendor_contacted")).toBe("rtr_signed");
  });
  it("shows a closed one only when nothing else is left", () => {
    expect(furthest("withdrawn", "rejected")).toBe("rejected");
    expect(furthest("withdrawn")).toBe("withdrawn");
    expect(furthest()).toBeUndefined();
  });
});
