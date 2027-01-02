import { Field, Input, Select, Textarea } from "@/components/ui";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import type { Company } from "@/lib/types";
import { RELATIONSHIPS, RELATIONSHIP_LABEL } from "@/lib/vendors";
import { SimilarRecords } from "./similar-records";

export function CompanyFields({ value, defaultKind }: { value?: Partial<Company>; defaultKind?: CompanyKind }) {
  const p = value?.id ?? "new";
  const what = (value?.kind ?? defaultKind ?? "vendor") === "vendor" ? "vendor" : "company";
  return (
    // The keys: a field that was changed elsewhere shows the newer value after a refresh. Otherwise the next save would bring the old one
    // back. updateCompany() gives back what was typed there. Everything else the person typed stays.
    // The relationship is a question about vendors only, also while the type is being chosen.
    <div className="grid gap-4 *:data-vendor:hidden sm:grid-cols-2 has-[select[name=kind]_option[value=vendor]:checked]:*:data-vendor:block">
      <Field label="Name" htmlFor={`${p}-name`}>
        <Input key={value?.name} id={`${p}-name`} name="name" defaultValue={value?.name ?? ""} required maxLength={160} />
      </Field>
      <Field label="Type" htmlFor={`${p}-kind`}>
        <Select key={value?.kind} id={`${p}-kind`} name="kind" defaultValue={value?.kind ?? defaultKind ?? "vendor"}>
          {COMPANY_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPANY_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <div data-vendor>
        <Field label="Relationship" htmlFor={`${p}-relationship`}>
          <Select key={value?.relationship} id={`${p}-relationship`} name="relationship" defaultValue={value?.relationship ?? ""}>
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
        <Input key={value?.website} id={`${p}-website`} name="website" type="url" placeholder="https://" defaultValue={value?.website ?? ""} />
      </Field>
      <Field label="Location" htmlFor={`${p}-location`}>
        <Input key={value?.location} id={`${p}-location`} name="location" defaultValue={value?.location ?? ""} />
      </Field>
      <Field label="Email" htmlFor={`${p}-company-email`}>
        <Input key={value?.email} id={`${p}-company-email`} name="email" type="email" defaultValue={value?.email ?? ""} />
      </Field>
      <Field label="Phone" htmlFor={`${p}-company-phone`}>
        <Input key={value?.phone} id={`${p}-company-phone`} name="phone" type="tel" maxLength={40} defaultValue={value?.phone ?? ""} />
      </Field>
      <Field label="Address" htmlFor={`${p}-address`} className="sm:col-span-2">
        <Textarea key={value?.address} id={`${p}-address`} name="address" rows={2} maxLength={300} defaultValue={value?.address ?? ""} />
      </Field>
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea key={value?.notes} id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
      <div className="empty:hidden sm:col-span-2">
        <SimilarRecords what={what} field="name" save={value ? "Save anyway" : `Save as a new ${what}`} adding={!value} />
      </div>
    </div>
  );
}
