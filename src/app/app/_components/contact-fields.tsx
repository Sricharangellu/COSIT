import { Field, Input, Select, Textarea } from "@/components/ui";
import type { Company, Contact } from "@/lib/types";
import { CompanyOptions } from "./options";

type CompanyRef = Pick<Company, "id" | "name" | "kind">;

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
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor={`${p}-full_name`}>
        <Input id={`${p}-full_name`} name="full_name" defaultValue={value?.full_name ?? ""} required />
      </Field>
      <Field label="Company" htmlFor={`${p}-company_id`}>
        <Select id={`${p}-company_id`} name="company_id" defaultValue={value?.company_id ?? defaultCompanyId ?? ""}>
          <option value="">No company</option>
          <CompanyOptions companies={companies} />
        </Select>
      </Field>
      <Field label="Title" htmlFor={`${p}-title`}>
        <Input id={`${p}-title`} name="title" placeholder="Technical Recruiter" defaultValue={value?.title ?? ""} />
      </Field>
      <Field label="Email" htmlFor={`${p}-email`}>
        <Input id={`${p}-email`} name="email" type="email" defaultValue={value?.email ?? ""} />
      </Field>
      <Field label="Phone" htmlFor={`${p}-phone`}>
        <Input id={`${p}-phone`} name="phone" type="tel" defaultValue={value?.phone ?? ""} />
      </Field>
      <Field label="LinkedIn" htmlFor={`${p}-linkedin_url`}>
        <Input id={`${p}-linkedin_url`} name="linkedin_url" type="url" placeholder="https://linkedin.com/in/…" defaultValue={value?.linkedin_url ?? ""} />
      </Field>
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
    </div>
  );
}
