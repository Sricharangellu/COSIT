import { describe, expect, it } from "vitest";
import { STAGES, STAGE_LABEL, stagesNamed } from "./stages";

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
