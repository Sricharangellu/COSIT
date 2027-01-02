import { Field, Input, Select, Textarea } from "@/components/ui";
import { EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABEL, JOB_STATUSES, JOB_STATUS_LABEL, WORK_MODES, WORK_MODE_LABEL } from "@/lib/domain";
import type { Company } from "@/lib/types";
import { MoreDetails } from "./more-details";
import { CompanyOptions } from "./options";
import { SimilarJobs } from "./similar-jobs";

export type CompanyRef = Pick<Company, "id" | "name" | "kind"> & Partial<Pick<Company, "archived_at">>;
type Values = {
  [name in
    | "title" | "company_name" | "end_client_id" | "source_url" | "reference_id" | "location" | "work_mode" | "employment_type" | "salary_min" | "salary_max"
    | "salary_unit" | "pay_note" | "skills" | "preferred_skills" | "min_years" | "description" | "duration" | "status" | "source" | "posted_on"]?: string | number | string[] | null;
};
const MORE = ["duration", "status", "source", "posted_on"] as const;

/**
 * The fields of a job, and the question about similar jobs. A job that has an id is being edited; without one, `value` fills in a new job,
 * which names its company instead of choosing one.
 * `search`: the job's page has its own card for skills and years, so the edit form leaves them out.
 * `hint` says where a value came from.
 */
export function JobFields({
  value = {},
  companies,
  search = false,
  hint = () => undefined,
}: {
  value?: Values & { id?: string };
  companies: CompanyRef[];
  search?: boolean;
  hint?: (field: string) => string | undefined;
}) {
  const editing = value.id !== undefined;
  const p = value.id ?? "new";
  const of = (name: keyof Values) => {
    const v = value[name];
    return Array.isArray(v) ? v.join(", ") : (v ?? "");
  };
  const more = (
    <>
      <Field label="Duration" htmlFor={`${p}-duration`}>
        <Input id={`${p}-duration`} name="duration" placeholder="12 months" defaultValue={of("duration")} />
      </Field>
      <Field label="Status" htmlFor={`${p}-status`}>
        <Select id={`${p}-status`} name="status" data-saved={of("status") || "open"} defaultValue={of("status") || "open"}>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Where you found it" htmlFor={`${p}-source`} hint={hint("source")}>
        <Input id={`${p}-source`} name="source" placeholder="LinkedIn" defaultValue={of("source")} />
      </Field>
      <Field label="Date posted" htmlFor={`${p}-posted_on`} hint={hint("posted_on")}>
        <Input id={`${p}-posted_on`} name="posted_on" type="date" defaultValue={of("posted_on")} />
      </Field>
    </>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Job title" htmlFor={`${p}-title`} hint={hint("title")}>
        <Input id={`${p}-title`} name="title" placeholder="Power BI Developer" defaultValue={of("title")} required />
      </Field>
      {editing ? (
        <Field label="End client" htmlFor={`${p}-end_client_id`} hint="The company you'd actually work for.">
          <Select id={`${p}-end_client_id`} name="end_client_id" data-saved={of("end_client_id")} defaultValue={of("end_client_id")}>
            <option value="">Unknown / not disclosed</option>
            <CompanyOptions companies={companies} kinds={["client", "employer"]} current={value.end_client_id as string | null} />
          </Select>
        </Field>
      ) : (
        <Field label="Company" htmlFor="new-company_name" hint={hint("company_name") ?? "The company you'd work for. It is added if it is new."}>
          <Input id="new-company_name" name="company_name" list="known-companies" autoComplete="off" defaultValue={of("company_name")} />
        </Field>
      )}
      <Field label="Job posting link" htmlFor={`${p}-source_url`} hint={hint("source_url")}>
        <Input id={`${p}-source_url`} name="source_url" type="url" placeholder="https://" defaultValue={of("source_url")} />
      </Field>
      <Field label="Reference ID" htmlFor={`${p}-reference_id`} hint={hint("reference_id") ?? "The number the company gives this job."}>
        <Input id={`${p}-reference_id`} name="reference_id" autoComplete="off" placeholder="JR-1042" defaultValue={of("reference_id")} />
      </Field>
      <Field label="Location" htmlFor={`${p}-location`} hint={hint("location")}>
        <Input id={`${p}-location`} name="location" placeholder="Dallas, TX" defaultValue={of("location")} />
      </Field>
      <Field label="Work mode" htmlFor={`${p}-work_mode`} hint={hint("work_mode")}>
        <Select id={`${p}-work_mode`} name="work_mode" data-saved={of("work_mode")} defaultValue={of("work_mode")}>
          <option value="">Not specified</option>
          {WORK_MODES.map((m) => (
            <option key={m} value={m}>
              {WORK_MODE_LABEL[m]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Employment type" htmlFor={`${p}-employment_type`} hint={hint("employment_type")}>
        <Select id={`${p}-employment_type`} name="employment_type" data-saved={of("employment_type")} defaultValue={of("employment_type")}>
          <option value="">Not stated</option>
          {EMPLOYMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EMPLOYMENT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <Field label="Pay from (USD)" htmlFor={`${p}-salary_min`} hint={hint("salary_min")}>
          <Input id={`${p}-salary_min`} name="salary_min" inputMode="decimal" defaultValue={of("salary_min")} />
        </Field>
        <Field label="Pay to (USD)" htmlFor={`${p}-salary_max`} hint={hint("salary_max")}>
          <Input id={`${p}-salary_max`} name="salary_max" inputMode="decimal" defaultValue={of("salary_max")} />
        </Field>
        <Field label="Per" htmlFor={`${p}-salary_unit`}>
          <Select id={`${p}-salary_unit`} name="salary_unit" data-saved={of("salary_unit") || "annual"} defaultValue={of("salary_unit") || "annual"}>
            <option value="annual">Year</option>
            <option value="hourly">Hour</option>
          </Select>
        </Field>
      </div>
      <Field label="Pay in words" htmlFor={`${p}-pay_note`} hint={hint("pay_note") ?? "For pay in another currency, or with conditions."} className="sm:col-span-2">
        <Input id={`${p}-pay_note`} name="pay_note" defaultValue={of("pay_note")} />
      </Field>
      {editing && search ? null : (
        <>
          <Field label="Required skills" htmlFor={`${p}-skills`} hint={hint("skills") ?? "Separate them with commas."}>
            <Textarea id={`${p}-skills`} name="skills" defaultValue={of("skills")} />
          </Field>
          <Field label="Preferred skills" htmlFor={`${p}-preferred_skills`} hint={hint("preferred_skills") ?? "Separate them with commas."}>
            <Textarea id={`${p}-preferred_skills`} name="preferred_skills" defaultValue={of("preferred_skills")} />
          </Field>
          <Field label="Years of experience" htmlFor={`${p}-min_years`} hint={hint("min_years")}>
            <Input id={`${p}-min_years`} name="min_years" inputMode="decimal" defaultValue={of("min_years")} />
          </Field>
        </>
      )}
      <Field label="Description" htmlFor={`${p}-description`} hint={hint("description")} className="sm:col-span-2">
        <Textarea id={`${p}-description`} name="description" rows={10} defaultValue={of("description")} />
      </Field>
      {editing ? (
        more
      ) : (
        <>
          <MoreDetails fields={[...MORE]} startOpen={MORE.some((name) => of(name) !== "")}>
            {more}
          </MoreDetails>
          <datalist id="known-companies">
            {companies.filter((c) => c.kind !== "vendor" && !c.archived_at).map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </>
      )}
      <div className="empty:hidden sm:col-span-2">
        <SimilarJobs editing={editing} />
      </div>
    </div>
  );
}
