import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { readme, rowsToCsv } from "./export";

describe("rowsToCsv", () => {
  it("keeps values, names linked records and leaves out whose record it is", () => {
    const csv = rowsToCsv([
      { id: "1", workspace_id: "w", user_id: "u", title: 'He said "hi",\nthen left', vendor_id: "v", vendor: { name: "Ünïted" }, tags: ["a, b", "c"], score: 0, done: false, reasons: [{ part: "role" }] },
      { id: "2", workspace_id: "w", user_id: "u", title: "=1+1", vendor_id: null, vendor: null, tags: [], score: null, done: true, reasons: [] },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(parseCsv(csv)).toEqual([
      ["id", "title", "vendor_id", "vendor_name", "tags", "score", "done", "reasons"],
      ["1", 'He said "hi",\nthen left', "v", "Ünïted", "a, b\nc", "0", "false", '[{"part":"role"}]'],
      ["2", "'=1+1", "", "", "", "", "true", ""],
    ]);
  });
});

it("the readme says what is empty and what is missing", () => {
  const text = readme("2026-12-26", [{ file: "jobs", about: "Jobs", count: 2 }, { file: "tasks", about: "Follow-ups", count: 0 }], 3);
  expect(text).toContain("jobs.csv (2): Jobs");
  expect(text).toContain("tasks: nothing recorded, so there is no file");
  expect(text).toContain("resume-files (3)");
  expect(text).toMatch(/password and your Gmail connection/);
});
