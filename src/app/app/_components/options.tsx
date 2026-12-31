import type { Company, Contact, Job } from "@/lib/types";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";

// Archived records are left out. They need `archived_at` for that: read it wherever a list of choices is loaded.
type Archivable = { archived_at?: string | null };
const named = (name: string, r: Archivable) => (r.archived_at ? `${name} (archived)` : name);

/**
 * <option>s for a company picker, grouped by kind. `current` is the company saved now: it is listed whatever its kind, and also when archived.
 * Without it the browser would choose the first option, and the next save would drop the company.
 */
export function CompanyOptions({ companies, kinds, current }: { companies: (Pick<Company, "id" | "name" | "kind"> & Archivable)[]; kinds?: CompanyKind[]; current?: string | null }) {
  const groups = COMPANY_KINDS.map((kind) => ({
    kind,
    items: companies.filter((c) => c.kind === kind && (c.id === current || (!c.archived_at && (!kinds || kinds.includes(kind))))),
  }));
  return (
    <>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <optgroup key={g.kind} label={COMPANY_KIND_LABEL[g.kind]}>
            {g.items.map((c) => (
              <option key={c.id} value={c.id}>
                {named(c.name, c)}
              </option>
            ))}
          </optgroup>
        ))}
    </>
  );
}

/**
 * `current` is the person saved now, or null. A caller that does not say who that is gets the archived ones too, as hidden options: one of them
 * may be the saved one, and leaving it out would drop that person with the next save.
 */
export function ContactOptions({ contacts, current }: { contacts: (Pick<Contact, "id" | "full_name"> & Archivable)[]; current?: string | null }) {
  return (
    <>
      {contacts.filter((c) => !c.archived_at || current === undefined || c.id === current).map((c) => (
        <option key={c.id} value={c.id} hidden={Boolean(c.archived_at) && c.id !== current}>
          {named(c.full_name, c)}
        </option>
      ))}
    </>
  );
}

export function JobOptions({ jobs }: { jobs: Pick<Job, "id" | "title">[] }) {
  return (
    <>
      {jobs.map((j) => (
        <option key={j.id} value={j.id}>
          {j.title}
        </option>
      ))}
    </>
  );
}
