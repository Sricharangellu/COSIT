import { describe, expect, it } from "vitest";
import { foundIn, groupHits, hitHref, hitLine, longEnough, markParts, searchHref, searchText, totalOf, type SearchHit } from "./search";

const hit = (values: Partial<SearchHit>): SearchHit => ({ kind: "job", id: "1", title: "Developer", detail: "", found_in: null, stage: null, total: 1, ...values });

describe("searchText", () => {
  it("trims, joins spaces and stops at 100 characters", () => {
    expect(searchText("  power \n  bi ")).toBe("power bi");
    expect(searchText("x".repeat(150))).toHaveLength(100);
  });
  it("keeps signs as they were typed", () => {
    expect(searchText(`100% _a* "b" \\ 'c'`)).toBe(`100% _a* "b" \\ 'c'`);
  });
  it("drops what a database cannot store: an empty character and half an emoji", () => {
    expect(searchText("a\0b")).toBe("a b");
    expect(searchText("x".repeat(99) + "\u{1F600}")).toBe("x".repeat(99));
  });
  it.each([undefined, null, 5, ["ann"], { q: "ann" }])("%j is no text", (value) => expect(searchText(value)).toBe(""));
});

it("a search needs two characters, as the database counts them", () => {
  expect(["", "a", "\u{1F600}", "ab", "C#"].map(longEnough)).toEqual([false, false, false, true, true]);
});

it("every kind opens its own page", () => {
  expect(["job", "submission", "company", "contact"].map((kind) => hitHref(hit({ kind: kind as SearchHit["kind"], id: "7" })))).toEqual([
    "/app/jobs/7", "/app/submissions/7", "/app/companies/7", "/app/contacts/7",
  ]);
});

describe("groupHits", () => {
  it("sorts into the groups of the screen, with vendors apart from companies and only those with hits", () => {
    const groups = groupHits([
      hit({ kind: "company", id: "v", stage: "vendor", total: 9 }),
      hit({ kind: "company", id: "c", stage: "client", total: 2 }),
      hit({ kind: "company", id: "e", stage: "employer", total: 2 }),
      hit({ kind: "contact", id: "p" }),
      hit({ kind: "submission", id: "s", stage: "interview" }),
      hit({ kind: "job", id: "j", total: 12 }),
    ]);
    expect(groups.map((g) => [g.title, g.total, g.hits.map((h) => h.id).join()])).toEqual([
      ["Jobs", 12, "j"], ["Submissions", 1, "s"], ["Vendors", 9, "v"], ["Companies", 2, "c,e"], ["Recruiters and contacts", 1, "p"],
    ]);
    expect(totalOf(groups)).toBe(25);
  });
  it("is empty for nothing", () => expect(groupHits([])).toEqual([]));
});

it("a row says the status of a submission and the type of a company in words", () => {
  expect(hitLine(hit({ kind: "submission", detail: "via Apex", stage: "rtr_pending" }))).toBe("via Apex · RTR pending");
  expect(hitLine(hit({ kind: "company", detail: "", stage: "client" }))).toBe("End client");
  expect(hitLine(hit({ kind: "company", detail: "Dallas · Archived", stage: "vendor" }))).toBe("Dallas · Archived");
  expect(hitLine(hit({ detail: "Acme" }))).toBe("Acme");
});

it("a row says where a match is that it does not show", () => {
  expect(foundIn(hit({}))).toBeNull();
  expect(foundIn(hit({ found_in: "Notes" }))).toBe("Found in the notes");
  expect(foundIn(hit({ found_in: "Phone" }))).toBe("Found in the phone number");
  expect(foundIn(hit({ found_in: "Something new" }))).toBe("Found in the details");
  expect(foundIn(hit({ kind: "submission", stage: "offer", found_in: "Stage" }))).toBeNull(); // the row shows the status
});

describe("markParts", () => {
  const marked = (text: string, q: string) => markParts(text, q).map((p) => (p.match ? `[${p.text}]` : p.text)).join("");
  it("marks each word in any case, and nothing else", () => {
    expect(marked("Senior Power BI Developer", "bi power")).toBe("Senior [Power] [BI] Developer");
    expect(marked("Developer", "java")).toBe("Developer");
    expect(marked("Developer", "")).toBe("Developer");
  });
  it("reads signs as text", () => {
    expect(marked("C++ (100%)", "c++ 100%")).toBe("[C++] ([100%])");
    expect(marked("abc", ".*")).toBe("abc");
  });
  it("prefers the longer of two words that start alike", () => expect(marked("Javascript", "java javascript")).toBe("[Javascript]"));
});

it("the address of the page holds the words safely", () => {
  expect(searchHref("a&b #1", { more: ["jobs", "vendors"], at: "jobs-21" })).toBe("/app/search?q=a%26b+%231&more=jobs%2Cvendors#jobs-21");
  expect(searchHref("ann")).toBe("/app/search?q=ann");
});
