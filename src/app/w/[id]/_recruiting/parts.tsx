import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, Field, Input, Select, Textarea, type BadgeTone } from "@/components/ui";
import type { Teammate } from "@/lib/crm";
import {
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUSES,
  JOB_STATUS_LABEL,
  SUBMISSION_STATUS_LABEL,
  WORK_MODES,
  WORK_MODE_LABEL,
  type RateUnit,
  type SubmissionStatus,
} from "@/lib/domain";
import { ARRANGEMENTS, ARRANGEMENT_LABEL, approvalState, type Candidate, type OrgJob, type OrgSubmission } from "@/lib/recruiting";
import { TeamOptions } from "../_crm/parts";

export const CANDIDATE_COLUMNS = "*, missing_checks, contact:contacts!inner(id, full_name, title, email, phone), employer:companies(id, name)";
export const SUBMISSION_COLUMNS =
  "*, missing_checks, job:jobs!inner(id, title, client:companies(id, name)), candidate:candidates!inner(id, contact:contacts!inner(full_name)), vendor:companies(id, name)";

const stageTone: Partial<Record<SubmissionStatus, BadgeTone>> = { offer: "amber", accepted: "green", rejected: "red", withdrawn: "red", prospect: "slate" };
export const StageBadge = ({ status }: { status: SubmissionStatus }) => <Badge tone={stageTone[status] ?? "blue"}>{SUBMISSION_STATUS_LABEL[status]}</Badge>;

export function ApprovalBadge({ candidate }: { candidate: Pick<Candidate, "approved_at" | "missing_checks"> }) {
  const state = approvalState(candidate);
  return <Badge tone={state.tone}>{state.label}</Badge>;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-slate-500">{k}</dt>
          <dd className="break-words">{v || "Not set"}</dd>
        </div>
      ))}
    </dl>
  );
}

export const Skills = ({ skills }: { skills: string[] }) =>
  skills.length ? (
    <div className="flex flex-wrap gap-1">
      {skills.map((s) => (
        <Badge key={s}>{s}</Badge>
      ))}
    </div>
  ) : null;

/** A company typed by name: pick one from the list or add a new one. */
export function CompanyInput({ name, label, value, companies, hint }: { name: string; label: string; value?: string; companies: string[]; hint?: string }) {
  return (
    <Field label={label} htmlFor={name} hint={hint ?? "A name that is not in the list is added as a new company."}>
      <Input id={name} name={name} list={`${name}-list`} defaultValue={value} maxLength={160} autoComplete="off" />
      <datalist id={`${name}-list`}>
        {companies.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </Field>
  );
}

export function RateFields({ label, name, value, unit, prefix }: { label: string; name: string; value?: number | null; unit?: RateUnit; prefix: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <Field label={label} htmlFor={`${prefix}-rate`}>
        <Input id={`${prefix}-rate`} name={name} inputMode="decimal" placeholder="72.50" defaultValue={value ?? ""} />
      </Field>
      <Select name="rate_unit" aria-label={`${label}: per`} defaultValue={unit ?? "hourly"}>
        <option value="hourly">per hour</option>
        <option value="annual">per year</option>
      </Select>
    </div>
  );
}

export function CandidateFields({ value, companies, team, person }: { value?: Candidate; companies: string[]; team: Teammate[]; person: "new" | "existing" }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {person === "new" ? (
        <>
          <Field label="Name" htmlFor="full_name" className="sm:col-span-2">
            <Input id="full_name" name="full_name" maxLength={120} required />
          </Field>
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" />
          </Field>
          <Field label="Phone" htmlFor="phone">
            <Input id="phone" name="phone" type="tel" />
          </Field>
        </>
      ) : null}
      <Field label="How they work" htmlFor="arrangement" hint={value?.approved_at ? "Changing this withdraws the approval." : undefined}>
        <Select id="arrangement" name="arrangement" defaultValue={value?.arrangement ?? "w2"}>
          {ARRANGEMENTS.map((a) => (
            <option key={a} value={a}>
              {ARRANGEMENT_LABEL[a]}
            </option>
          ))}
        </Select>
      </Field>
      <CompanyInput name="employer_name" label="Current employer" value={value?.employer?.name} companies={companies} hint="For C2C and subcontractors, the company that employs them." />
      <Field label="Skills" htmlFor="skills" hint="Separate skills with commas. They are used to match jobs.">
        <Input id="skills" name="skills" defaultValue={value?.skills.join(", ")} placeholder="java, spring, aws" />
      </Field>
      <RateFields label="Rate they ask for" name="desired_rate" value={value?.desired_rate} unit={value?.rate_unit} prefix="desired" />
      <Field label="Location" htmlFor="location">
        <Input id="location" name="location" defaultValue={value?.location ?? ""} maxLength={120} />
      </Field>
      <Field label="Availability" htmlFor="availability">
        <Input id="availability" name="availability" defaultValue={value?.availability ?? ""} placeholder="2 weeks notice" maxLength={120} />
      </Field>
      <Field label="Work status they told you" htmlFor="work_status" hint="For reference only. It never counts as verified.">
        <Input id="work_status" name="work_status" defaultValue={value?.work_status ?? ""} maxLength={120} />
      </Field>
      {team.length > 1 ? (
        <Field label="Looked after by" htmlFor="owner_id">
          <Select id="owner_id" name="owner_id" defaultValue={value?.owner_id ?? ""}>
            <TeamOptions team={team} none="Nobody" />
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="owner_id" value={value?.owner_id ?? ""} />
      )}
      {value ? (
        <Field label="Status" htmlFor="status">
          <Select id="status" name="status" defaultValue={value.status}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
      ) : null}
      <Field label="Recruiting notes" htmlFor="notes" className="sm:col-span-2" hint="Only people who can see candidates can read these.">
        <Textarea id="notes" name="notes" defaultValue={value?.notes ?? ""} maxLength={5000} />
      </Field>
    </div>
  );
}

