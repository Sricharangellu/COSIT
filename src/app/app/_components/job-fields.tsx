import { Field, Input, Select, Textarea } from "@/components/ui";
import { EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABEL, JOB_STATUSES, JOB_STATUS_LABEL, WORK_MODES, WORK_MODE_LABEL } from "@/lib/domain";
import type { Company, Job } from "@/lib/types";
import { CompanyOptions } from "./options";

type CompanyRef = Pick<Company, "id" | "name" | "kind">;

/** `search` adds what the job search needs. A new job then names its company instead of choosing one. */
export function JobFields({ value, companies, search = false }: { value?: Partial<Job>; companies: CompanyRef[]; search?: boolean }) {
  const p = value?.id ?? "new";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Job title" htmlFor={`${p}-title`}>
        <Input id={`${p}-title`} name="title" placeholder="Power BI Developer" defaultValue={value?.title ?? ""} required />
      </Field>
      {search && !value ? (
        <Field label="Company" htmlFor="new-company_name" hint="The company you'd work for. It is added if it is new.">
          <Input id="new-company_name" name="company_name" list="known-companies" autoComplete="off" />
          <datalist id="known-companies">
            {companies.filter((c) => c.kind !== "vendor").map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </Field>
      ) : (
      <Field label="End client" htmlFor={`${p}-end_client_id`} hint="The company you'd actually work for.">
        <Select id={`${p}-end_client_id`} name="end_client_id" defaultValue={value?.end_client_id ?? ""}>
          <option value="">Unknown / not disclosed</option>
          <CompanyOptions companies={companies} kinds={["client", "employer"]} current={value?.end_client_id} />
        </Select>
      </Field>
      )}
      <Field label="Location" htmlFor={`${p}-location`}>
        <Input id={`${p}-location`} name="location" placeholder="Dallas, TX" defaultValue={value?.location ?? ""} />
      </Field>
      <Field label="Work mode" htmlFor={`${p}-work_mode`}>
        <Select id={`${p}-work_mode`} name="work_mode" defaultValue={value?.work_mode ?? ""}>
          <option value="">Not specified</option>
          {WORK_MODES.map((m) => (
            <option key={m} value={m}>
              {WORK_MODE_LABEL[m]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Employment type" htmlFor={`${p}-employment_type`}>
        <Select id={`${p}-employment_type`} name="employment_type" defaultValue={value?.employment_type ?? (search ? "" : "contract")}>
          {search ? <option value="">Not stated</option> : null}
          {EMPLOYMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EMPLOYMENT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Duration" htmlFor={`${p}-duration`}>
        <Input id={`${p}-duration`} name="duration" placeholder="12 months" defaultValue={value?.duration ?? ""} />
      </Field>
      <Field label="Status" htmlFor={`${p}-status`}>
        <Select id={`${p}-status`} name="status" defaultValue={value?.status ?? "open"}>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Job posting link" htmlFor={`${p}-source_url`}>
        <Input id={`${p}-source_url`} name="source_url" type="url" placeholder="https://" defaultValue={value?.source_url ?? ""} />
      </Field>
      {search ? (
        <>
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Field label="Pay from (USD)" htmlFor={`${p}-salary_min`}>
              <Input id={`${p}-salary_min`} name="salary_min" inputMode="decimal" defaultValue={value?.salary_min ?? ""} />
            </Field>
            <Field label="Pay to (USD)" htmlFor={`${p}-salary_max`}>
              <Input id={`${p}-salary_max`} name="salary_max" inputMode="decimal" defaultValue={value?.salary_max ?? ""} />
            </Field>
            <Field label="Per" htmlFor={`${p}-salary_unit`}>
              <Select id={`${p}-salary_unit`} name="salary_unit" defaultValue={value?.salary_unit ?? "annual"}>
                <option value="annual">Year</option>
                <option value="hourly">Hour</option>
              </Select>
            </Field>
          </div>
          <Field label="Where you found it" htmlFor={`${p}-source`}>
            <Input id={`${p}-source`} name="source" placeholder="LinkedIn" defaultValue={value?.source ?? ""} />
          </Field>
          <Field label="Date posted" htmlFor={`${p}-posted_on`}>
            <Input id={`${p}-posted_on`} name="posted_on" type="date" defaultValue={value?.posted_on ?? ""} />
          </Field>
        </>
      ) : null}
      <Field label="Description" htmlFor={`${p}-description`} className="sm:col-span-2">
        <Textarea id={`${p}-description`} name="description" rows={search ? 10 : 5} defaultValue={value?.description ?? ""} />
      </Field>
    </div>
  );
}
