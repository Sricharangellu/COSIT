import { describe, expect, it } from "vitest";
import { BULK_STAGES, bulkChange, namesOf } from "./bulk";
import { STAGES } from "./stages";

const AT = "2026-12-29T12:00:00Z";
const now = (pipeline_stage: (typeof STAGES)[number], more = {}) => ({ pipeline_stage, vendor_id: "v", rtr: "not_requested" as const, contacted_at: null, ...more });

describe("several at once", () => {
  it("only from where nothing is lost and no question is open", () => {
    const may = Object.fromEntries(BULK_STAGES.map((to) => [to, STAGES.filter((s) => "values" in bulkChange(to, now(s), AT))]));
    expect(may).toEqual({
      vendor_contacted: ["new", "rtr_pending"],
      rtr_pending: ["new", "vendor_contacted"],
      rejected: ["new", "vendor_contacted", "rtr_pending", "rtr_signed", "submitted", "interview", "offer"],
      withdrawn: ["new", "vendor_contacted", "rtr_pending", "rtr_signed", "submitted", "interview", "offer"],
    });
  });
  it("never writes a date sent, and none of them is a sent status", () => {
    for (const to of BULK_STAGES) for (const s of STAGES) {
      const change = bulkChange(to, now(s), AT);
      if (!("values" in change)) continue;
      expect(change.values).not.toHaveProperty("submitted_at");
      expect(["prospect", "rejected", "withdrawn"]).toContain(change.values.status);
    }
  });
  it("keeps the first contact and a declined RTR", () => {
    expect(bulkChange("vendor_contacted", now("rtr_pending", { rtr: "pending", contacted_at: "2026-01-01" }), AT)).toEqual({ values: { status: "prospect", rtr: "not_requested", rtr_expires_on: null, contacted_at: "2026-01-01" } });
    expect(bulkChange("rtr_pending", now("vendor_contacted", { rtr: "declined" }), AT)).toEqual({ values: { status: "prospect", rtr: "pending", rtr_expires_on: null, contacted_at: AT } });
    expect(bulkChange("vendor_contacted", now("new", { rtr: "declined" }), AT)).toMatchObject({ values: { rtr: "declined" } });
  });
  it("a direct application has no vendor to contact, but can be withdrawn", () => {
    expect(bulkChange("rtr_pending", now("new", { vendor_id: null }), AT)).toEqual({ reason: "it is a direct application, without a vendor" });
    expect(bulkChange("withdrawn", now("submitted", { vendor_id: null }), AT)).toEqual({ values: { status: "withdrawn" } });
  });
  it("names five", () => {
    const row = (n: number) => ({ job_title: `Job ${n}`, vendor_id: n ? "v" : null, vendor_name: n ? "A" : null });
    expect(namesOf([row(0), row(1)])).toBe("Job 0, direct application; Job 1 via A");
    expect(namesOf(Array.from({ length: 12 }, (_, i) => row(i + 1)))).toMatch(/Job 5 via A; and 7 more$/);
  });
});
