import { Field, Input, Select, Textarea } from "@/components/ui";
import { RTR_LABEL, RTR_STATUSES, SUBMISSION_STATUSES, SUBMISSION_STATUS_LABEL } from "@/lib/domain";
import { dayKey } from "@/lib/timezone";
import type { Company, Contact, Submission } from "@/lib/types";
import { CompanyOptions, ContactOptions } from "./options";

type CompanyRef = Pick<Company, "id" | "name" | "kind">;
type ContactRef = Pick<Contact, "id" | "full_name">;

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
