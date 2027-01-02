import "server-only";
import { createHash } from "node:crypto";
import type { FormState } from "@/lib/validation";

// Stops a form that was open for a while from overwriting what was saved elsewhere since. The form carries a short fingerprint of every
// value it was filled with ("$seen"), and the action compares those of the columns it writes with the record as it is now.
// Fingerprints, not the values: the form would otherwise carry every long text twice.

/** The columns that each form can write, with the names of their fields. seen.test.ts compares them with the schemas. */
export const COMPANY_FORM = {
  name: "Name", kind: "Type", website: "Website", location: "Location", notes: "Notes", relationship: "Relationship", address: "Address", email: "Email", phone: "Phone",
} as const;
export const CONTACT_FORM = {
  full_name: "Name", company_id: "Company", title: "Title", email: "Email", phone: "Phone", linkedin_url: "LinkedIn", notes: "Notes",
} as const;
export const REQUIREMENTS_FORM = { skills: "Required skills", preferred_skills: "Preferred skills", min_years: "Years of experience" } as const;
export const JOB_FORM = {
  title: "Job title", end_client_id: "End client", location: "Location", work_mode: "Work mode", employment_type: "Employment type", duration: "Duration",
  description: "Description", source_url: "Job posting link", status: "Status", source: "Where you found it", posted_on: "Date posted", salary_min: "Pay from",
  salary_max: "Pay to", salary_unit: "Per", pay_note: "Pay in words", reference_id: "Reference ID", ...REQUIREMENTS_FORM,
} as const;
type Labels = Readonly<Record<string, string>>;
type Row = Record<string, unknown>;

/** Chosen from a list: the field shows the newer choice itself, and its code would say nothing to a person. */
const CHOSEN = new Set(["kind", "relationship", "company_id", "end_client_id", "work_mode", "employment_type", "status", "salary_unit"]);

/** A browser sends the line breaks of a text in another form, which is no change. */
const text = (value: unknown) => JSON.stringify(typeof value === "string" ? value.replace(/\r\n?/g, "\n") : (value ?? null));
const print = (value: unknown) => createHash("sha256").update(text(value)).digest("hex").slice(0, 16);

const shown = (value: unknown) => (Array.isArray(value) ? value.join(", ") : String(value ?? ""));

/** The value of the hidden field "$seen". `row` has to be the record as the page read it from its table. */
export function seenOf(row: object, labels: Labels): string {
  return JSON.stringify(Object.fromEntries(Object.keys(labels).map((column) => [column, print((row as Row)[column])])));
}

function read(formData: FormData): Record<string, unknown> | null {
  try {
    const seen: unknown = JSON.parse(String(formData.get("$seen")));
    return typeof seen === "object" && seen !== null && !Array.isArray(seen) ? (seen as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * What stands in the way of writing `values` over `now`: null when nothing does. A column that already holds what the form writes is no
 * conflict. Columns left out of `values` are not written, so they are not compared.
 */
export function changedSince(formData: FormData, now: object, values: object, labels: Labels): { fields: string[]; newer: NonNullable<FormState["newer"]>; seen: NonNullable<FormState["seen"]> } | "no proof" | null {
  const seen = read(formData);
  const written = Object.entries(values).filter(([, value]) => value !== undefined);
  // From a page that was open before this check existed, or a column nobody listed above.
  if (!seen || written.some(([column]) => !Object.hasOwn(seen, column) || !Object.hasOwn(labels, column))) return "no proof";
  const changed = written.filter(([column, value]) => print((now as Row)[column]) !== seen[column] && text((now as Row)[column]) !== text(value));
  if (!changed.length) return null;
  return {
    fields: changed.map(([column]) => labels[column]!),
    // Where the person also typed. Their text stays in the field, so the message shows the other one.
    newer: changed
      .filter(([column, value]) => !CHOSEN.has(column) && print(value) !== seen[column])
      .map(([column]) => ({ label: labels[column]!, value: shown((now as Row)[column]) })),
    seen: Object.fromEntries(changed.map(([column]) => [column, print((now as Row)[column])])),
  };
}
