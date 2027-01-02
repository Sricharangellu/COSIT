import { Field, Input, Select, Textarea } from "@/components/ui";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import type { Company } from "@/lib/types";
import { RELATIONSHIPS, RELATIONSHIP_LABEL } from "@/lib/vendors";
import { SimilarRecords } from "./similar-records";

export function CompanyFields({ value, defaultKind }: { value?: Partial<Company>; defaultKind?: CompanyKind }) {
  const p = value?.id ?? "new";
  const what = (value?.kind ?? defaultKind ?? "vendor") === "vendor" ? "vendor" : "company";
  return (
    // The relationship is a question about vendors only, also while the type is being chosen.
    <div className="grid gap-4 *:data-vendor:hidden sm:grid-cols-2 has-[select[name=kind]_option[value=vendor]:checked]:*:data-vendor:block">
      <Field label="Name" htmlFor={`${p}-name`}>
        <Input id={`${p}-name`} name="name" defaultValue={value?.name ?? ""} required maxLength={160} />
      </Field>
      <Field label="Type" htmlFor={`${p}-kind`}>
        <Select id={`${p}-kind`} name="kind" data-saved={value?.kind} defaultValue={value?.kind ?? defaultKind ?? "vendor"}>
          {COMPANY_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPANY_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <div data-vendor>
        <Field label="Relationship" htmlFor={`${p}-relationship`}>
          <Select id={`${p}-relationship`} name="relationship" data-saved={value?.relationship ?? ""} defaultValue={value?.relationship ?? ""}>
            <option value="">Not set</option>
            {RELATIONSHIPS.map((r) => (
              <option key={r} value={r}>
                {RELATIONSHIP_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Website" htmlFor={`${p}-website`}>
        <Input id={`${p}-website`} name="website" type="url" placeholder="https://" defaultValue={value?.website ?? ""} />
      </Field>
      <Field label="Location" htmlFor={`${p}-location`}>
        <Input id={`${p}-location`} name="location" defaultValue={value?.location ?? ""} />
      </Field>
      <Field label="Email" htmlFor={`${p}-company-email`}>
        <Input id={`${p}-company-email`} name="email" type="email" defaultValue={value?.email ?? ""} />
      </Field>
      <Field label="Phone" htmlFor={`${p}-company-phone`}>
        <Input id={`${p}-company-phone`} name="phone" type="tel" maxLength={40} defaultValue={value?.phone ?? ""} />
      </Field>
      <Field label="Address" htmlFor={`${p}-address`} className="sm:col-span-2">
        <Textarea id={`${p}-address`} name="address" rows={2} maxLength={300} defaultValue={value?.address ?? ""} />
      </Field>
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
      <div className="empty:hidden sm:col-span-2">
        <SimilarRecords what={what} field="name" save={value ? "Save anyway" : `Save as a new ${what}`} adding={!value} />
      </div>
    </div>
  );
}
