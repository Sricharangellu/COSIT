import { describe, expect, it } from "vitest";
import { describePeriod, movePeriod, parsePeriod, periodDays, periodInstants, periodKey } from "./activity-period";

const TODAY = "2026-12-29"; // a Tuesday
const p = (v: string) => parsePeriod(v)!;
const days = (v: string) => Object.values(periodDays(p(v), TODAY)!).join(" ");

describe("periods", () => {
  it.each(["last:7", "last:14", "last:30", "last:60", "last:90", "day:2026-12-29", "week:2026-12-29", "month:2024-02-29", "year:2025-06-01", "custom:2026-12-01:2026-12-31", "preset:this_week", "preset:last_month", "all"])("reads and writes %s", (v) => {
    expect(periodKey(p(v))).toBe(v);
  });

  it.each([null, undefined, 7, "", "last", "last:31", "last:030", "day:2026-02-30", "day:2026-1-1", "day:1999-01-01", "day:2100-01-01", "custom:2026-12-31:2026-12-01", "custom:2026-12-01", "custom:2026-12-01:2026-12-02:x", "week:2026-12-29:x", "all:1", "decade:2026-01-01", "preset:toString", "preset:", "preset:next_year", "day:2026-12-29 OR in:anywhere"])("refuses %j", (v) => {
    expect(parsePeriod(v)).toBeNull();
  });

  it.each([
    ["last:7", "2026-12-23 2026-12-29"], ["last:30", "2026-11-30 2026-12-29"], ["day:2026-12-01", "2026-12-01 2026-12-01"], ["week:2026-12-29", "2026-12-28 2027-01-03"], ["week:2026-12-27", "2026-12-21 2026-12-27"],
    ["month:2024-02-10", "2024-02-01 2024-02-29"], ["month:2026-12-10", "2026-12-01 2026-12-31"], ["year:2025-06-01", "2025-01-01 2025-12-31"], ["custom:2026-12-03:2026-12-09", "2026-12-03 2026-12-09"],
  ])("%s is %s", (v, expected) => expect(days(v)).toBe(expected));

  it.each([
    ["this_week", TODAY, "2026-12-28 2027-01-03"], ["this_month", TODAY, "2026-12-01 2026-12-31"], ["last_month", TODAY, "2026-11-01 2026-11-30"], ["last_month", "2027-01-31", "2026-12-01 2026-12-31"],
    ["this_quarter", TODAY, "2026-10-01 2026-12-31"], ["this_quarter", "2027-02-28", "2027-01-01 2027-03-31"], ["this_year", TODAY, "2026-01-01 2026-12-31"],
  ])("%s on %s is %s", (name, today, expected) => expect(Object.values(periodDays(p(`preset:${name}`), today)!).join(" ")).toBe(expected));

  it("begins and ends at midnight of the user, also when the clocks change", () => {
    const iso = (v: string, zone: string) => Object.values(periodInstants(p(v), new Date("2026-12-29T03:00:00Z"), zone)!).map((t) => new Date(t).toISOString());
    expect(iso("day:2026-12-01", "America/Chicago")).toEqual(["2026-12-01T06:00:00.000Z", "2026-12-02T06:00:00.000Z"]);
    expect(iso("day:2026-03-08", "America/Chicago")).toEqual(["2026-03-08T06:00:00.000Z", "2026-03-09T05:00:00.000Z"]);
    expect(iso("day:2026-12-01", "Asia/Kolkata")).toEqual(["2026-11-30T18:30:00.000Z", "2026-12-01T18:30:00.000Z"]);
    // In Chicago it is still the 28th.
    expect(iso("last:7", "America/Chicago")).toEqual(["2026-12-22T06:00:00.000Z", "2026-12-29T06:00:00.000Z"]);
    expect(periodInstants(p("all"), new Date(), "UTC")).toBeNull();
  });

  it("moves to the period before and after, but not into the future", () => {
    const move = (v: string, step: -1 | 1) => {
      const next = movePeriod(p(v), step, TODAY);
      return next && Object.values(periodDays(next, TODAY)!).join(" ");
    };
    expect(move("day:2026-03-01", -1)).toBe("2026-02-28 2026-02-28");
    expect(move("week:2026-12-29", -1)).toBe("2026-12-21 2026-12-27");
    expect(move("month:2026-01-31", 1)).toBe("2026-02-01 2026-02-28");
    expect(move("year:2024-02-29", 1)).toBe("2025-01-01 2025-12-31");
    expect(move("custom:2026-12-08:2026-12-14", -1)).toBe("2026-12-01 2026-12-07");
    expect(move("custom:2026-12-08:2026-12-14", 1)).toBe("2026-12-15 2026-12-21");
    for (const v of ["day:2026-12-29", "week:2026-12-29", "month:2026-12-01", "year:2026-01-01", "last:30", "preset:last_month", "all"]) expect(move(v, 1)).toBeNull();
    for (const v of ["last:30", "all", "year:2004-05-01"]) expect(move(v, -1)).toBeNull();
  });

  it("names the days", () => {
    expect(describePeriod(p("month:2026-12-05"), TODAY)).toBe("Dec 1, 2026 – Dec 31, 2026");
    expect(describePeriod(p("day:2026-12-05"), TODAY)).toBe("Dec 5, 2026");
    expect(describePeriod(p("all"), TODAY)).toBe("All time");
  });
});
