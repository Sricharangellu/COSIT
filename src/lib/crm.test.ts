import { describe, expect, it } from "vitest";
import { contactSchema, contactsToCsv, dueState, parseTags, phoneKey, readContactsCsv, searchTerm } from "./crm";

const read = (csv: string) => {
  const r = readContactsCsv(csv);
  if ("error" in r) throw new Error(r.error);
  return r;
};

describe("contact form", () => {
  it("cleans tags", () => expect(parseTags(" Java, java; .NET ,")).toEqual([".net", "java"]));
  it("refuses script links and bad dates", () => {
    expect(contactSchema.safeParse({ full_name: "A", linkedin_url: "javascript:alert(1)" }).success).toBe(false);
    expect(contactSchema.safeParse({ full_name: "A", next_follow_up: "2026-02-31" }).success).toBe(false);
  });
  it("compares phone numbers by their last ten digits", () => {
    expect(phoneKey("+1 (555) 010-2030")).toBe(phoneKey("555.010.2030"));
    expect(phoneKey("123")).toBeNull();
  });
  it("removes characters that change a search filter", () => expect(searchTerm('a,b)%"')).toBe("a b"));
});

describe("due dates", () => {
  const now = new Date("2026-12-24T03:00:00Z"); // still December 23 in Chicago
  const at = (due_at: string | null) => dueState({ due_at, completed_at: null }, now, "America/Chicago");
  it("uses the visitor's day", () => {
    expect(at("2026-12-23T15:00:00Z")).toBe("today");
    expect(at("2026-12-24T15:00:00Z")).toBe("later");
    expect(at("2026-12-22T15:00:00Z")).toBe("overdue");
    expect(at(null)).toBe("later");
  });
});

describe("import", () => {
  it("reads common column names and reports columns it does not know", () => {
    const r = read("First Name,Last Name,E-mail,Company,Birthday\nAna,Diaz,ana@x.test,Acme,1 May");
    expect(r.rows[0]?.contact).toMatchObject({ full_name: "Ana Diaz", email: "ana@x.test", company_name: "Acme" });
    expect(r.ignored).toEqual(["Birthday"]);
  });
  it("says why a row was skipped", () => {
    const r = read("Name,Email,Phone,Type\nA,a@x.test,,recruiter\nB,nope,,\n,c@x.test,,\nD,A@X.test,,\nE,,,boss");
    expect(r.rows.map((x) => x.name)).toEqual(["A"]);
    expect(r.skipped).toEqual([
      { line: 3, name: "B", reason: "Enter a valid email address" },
      { line: 4, name: "", reason: "Enter a name" },
      { line: 5, name: "D", reason: "Same email or phone as row 2" },
      { line: 6, name: "E", reason: "Choose a type from the list" },
    ]);
  });
  it("refuses files it cannot use", () => {
    expect(readContactsCsv("")).toEqual({ error: "The file is empty." });
    expect(readContactsCsv("Email\na@x.test")).toHaveProperty("error");
    expect(readContactsCsv("Name,Email,E-mail\nA,b,c")).toHaveProperty("error");
    expect(readContactsCsv(`Name\n${"A\n".repeat(501)}`)).toHaveProperty("error");
  });
});

describe("export", () => {
  it("can be imported again without losing anything", () => {
    const saved = {
      full_name: "Zoë \"Zo\" Díaz, Jr.",
      title: "Recruiter",
      email: "zoe@x.test",
      phone: "+1 (555) 010-2030",
      linkedin_url: "https://linkedin.com/in/zoe",
      contact_type: "recruiter",
      source: "Referral",
      tags: [".net", "java"],
      notes: "Line one\nLine, two",
    };
    const r = read(contactsToCsv([{ ...saved, company: { name: "Acme, Inc." } }]));
    expect(r.skipped).toEqual([]);
    expect(r.ignored).toEqual([]);
    expect(r.rows[0]?.contact).toMatchObject({ ...saved, company_name: "Acme, Inc." });
  });
  it("leaves missing details empty", () => {
    const none = { title: null, email: null, phone: null, linkedin_url: null, contact_type: null, source: null, notes: null };
    const r = read(contactsToCsv([{ ...none, full_name: "Ana", tags: [], company: null }]));
    expect(r.rows[0]?.contact).toMatchObject({ ...none, full_name: "Ana", tags: [], company_name: null });
  });
});
