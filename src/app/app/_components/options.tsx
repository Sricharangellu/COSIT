import type { Company, Contact, Job } from "@/lib/types";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";

/**
 * <option>s for a company picker, grouped by kind. `current` is the company saved now: it is listed whatever its kind.
 * Without it the browser would choose the first option, and the next save would drop the company.
 */
export function CompanyOptions({ companies, kinds, current }: { companies: Pick<Company, "id" | "name" | "kind">[]; kinds?: CompanyKind[]; current?: string | null }) {
  const groups = COMPANY_KINDS.map((kind) => ({
    kind,
    items: companies.filter((c) => c.kind === kind && (!kinds || kinds.includes(kind) || c.id === current)),
  }));
  return (
    <>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <optgroup key={g.kind} label={COMPANY_KIND_LABEL[g.kind]}>
            {g.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        ))}
    </>
  );
}

export function ContactOptions({ contacts }: { contacts: Pick<Contact, "id" | "full_name">[] }) {
  return (
    <>
      {contacts.map((c) => (
        <option key={c.id} value={c.id}>
          {c.full_name}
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
