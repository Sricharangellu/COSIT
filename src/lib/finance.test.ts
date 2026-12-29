import { describe, expect, it } from "vitest";
import { addDays, centsInput, formatCents, formatShare, invoiceState, paymentSchema, parseCents, readShares, termsSchema } from "./finance";

describe("amounts", () => {
  it("become whole cents without rounding", () => {
    for (const [text, cents] of [["72.5", 7250], ["$1,072.10", 107210], ["0.07", 7], ["19.99", 1999], ["99999999.99", 9999999999], ["1.1", 110], ["15000", 1500000]] as const) expect(parseCents(text), text).toBe(cents);
    for (const bad of ["", "1.005", "-5", "1e3", "abc", ".5", "999999999"]) expect(parseCents(bad), bad).toBeNull();
  });
  it("are shown to the cent", () => {
    expect([0, 5, 107210, -1405, 9999999999].map(formatCents)).toEqual(["$0.00", "$0.05", "$1,072.10", "-$14.05", "$99,999,999.99"]);
    expect(centsInput(107210)).toBe("1072.10");
    expect(centsInput(null)).toBe("");
    expect([765, 9000, 10000, 1050, 5].map(formatShare)).toEqual(["7.65%", "90%", "100%", "10.5%", "0.05%"]);
  });
});

describe("split parties", () => {
  it("must add up to 100%", () => {
    expect(readShares(["Firm", "Partner", ""], ["90", "10%", ""])).toEqual({ names: ["Firm", "Partner"], shares: [9000, 1000] });
    expect(readShares(["A", "B", "C"], ["33.33", "33.33", "33.34"])).toMatchObject({ shares: [3333, 3333, 3334] });
    expect(readShares(["Firm", "Partner"], ["90", "9.5"])).toEqual({ error: "The shares add up to 99.5%. They must add up to 100%." });
  });
  it("need a name and a share", () => {
    expect(readShares(["", ""], ["", ""])).toEqual({ error: "Add at least one party" });
    expect(readShares(["", "B"], ["50", "50"])).toEqual({ error: "Every party needs a name" });
    expect(readShares(["A", "B"], ["100", "0"])).toHaveProperty("error");
  });
});

describe("forms", () => {
  it("read rates and percentages", () => {
    const base = { effective_from: "2026-01-01", bill: "80.15", pay: "60.05" };
    expect(termsSchema.parse({ ...base, burden: "7.65", commission: "10%" })).toMatchObject({ bill: 8015, pay: 6005, ot_bill: null, vendor: null, burden: 765, commission: 1000 });
    expect(termsSchema.safeParse({ ...base, burden: "101" }).success).toBe(false);
    expect(termsSchema.safeParse({ ...base, pay: "" }).error?.issues[0]?.message).toBe("Enter the pay rate");
  });
  it("refuse negative payments, which must be entered as a refund", () => {
    expect(paymentSchema.safeParse({ amount: "-5", received_on: "2026-01-01" }).success).toBe(false);
  });
});

describe("invoice state", () => {
  const i = { status: "open" as const, total_cents: 100, paid_cents: 0, due_on: "2026-03-01" };
  it("depends on payments and the due date", () => {
    expect(invoiceState(i, "2026-03-01").label).toBe("Open");
    expect(invoiceState(i, "2026-03-02").label).toBe("Overdue");
    expect(invoiceState({ ...i, paid_cents: 40 }, "2026-03-01").label).toBe("Part paid");
    expect(invoiceState({ ...i, paid_cents: 100 }, "2026-04-01").label).toBe("Paid");
    expect(invoiceState({ ...i, status: "void" }, "2026-04-01").label).toBe("Cancelled");
  });
  it("adds days across months", () => expect(addDays("2026-01-31", 30)).toBe("2026-03-02"));
});
