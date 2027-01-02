import { Field, Input, Select, Textarea } from "@/components/ui";
import type { Company, Contact } from "@/lib/types";
import { FormNote } from "./form-note";
import { CompanyOptions } from "./options";
import { SimilarRecords } from "./similar-records";

type CompanyRef = Pick<Company, "id" | "name" | "kind"> & Partial<Pick<Company, "archived_at">>;

export function ContactFields({
  value,
  companies,
  defaultCompanyId,
}: {
  value?: Partial<Contact>;
  companies: CompanyRef[];
  defaultCompanyId?: string;
}) {
  const p = value?.id ?? "new";
  const employer = value?.company_id ? companies.find((c) => c.id === value.company_id) : undefined;
  // The keys: see company-fields.tsx.
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor={`${p}-full_name`}>
        <Input key={value?.full_name} id={`${p}-full_name`} name="full_name" defaultValue={value?.full_name ?? ""} required />
      </Field>
      <div className="min-w-0">
        <Field label="Company" htmlFor={`${p}-company_id`}>
          <Select key={value?.company_id} id={`${p}-company_id`} name="company_id" defaultValue={value?.company_id ?? defaultCompanyId ?? ""}>
            <option value="">No company</option>
            <CompanyOptions companies={companies} current={value?.company_id ?? defaultCompanyId} />
          </Select>
        </Field>
        {employer ? <FormNote key={employer.id} field="company_id" saved={employer.id} changed={`Submissions they already handled keep their vendor. ${employer.name} stays in this person's history.`} /> : null}
      </div>
      <Field label="Title" htmlFor={`${p}-title`}>
        <Input key={value?.title} id={`${p}-title`} name="title" placeholder="Technical Recruiter" defaultValue={value?.title ?? ""} />
      </Field>
      <Field label="Email" htmlFor={`${p}-email`}>
        <Input key={value?.email} id={`${p}-email`} name="email" type="email" defaultValue={value?.email ?? ""} />
      </Field>
      <Field label="Phone" htmlFor={`${p}-phone`}>
        <Input key={value?.phone} id={`${p}-phone`} name="phone" type="tel" defaultValue={value?.phone ?? ""} />
      </Field>
      <Field label="LinkedIn" htmlFor={`${p}-linkedin_url`}>
        <Input key={value?.linkedin_url} id={`${p}-linkedin_url`} name="linkedin_url" type="url" placeholder="https://linkedin.com/in/…" defaultValue={value?.linkedin_url ?? ""} />
      </Field>
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea key={value?.notes} id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
      <div className="empty:hidden sm:col-span-2">
        <SimilarRecords what="contact" field="full_name" save="Save anyway" adding={!value} />
      </div>
    </div>
  );
}
