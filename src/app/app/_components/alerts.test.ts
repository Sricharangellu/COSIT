import { describe, expect, it } from "vitest";
import type { SubmissionStatus } from "@/lib/domain";
import { alertsOf } from "./alerts";

const today = "2027-01-10";
const plain = { status: "prospect" as SubmissionStatus, rtr: "not_requested" as const, rtr_expires_on: null, follow_up_on: null, vendor_id: "v" };
const texts = (more: Partial<Parameters<typeof alertsOf>[0]>, sent: (string | null)[] = []) => alertsOf({ ...plain, ...more }, today, new Set(sent)).map((a) => `${a.tone}: ${a.text.replace(", 2027", "").replace(", 2026", "")}`);

describe("alertsOf", () => {
  it("is empty without a reason", () => expect(texts({})).toEqual([]));
  it.each([
    ["2027-01-09", ["red: RTR expired Jan 9"]],
    ["2027-01-10", ["amber: RTR expires today"]],
    ["2027-01-11", ["amber: RTR expires in 1 day"]],
    ["2027-01-17", ["amber: RTR expires in 7 days"]],
    ["2027-01-18", []],
  ])("a signed RTR that expires on %s", (rtr_expires_on, expected) => {
    expect(texts({ rtr: "signed", rtr_expires_on })).toEqual(expected);
    expect(texts({ rtr: "pending", rtr_expires_on })).toEqual([]);
  });
  it.each([
    ["2027-01-09", ["red: Follow-up overdue since Jan 9"]],
    ["2027-01-10", ["amber: Follow up today"]],
    ["2027-01-11", []],
  ])("a follow-up on %s", (follow_up_on, expected) => expect(texts({ follow_up_on })).toEqual(expected));
  it("says when it was sent without a signed RTR, but not for a direct application", () => {
    expect(texts({ status: "submitted" })).toEqual(["amber: Sent without signed RTR"]);
    expect(texts({ status: "submitted", rtr: "signed" })).toEqual([]);
    expect(texts({ status: "submitted", vendor_id: null })).toEqual([]);
  });
  it("says when several vendors sent it", () => {
    expect(texts({ status: "submitted", rtr: "signed" }, ["v", "w"])).toEqual(["amber: Sent by 2 vendors"]);
    expect(texts({ status: "submitted", rtr: "signed" }, ["v", null])).toEqual(["amber: Sent by 1 vendor and directly"]);
    expect(texts({ status: "submitted", rtr: "signed" }, ["v"])).toEqual([]);
    expect(texts({ rtr: "signed" }, ["v", "w"])).toEqual([]); // this one was not sent
  });
  it.each(["accepted", "rejected", "withdrawn"] as const)("is empty once %s", (status) => {
    expect(texts({ status, follow_up_on: "2026-12-01", rtr: "signed", rtr_expires_on: "2026-12-01" }, ["v", "w"])).toEqual([]);
  });
});
