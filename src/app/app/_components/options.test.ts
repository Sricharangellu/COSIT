import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it } from "vitest";
import { DoNotUseNote } from "./choice-note";
import { CompanyOptions, ContactOptions } from "./options";

const companies = [
  { id: "a", name: "Used", kind: "vendor" as const, archived_at: null },
  { id: "b", name: "Gone", kind: "vendor" as const, archived_at: "2026-01-01" },
  { id: "c", name: "Client", kind: "client" as const },
];
const contacts = [{ id: "a", full_name: "Rita", archived_at: null }, { id: "b", full_name: "Omar", archived_at: "2026-01-01" }];
const vendors = (current?: string) => renderToStaticMarkup(createElement(CompanyOptions, { companies, kinds: ["vendor"], current }));
const people = (current?: string | null) => renderToStaticMarkup(createElement(ContactOptions, { contacts, current }));

it("leaves out archived companies, but not the saved one", () => {
  expect(vendors()).toMatch(/Used/);
  expect(vendors()).not.toMatch(/Gone|Client/);
  expect(vendors("b")).toMatch(/<option value="b">Gone \(archived\)/);
  expect(vendors("c")).toMatch(/Client/);
});

it("leaves out archived people, but not the saved one", () => {
  expect(people(null)).not.toMatch(/Omar/);
  expect(people("b")).toMatch(/<option value="b">Omar \(archived\)/);
});

it("keeps archived people, hidden, for a caller that does not say who is saved", () => {
  expect(people()).toMatch(/<option value="b" hidden="">Omar \(archived\)/);
});

it("warns about a vendor marked as do not use, and about no other", () => {
  const marked = [{ id: "a", relationship: "avoid" as const }, { id: "b", relationship: "paused" as const }, { id: "c" }];
  const note = (saved?: string) => renderToStaticMarkup(createElement(DoNotUseNote, { field: "vendor_id", saved, companies: marked }));
  expect(note("a")).toMatch(/role="status".*>You marked this vendor as do not use\.</);
  for (const other of ["b", "c", undefined]) expect(note(other)).not.toMatch(/You marked/);
});