export function JobFields({ value, companies }: { value?: OrgJob; companies: string[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Job title" htmlFor="title">
        <Input id="title" name="title" defaultValue={value?.title} maxLength={160} required />
      </Field>
      <CompanyInput name="client_name" label="Client" value={value?.client?.name} companies={companies} />
      <Field label="Skills" htmlFor="skills" hint="Separate skills with commas. They are used to match candidates.">
        <Input id="skills" name="skills" defaultValue={value?.skills.join(", ")} placeholder="java, spring, aws" />
      </Field>
      <Field label="Openings" htmlFor="openings">
        <Input id="openings" name="openings" type="number" min={1} max={999} defaultValue={value?.openings ?? 1} />
      </Field>
      <Field label="Type" htmlFor="employment_type">
        <Select id="employment_type" name="employment_type" defaultValue={value?.employment_type ?? "contract"}>
          {EMPLOYMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EMPLOYMENT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Where" htmlFor="work_mode">
        <Select id="work_mode" name="work_mode" defaultValue={value?.work_mode ?? ""}>
          <option value="">Not set</option>
          {WORK_MODES.map((m) => (
            <option key={m} value={m}>
              {WORK_MODE_LABEL[m]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Location" htmlFor="location">
        <Input id="location" name="location" defaultValue={value?.location ?? ""} maxLength={120} />
      </Field>
      <Field label="Duration" htmlFor="duration">
        <Input id="duration" name="duration" defaultValue={value?.duration ?? ""} placeholder="12 months" maxLength={80} />
      </Field>
      {value ? (
        <Field label="Status" htmlFor="status">
          <Select id="status" name="status" defaultValue={value.status}>
            {JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {JOB_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Description" htmlFor="description" className="sm:col-span-2">
        <Textarea id="description" name="description" rows={6} defaultValue={value?.description ?? ""} maxLength={20000} />
      </Field>
    </div>
  );
}

/** Submissions, each with the side that the page is not already about. */
export function SubmissionList({ ws, submissions, show, empty }: { ws: string; submissions: OrgSubmission[]; show: "candidate" | "job" | "both"; empty: string }) {
  if (!submissions.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {submissions.map((s) => {
        const job = [s.job.title, s.job.client?.name].filter(Boolean).join(", ");
        const name = s.candidate.contact.full_name;
        return (
          <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <Link href={`/w/${ws}/submissions/${s.id}`} className="font-medium hover:text-indigo-700">
                {show === "job" ? job : name}
              </Link>
              <p className="text-xs text-slate-500">
                {[show === "both" ? job : null, s.vendor ? `via ${s.vendor.name}` : null, s.next_step].filter(Boolean).join(" · ")}
              </p>
            </div>
            {s.status === "prospect" && s.missing_checks.length ? <Badge tone="amber">{s.missing_checks.length} missing</Badge> : null}
            <StageBadge status={s.status} />
          </li>
        );
      })}
    </ul>
  );
}
