import { describe, expect, it } from "vitest";
import { SUBMISSION_STATUSES } from "@/lib/domain";
import { interviewTime, localValue, noInterviewReason, showInterviewTime } from "./interviews";

const CHICAGO = "America/Chicago";
const iso = (value: string, zone: string, before?: string) => interviewTime(value, zone, before).iso;

describe("interviewTime", () => {
  it("reads the time in the person's zone, in winter and in summer", () => {
    expect(iso("2027-01-05T14:30", CHICAGO)).toBe("2027-01-05T20:30:00.000Z");
    expect(iso("2027-07-05T14:30", CHICAGO)).toBe("2027-07-05T19:30:00.000Z");
    expect(iso("2027-01-05T00:15", "Asia/Kolkata")).toBe("2027-01-04T18:45:00.000Z");
  });
  it("refuses an hour that does not exist, because the clocks go forward", () => {
    // Chicago: March 14, 2027 at 2:00. Berlin: March 28, 2027 at 2:00.
    for (const [value, zone] of [["2027-03-14T02:30", CHICAGO], ["2027-03-28T02:30", "Europe/Berlin"]] as const)
      expect(interviewTime(value, zone).error).toBe("This time does not exist: the clocks go forward then. Choose another time.");
    expect(iso("2027-03-14T01:59", CHICAGO)).toBe("2027-03-14T07:59:00.000Z");
    expect(iso("2027-03-14T03:00", CHICAGO)).toBe("2027-03-14T08:00:00.000Z");
  });
  it("takes the first of two when the clocks go back, east and west of Greenwich", () => {
    expect(iso("2027-11-07T01:30", CHICAGO)).toBe("2027-11-07T06:30:00.000Z");
    expect(iso("2027-10-31T02:30", "Europe/Berlin")).toBe("2027-10-31T00:30:00.000Z");
  });
  it("keeps the saved moment when the time was not changed, also in the second of two equal hours", () => {
    const second = "2027-11-07T07:30:15+00:00";
    expect(localValue(second, CHICAGO)).toBe("2027-11-07T01:30");
    expect(iso("2027-11-07T01:30", CHICAGO, second)).toBe(second);
    expect(iso("2027-11-07T01:45", CHICAGO, second)).toBe("2027-11-07T06:45:00.000Z");
  });
  it.each(["2027-02-30T10:00", "2027-01-05", "tomorrow", "0202-01-05T10:00", "2027-01-05T25:00"])("refuses %s", (value) => {
    expect(interviewTime(value, CHICAGO).error).toBe("Enter a valid date and time");
  });
});

it("shows the zone, so that two equal hours differ", () => {
  expect(showInterviewTime("2027-11-07T06:30:00Z", CHICAGO)).toMatch(/Nov 7(, 2027)?, 1:30\sAM CDT$/);
  expect(showInterviewTime("2027-11-07T07:30:00Z", CHICAGO)).toMatch(/1:30\sAM CST$/);
});

it("says why a submission cannot get an interview, for the statuses the database refuses", () => {
  // Mirrors guard_step() in the migrations.
  expect(SUBMISSION_STATUSES.filter((s) => noInterviewReason(s) === null)).toEqual(["submitted", "screening", "interviewing", "offer"]);
  expect(noInterviewReason("prospect")).toBe("Interviews need a submission that was sent. Set its status to Submitted first.");
  expect(noInterviewReason("accepted")).toContain("closed (Hired)");
  expect(noInterviewReason("withdrawn")).toBe("This submission is closed (Withdrawn), so it cannot get a new interview. Change its status first.");
});
