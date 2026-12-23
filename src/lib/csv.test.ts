import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";

describe("csv", () => {
  it("reads quotes, commas and line breaks", () => {
    expect(parseCsv('name,notes\r\n"Doe, Jane","said ""hi""\nthen left"\n\n')).toEqual([
      ["name", "notes"],
      ["Doe, Jane", 'said "hi"\nthen left'],
    ]);
  });
  it("defuses formulas on export", () => {
    expect(toCsv([["=1+1", null]])).toBe(`"'=1+1",""`);
  });
});
