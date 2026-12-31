import { describe, expect, it } from "vitest";
import { matchesSuggestion, orderSuggestions } from "./gmail-suggestion-view";

const rita = { email: "rita@example.invalid", name: "Rita Verma", title: "Technical Recruiter", company: "Apex Staffing", kind: "recruiter" as const, lastAt: "2026-06-01T00:00:00Z" };
const omar = { email: "omar@example.invalid", name: "Omar Diaz", title: null, company: "Apex Staffing", kind: "potential" as const, lastAt: "2026-06-03T00:00:00Z" };
const sam = { email: "sam@example.invalid", name: null, title: null, company: null, kind: "unknown" as const, lastAt: "2026-06-02T00:00:00Z" };

describe("Gmail suggestion review", () => {
  it("matches multiple case-insensitive terms across the displayed fields", () => {
    expect(matchesSuggestion(rita, { query: "  RITA   apex ", kind: "all" })).toBe(true);
    expect(matchesSuggestion(rita, { query: "Technical", kind: "all" })).toBe(true);
    expect(matchesSuggestion(sam, { query: "sam@", kind: "all" })).toBe(true);
    expect(matchesSuggestion(sam, { query: "missing", kind: "all" })).toBe(false);
    expect(matchesSuggestion(rita, { query: "Rita missing", kind: "all" })).toBe(false);
  });
  it("combines the text and sender-type filters, treating blank text as no filter", () => {
    expect(matchesSuggestion(rita, { query: "apex", kind: "recruiter" })).toBe(true);
    expect(matchesSuggestion(omar, { query: "apex", kind: "recruiter" })).toBe(false);
    expect(matchesSuggestion(omar, { query: " ", kind: "potential" })).toBe(true);
    expect(matchesSuggestion(sam, { query: "", kind: "unknown" })).toBe(true);
  });
  it("sorts by most recent or by recruiter status without mutating the input", () => {
    const rows = [rita, sam, omar];
    expect(orderSuggestions(rows, "recent")).toEqual([omar, sam, rita]);
    expect(orderSuggestions(rows, "recruiters")).toEqual([rita, omar, sam]);
    expect(rows).toEqual([rita, sam, omar]);
  });
});
