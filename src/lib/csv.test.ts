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
    expect(toCsv([["+cmd|x", "@x", "-1+A1"]])).toBe(`"'+cmd|x","'@x","'-1+A1"`);
  });
  it("keeps phone numbers as they are", () => expect(toCsv([["+1 (555) 010-2030"]])).toBe('"+1 (555) 010-2030"'));
});
