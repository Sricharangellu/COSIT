import { describe, expect, it } from "vitest";
import { fromStored, matchesSuggestion, orderSuggestions } from "./gmail-suggestion-view";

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

describe("suggestions kept from earlier checks", () => {
  const row = { email: "rita@example.invalid", sender_name: "Rita", kind: "recruiter" as const, exclusion_reason: null, confidence: 90, full_name: "Rita Verma", title: "Recruiter", title_source: "signature" as const, company: null, company_source: null, phone: null, processed_at: "2026-06-01T00:00:00Z" };
  const person = (email: string | null) => ({ full_name: "X", email, phone: null });
  it("shows people who are still no contacts, without a number of emails or a subject", () => {
    const rows = [row, { ...row, email: "shop@example.invalid", exclusion_reason: "bulk" as const }, { ...row, email: "Omar@example.invalid" }];
    expect(fromStored(rows, [person(" omar@example.invalid "), person(null)])).toEqual([
      { email: "rita@example.invalid", senderName: "Rita", kind: "recruiter", exclusion: null, confidence: 90, name: "Rita Verma", title: "Recruiter", titleSource: "signature", company: null, companySource: null, phone: null, count: 0, lastAt: "2026-06-01T00:00:00Z", lastSubject: "", youReplied: false, unread: false },
    ]);
  });
  it("leaves out someone saved by hand with the same name and phone, or an address at the same company", () => {
    const stored = { ...row, phone: "(555) 010-7150" };
    expect(fromStored([stored], [{ full_name: "Rita Verma", email: null, phone: "555-010-7150" }])).toEqual([]);
    expect(fromStored([stored], [{ full_name: "Rita Verma", email: "rv@example.invalid", phone: null }])).toEqual([]);
    expect(fromStored([stored], [{ full_name: "Rita Verma", email: null, phone: null }])).toHaveLength(1);
  });
  it("puts recruiters first among people of the same check", () => {
    const rows = fromStored([{ ...row, email: "a@example.invalid", kind: "unknown" }, row], []);
    expect(orderSuggestions(rows, "recent").map((s) => s.email)).toEqual(["rita@example.invalid", "a@example.invalid"]);
  });
});
