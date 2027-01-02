import { Field, Input, Select, Textarea } from "@/components/ui";
import { RTR_LABEL, RTR_STATUSES, SUBMISSION_STATUSES } from "@/lib/domain";
import { statusLabel } from "@/lib/stages";
import { dayKey } from "@/lib/timezone";
import { NEW_VENDOR } from "@/lib/validation";
import type { Submission } from "@/lib/types";
import { DoNotUseNote } from "./choice-note";
import { NewVendorQuestion } from "./new-vendor-question";
import { CompanyOptions } from "./options";
import { RecruiterSelect } from "./recruiter-select";
import type { CompanyChoice, ContactChoice } from "./submission-choices";

export function SubmissionFields({
  value,
  jobId,
  companies,
  contacts,
  resumes,
  suggested,
  timeZone,
  used,
}: {
  value?: Partial<Submission>;
  timeZone: string;
  /** The vendors that already have a submission for this job, and null for a direct application. */
  used: ReadonlySet<string | null>;
  /** The resume versions to choose from. Also shows the other fields of the job search. */
  resumes?: { id: string; label: string; archived: boolean }[];
  suggested?: string;
  jobId: string;
  companies: CompanyChoice[];
  contacts: ContactChoice[];
}) {
  const p = value?.id ?? "new-sub";
  const known = (vendor: string | null) => (used.has(vendor) && !(value && value.vendor_id === vendor) ? " (already on this job)" : "");
  // The keys: a saved value can change outside this form, and the field could keep showing the old one, which the next save
  // would bring back. A field that the other tab also changed shows the other tab's value. Everything else the person typed stays.
  return (
    <div className="group/submission grid gap-4 sm:grid-cols-2">
      {value ? null : <input type="hidden" name="job_id" value={jobId} />}
      <div className="min-w-0">
      <Field label="Vendor" htmlFor={`${p}-vendor_id`} hint="Leave empty if you applied directly.">
        <Select key={value?.vendor_id} id={`${p}-vendor_id`} name="vendor_id" defaultValue={value?.vendor_id ?? ""}>
          <option value="">Direct application{known(null)}</option>
          {value ? null : <option value={NEW_VENDOR}>New vendor (not in this list)</option>}
          <CompanyOptions companies={companies.map((c) => ({ ...c, name: c.name + known(c.id) }))} kinds={["vendor"]} current={value?.vendor_id} />
        </Select>
      </Field>
      <DoNotUseNote key={value?.vendor_id} field="vendor_id" saved={value?.vendor_id} companies={companies} />
      {/* Shown while "New vendor" is chosen, also before the page's scripts have loaded. The server reads it only then. */}
      {value ? null : (
        <div className="mt-3 hidden group-has-[option[value=new]:checked]/submission:block">
          <Field label="Name of the new vendor" htmlFor={`${p}-new_vendor`} hint="It is added to your vendors. You can fill in the rest later.">
            <Input id={`${p}-new_vendor`} name="new_vendor" maxLength={160} autoComplete="off" />
          </Field>
          <NewVendorQuestion />
        </div>
      )}
      </div>
      <Field label="Recruiter" htmlFor={`${p}-recruiter_id`}>
        <RecruiterSelect key={value?.recruiter_id} id={`${p}-recruiter_id`} saved={value?.recruiter_id ?? ""} vendor={value?.vendor_id ?? ""} vendors={companies} contacts={contacts} />
      </Field>
      <Field label="Status" htmlFor={`${p}-status`}>
        <Select key={value?.status} id={`${p}-status`} name="status" defaultValue={value?.status ?? "prospect"}>
          {SUBMISSION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s, value)}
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
      {/* Shown while RTR is Signed, also before the page's scripts have loaded. The server empties it for any other answer. */}
      <Field
        label="RTR expires on"
        htmlFor={`${p}-rtr_expires_on`}
        hint="Leave empty if it has no end date."
        className="hidden group-has-[option[value=signed]:checked]/submission:block has-[[data-field-error]]:block"
      >
        <Input key={value?.rtr_expires_on} id={`${p}-rtr_expires_on`} name="rtr_expires_on" type="date" defaultValue={value?.rtr_expires_on ?? ""} />
      </Field>
      <Field label="First contact on" htmlFor={`${p}-contacted_on`} hint="The day you first talked to the vendor about this job.">
        <Input key={value?.contacted_at} id={`${p}-contacted_on`} name="contacted_on" type="date" defaultValue={value?.contacted_at ? dayKey(new Date(value.contacted_at), timeZone) : ""} />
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
      <Field label="Date sent" htmlFor={`${p}-sent_on`} hint="Empty: the day you mark it as sent.">
        <Input key={value?.submitted_at} id={`${p}-sent_on`} name="sent_on" type="date" defaultValue={value?.submitted_at ? dayKey(new Date(value.submitted_at), timeZone) : ""} />
      </Field>
      <Field label="Follow up on" htmlFor={`${p}-follow_up_on`} hint={resumes ? "Empty: some days after it was sent." : undefined}>
        <Input key={value?.follow_up_on} id={`${p}-follow_up_on`} name="follow_up_on" type="date" defaultValue={value?.follow_up_on ?? ""} />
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
        <Field label="Where you applied" htmlFor={`${p}-portal`}>
          <Input key={value?.portal} id={`${p}-portal`} name="portal" maxLength={300} placeholder="Company careers page" defaultValue={value?.portal ?? ""} />
        </Field>
        <Field label="Confirmed on" htmlFor={`${p}-confirmed_on`} hint="The day they said they received it.">
          <Input key={value?.confirmed_on} id={`${p}-confirmed_on`} name="confirmed_on" type="date" defaultValue={value?.confirmed_on ?? ""} />
        </Field>
        <Field label="Confirmation number" htmlFor={`${p}-confirmation_ref`}>
          <Input key={value?.confirmation_ref} id={`${p}-confirmation_ref`} name="confirmation_ref" maxLength={200} defaultValue={value?.confirmation_ref ?? ""} />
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
