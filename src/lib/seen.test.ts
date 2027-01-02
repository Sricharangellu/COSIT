import { describe, expect, it, vi } from "vitest";
import { companySchema, contactSchema, jobDetailsSchema, requirementsSchema } from "@/lib/validation";

vi.mock("server-only", () => ({}));
const { COMPANY_FORM, CONTACT_FORM, JOB_FORM, REQUIREMENTS_FORM, changedSince, seenOf } = await import("./seen");

const page = (row: object, labels: Record<string, string>) => {
  const form = new FormData();
  form.set("$seen", seenOf(row, labels));
  return form;
};

describe("what an edit form saw", () => {
  it("covers every column that the form can write", () => {
    for (const [labels, schema] of [[COMPANY_FORM, companySchema], [CONTACT_FORM, contactSchema], [JOB_FORM, jobDetailsSchema], [REQUIREMENTS_FORM, requirementsSchema]] as const)
      expect(Object.keys(labels).sort()).toEqual(Object.keys(schema.shape).sort());
  });
  it("holds no value of the record", () => {
    expect(seenOf({ name: "Acme", notes: "Pays late" }, COMPANY_FORM)).not.toMatch(/Acme|late/);
  });
  it("treats empty and missing, and both kinds of line breaks, as the same", () => {
    expect(changedSince(page({ name: "A", notes: "One\nTwo" }, COMPANY_FORM), { name: "A", notes: "One\r\nTwo", website: null }, { name: "B", notes: "Three", website: "x" }, COMPANY_FORM)).toBeNull();
  });
  it("compares lists by what is in them, and shows a newer list as text", () => {
    const form = page({ skills: ["SQL"], preferred_skills: [], min_years: null }, REQUIREMENTS_FORM);
    const mine = { skills: ["SQL", "Go"], preferred_skills: [], min_years: 3 };
    expect(changedSince(form, { skills: ["SQL"], preferred_skills: [], min_years: null }, mine, REQUIREMENTS_FORM)).toBeNull();
    expect(changedSince(form, { skills: ["SQL", "Rust"], preferred_skills: [], min_years: null }, mine, REQUIREMENTS_FORM)).toMatchObject({ fields: ["Required skills"], newer: [{ label: "Required skills", value: "SQL, Rust" }] });
  });
  it("lets a save pass when the other one already saved the same", () => {
    expect(changedSince(page({ phone: "1" }, COMPANY_FORM), { phone: "2" }, { phone: "2" }, COMPANY_FORM)).toBeNull();
  });
  it("names a field that the person did not touch, without showing its text again", () => {
    expect(changedSince(page({ notes: "Old" }, COMPANY_FORM), { notes: "New" }, { notes: "Old" }, COMPANY_FORM)).toEqual({ fields: ["Notes"], newer: [], seen: { notes: JSON.parse(seenOf({ notes: "New" }, { notes: "Notes" })).notes } });
  });
  it("trusts no form that is silent about a column, also one with an inherited name", () => {
    expect(changedSince(new FormData(), { name: "A" }, { name: "B" }, COMPANY_FORM)).toBe("no proof");
    expect(changedSince(page({ name: "A" }, { name: "Name" }), { name: "A", phone: "1" }, { name: "A", phone: "2" }, COMPANY_FORM)).toBe("no proof");
    expect(changedSince(page({}, COMPANY_FORM), {}, { toString: "x" }, COMPANY_FORM)).toBe("no proof");
  });
});
