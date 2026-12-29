import { Field, Input, Select, Textarea } from "@/components/ui";
import {
  COMPANY_KINDS,
  COMPANY_KIND_LABEL,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUSES,
  JOB_STATUS_LABEL,
  RTR_LABEL,
  RTR_STATUSES,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  WORK_MODES,
  WORK_MODE_LABEL,
  type CompanyKind,
} from "@/lib/domain";
import { dayKey } from "@/lib/timezone";
import type { Company, Contact, Job, Submission } from "@/lib/types";
import { CompanyOptions, ContactOptions } from "./options";

type CompanyRef = Pick<Company, "id" | "name" | "kind">;
type ContactRef = Pick<Contact, "id" | "full_name">;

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

export function SubmissionFields({
  value,
  jobId,
  companies,
  contacts,
  resumes,
  suggested,
  timeZone,
}: {
  value?: Partial<Submission>;
  timeZone: string;
  /** The resume versions to choose from. Also shows the other fields of the job search. */
  resumes?: { id: string; label: string; archived: boolean }[];
  suggested?: string;
  jobId: string;
  companies: CompanyRef[];
  contacts: ContactRef[];
}) {
  const p = value?.id ?? "new-sub";
  // The keys: a saved value can change outside this form, and the field could keep showing the old one, which the next save
  // would bring back. A field that the other tab also changed shows the other tab's value. Everything else the person typed stays.
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="job_id" value={jobId} />
      <Field label="Vendor" htmlFor={`${p}-vendor_id`} hint="Leave empty if you applied directly.">
        <Select key={value?.vendor_id} id={`${p}-vendor_id`} name="vendor_id" defaultValue={value?.vendor_id ?? ""}>
          <option value="">Direct application</option>
          <CompanyOptions companies={companies} kinds={["vendor"]} current={value?.vendor_id} />
        </Select>
      </Field>
      <Field label="Recruiter" htmlFor={`${p}-recruiter_id`}>
        <Select key={value?.recruiter_id} id={`${p}-recruiter_id`} name="recruiter_id" defaultValue={value?.recruiter_id ?? ""}>
          <option value="">None</option>
          <ContactOptions contacts={contacts} />
        </Select>
      </Field>
      <Field label="Status" htmlFor={`${p}-status`}>
        <Select key={value?.status} id={`${p}-status`} name="status" defaultValue={value?.status ?? "prospect"}>
          {SUBMISSION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {SUBMISSION_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Right to represent (RTR)" htmlFor={`${p}-rtr`}>
        <Select key={value?.rtr} id={`${p}-rtr`} name="rtr" defaultValue={value?.rtr ?? "not_requested"}>
          {RTR_STATUSES.map((s) => (
            <option key={s} value={s}>
              {RTR_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Field label="Rate (USD)" htmlFor={`${p}-rate`}>
          <Input key={value?.rate} id={`${p}-rate`} name="rate" inputMode="decimal" placeholder="65" defaultValue={value?.rate ?? ""} />
        </Field>
        <Field label="Per" htmlFor={`${p}-rate_unit`}>
          <Select key={value?.rate_unit} id={`${p}-rate_unit`} name="rate_unit" defaultValue={value?.rate_unit ?? "hourly"}>
            <option value="hourly">Hour</option>
            <option value="annual">Year</option>
          </Select>
        </Field>
      </div>
      <Field label="Next step" htmlFor={`${p}-next_step`}>
        <Input key={value?.next_step} id={`${p}-next_step`} name="next_step" placeholder="Client interview Tue 2pm" defaultValue={value?.next_step ?? ""} />
      </Field>
      {resumes ? (
        <>
        <Field label="Resume used" htmlFor={`${p}-resume_version_id`} hint={value ? undefined : "Choose what you actually send."}>
          <Select key={value?.resume_version_id} id={`${p}-resume_version_id`} name="resume_version_id" defaultValue={value?.resume_version_id ?? ""}>
            <option value="">Not recorded</option>
            {resumes.filter((r) => !r.archived || r.id === value?.resume_version_id).map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}{r.id === suggested ? " (suggested)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date sent" htmlFor={`${p}-sent_on`} hint="Empty: the day you mark it as sent.">
          <Input key={value?.submitted_at} id={`${p}-sent_on`} name="sent_on" type="date" defaultValue={value?.submitted_at ? dayKey(new Date(value.submitted_at), timeZone) : ""} />
        </Field>
        <Field label="Where you applied" htmlFor={`${p}-portal`}>
          <Input key={value?.portal} id={`${p}-portal`} name="portal" maxLength={300} placeholder="Company careers page" defaultValue={value?.portal ?? ""} />
        </Field>
        <Field label="Confirmed on" htmlFor={`${p}-confirmed_on`} hint="The day they said they received it.">
          <Input key={value?.confirmed_on} id={`${p}-confirmed_on`} name="confirmed_on" type="date" defaultValue={value?.confirmed_on ?? ""} />
        </Field>
        <Field label="Confirmation number" htmlFor={`${p}-confirmation_ref`}>
          <Input key={value?.confirmation_ref} id={`${p}-confirmation_ref`} name="confirmation_ref" maxLength={200} defaultValue={value?.confirmation_ref ?? ""} />
        </Field>
        <Field label="Follow up on" htmlFor={`${p}-follow_up_on`} hint="Empty: some days after it was sent.">
          <Input key={value?.follow_up_on} id={`${p}-follow_up_on`} name="follow_up_on" type="date" defaultValue={value?.follow_up_on ?? ""} />
        </Field>
        <Field label="What you tailored" htmlFor={`${p}-tailoring_notes`} className="sm:col-span-2">
          <Textarea key={value?.tailoring_notes} id={`${p}-tailoring_notes`} name="tailoring_notes" rows={2} placeholder="Moved the forecasting project up" defaultValue={value?.tailoring_notes ?? ""} />
        </Field>
        </>
      ) : null}
      <Field label="Notes" htmlFor={`${p}-notes`} className="sm:col-span-2">
        <Textarea key={value?.notes} id={`${p}-notes`} name="notes" defaultValue={value?.notes ?? ""} />
      </Field>
    </div>
  );
}
