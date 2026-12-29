import { Field, Input, Select, Textarea } from "@/components/ui";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import type { Company } from "@/lib/types";

export function CompanyFields({ value, defaultKind }: { value?: Partial<Company>; defaultKind?: CompanyKind }) {
  const p = value?.id ?? "new";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor={`${p}-name`}>
        <Input id={`${p}-name`} name="name" defaultValue={value?.name ?? ""} required maxLength={160} />
      </Field>
      <Field label="Type" htmlFor={`${p}-kind`}>
        <Select id={`${p}-kind`} name="kind" defaultValue={value?.kind ?? defaultKind ?? "vendor"}>
          {COMPANY_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPANY_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Website" htmlFor={`${p}-website`}>
        <Input id={`${p}-website`} name="website" type="url" placeholder="https://" defaultValue={value?.website ?? ""} />
      </Field>
      <Field label="Location" htmlFor={`${p}-location`}>
        <Input id={`${p}-location`} name="location" defaultValue={value?.location ?? ""} />
      </Field>
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
    </div>
  );
}
