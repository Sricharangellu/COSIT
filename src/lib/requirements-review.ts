import type { Requirements } from "./job-score";

/** The three fields of "What it asks for", as they stand in the form. */
export type RequirementFields = { skills: string; preferred_skills: string; min_years: string };

const LABEL: Record<keyof RequirementFields, string> = { skills: "required skills", preferred_skills: "preferred skills", min_years: "years of experience" };
const FIELDS = Object.keys(LABEL) as (keyof RequirementFields)[];

const parts = (v: string) => v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
/** Order, capitals and spaces do not make a different answer. */
const same = (a: string, b: string) => {
  const key = (v: string) => [...new Set(parts(v.toLowerCase()))].sort().join("\n");
  return key(a) === key(b);
};
const listed = (names: string[], word: "and" | "or") => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}` : names[0]);

/**
 * What the fields would hold after reading the description, for the person to check. Nothing is saved here (PRD 3.1).
 * A field for which nothing was found keeps what it holds: a description without a list is no reason to empty it.
 * `before`: what the fields held before the first of several readings, so that the changes are named against that.
 */
export function reviewRequirements(found: Requirements, now: RequirementFields, before: RequirementFields = now) {
  const read: RequirementFields = { skills: found.required.join(", "), preferred_skills: found.preferred.join(", "), min_years: found.years === null ? "" : String(found.years) };
  const missing = FIELDS.filter((f) => !read[f]);
  const fields = { ...now };
  for (const f of FIELDS) if (read[f] && !same(read[f], now[f])) fields[f] = read[f];
  // One list can be read and the other kept. A skill is still only in one of them.
  if (read.skills || read.preferred_skills) {
    const required = new Set(parts(fields.skills.toLowerCase()));
    const preferred = parts(fields.preferred_skills);
    const only = preferred.filter((s) => !required.has(s.toLowerCase()));
    if (only.length < preferred.length) fields.preferred_skills = only.join(", ");
  }
  const changed = FIELDS.filter((f) => !same(fields[f], before[f]));

  const kept = missing.filter((f) => !changed.includes(f));
  const note = [
    changed.length
      ? `Changed: ${listed(changed.map((f) => LABEL[f]), "and")}. Check the fields, then press Save requirements.`
      : missing.length === FIELDS.length
        ? "Nothing changed."
        : "Nothing changed: the fields already hold what the description says.",
    changed.includes("skills") && found.basis === "mentioned" ? "The description has no clear list of requirements, so the required skills are ones it mentions." : null,
    missing.length
      ? `The description names no ${listed(missing.map((f) => LABEL[f]), "or")} that COSIT recognizes${kept.length === missing.length && missing.length < FIELDS.length ? `, so ${missing.length > 1 ? "those fields stay" : "that field stays"} as before` : ""}.`
      : null,
  ];
  return { fields, changed, note: note.filter(Boolean).join(" ") };
}
