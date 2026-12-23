import { describe, expect, it } from "vitest";
import { taskState } from "./domain";
import { localToIso, safeTimeZone } from "./timezone";

const zone = "America/Chicago";

describe("local time handling", () => {
  it("reads a datetime-local value in the user's zone", () => {
    expect(localToIso("2026-12-22T23:00", zone)).toBe("2026-12-23T05:00:00.000Z");
    expect(localToIso("2026-07-01T09:30", zone)).toBe("2026-07-01T14:30:00.000Z");
  });

  it("keeps a task due later tonight as today, not overdue", () => {
    const now = new Date("2026-12-23T00:43:00Z"); // 6:43 p.m. Dec 22 in Chicago
    const task = { due_at: localToIso("2026-12-22T23:00", zone), completed_at: null };
    expect(taskState(task, now, zone)).toBe("today");
  });

  it("falls back to UTC for a bad zone", () => {
    expect(safeTimeZone("Not/AZone")).toBe("UTC");
  });
});
