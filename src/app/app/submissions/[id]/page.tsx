import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Textarea, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CLOSED_STATUSES, EMPLOYMENT_TYPE_LABEL, RTR_LABEL, SENT_TO_CLIENT, WORK_MODE_LABEL, formatRate } from "@/lib/domain";
import { jobSearchEnabled } from "@/lib/env";
import { getTimeZone } from "@/lib/request-timezone";
import { backTo, firstOnRoute, onRoute, submissionHref, submissionMarks } from "@/lib/submission-rules";
import { wasDeleted } from "@/lib/timeline";
import { dayKey } from "@/lib/timezone";
import type { Company, Submission } from "@/lib/types";
import { deleteSubmission, followedUp, saveNextStep, saveNotes, updateSubmission } from "../../submission-actions";
import { ActivityForm } from "../../_components/activity-log";
import { alertsOf } from "../../_components/alerts";
import { DuplicateQuestion } from "../../_components/duplicate-question";
import { EditLink } from "../../_components/edit-link";
import { Interviews } from "../../_components/interviews";
import { PartFailed } from "../../_components/part-failed";
import { StatusBadge } from "../../_components/status";
import { StatusMenu } from "../../_components/status-menu";
import { SubmissionFields } from "../../_components/submission-fields";
import { TaskForm, TaskList } from "../../_components/task-list";
import { Timeline } from "../../_components/timeline";
import { loadParts, loadSubmission } from "./data";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string | string[] }> };

const RELATIONSHIP_LABEL: Record<NonNullable<Company["relationship"]>, string> = { active: "Active", preferred: "Preferred", paused: "Paused", avoid: "Do not use" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // The page itself says what went wrong.
  const s = await loadSubmission(id).catch(() => null);
  return { title: s ? [s.job.title, s.vendor ? `via ${s.vendor.name}` : null].filter(Boolean).join(" ") : "Submission" };
}

export default async function SubmissionPage({ params, searchParams }: Props) {
  await requireUser();
  const { id } = await params;
  const s = await loadSubmission(id);
  if (!s) notFound();
  const search = jobSearchEnabled();
  const timeZone = await getTimeZone();
  const { siblings, interviews, tasks, choices, resumes, timeline, userId } = await loadParts(s, search);

  const today = dayKey(new Date(), timeZone);
  const rows = siblings.value ?? [];
  const later = onRoute(rows, s).filter((r) => r.created_at > s.created_at && (s.vendor_id !== null || r.duplicate_of === s.id));
  const marks = submissionMarks(rows);
  const mark = marks.get(id) ?? (s.duplicate_reason ? "Exception" : null);
  const first = firstOnRoute(rows, s);
  const alerts = alertsOf(s, today, new Set(rows.filter((r) => SENT_TO_CLIENT.has(r.status)).map((r) => r.vendor_id)));
  const open = s.status !== "accepted" && !CLOSED_STATUSES.includes(s.status);

  // Without a vendor it is a direct application, unless the vendor was deleted. If the history cannot be read, nobody knows.
  const noVendor = wasDeleted(timeline, "vendor") ? "Vendor was removed" : "failed" in timeline ? "No vendor" : "Direct application";
  const existed = s.vendor ? `a submission through ${s.vendor.name}` : noVendor === "Direct application" ? "a direct application" : "another submission through the same vendor";
  const from = backTo((await searchParams).from);
  const field = (name: string) => `${id}-${name}`; // ids of SubmissionFields
  const seen = (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="$status_before" value={s.status} />
      <input type="hidden" name="$version" value={s.updated_at} />
    </>
  );

  return (
    <div className="space-y-6 wrap-anywhere">
      <PageHeader
        back={from && from.href !== `/app/jobs/${s.job_id}` ? from : { href: `/app/jobs/${s.job_id}`, label: s.job.title }}
        title={s.job.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              {s.job.end_client?.name ?? "Client not disclosed"} · {s.vendor ? `via ${s.vendor.name}` : noVendor}
            </span>
            <StatusBadge status={s.status} />
            {mark ? <Badge tone={s.duplicate_reason ? "amber" : "slate"}>{mark}</Badge> : null}
          </span>
        }
      />

      {s.duplicate_reason ? (
        <p className="text-sm whitespace-pre-wrap text-slate-700">
          Added on {formatDate(s.created_at, false, timeZone)} although {existed} existed. Reason: {s.duplicate_reason}
        </p>
      ) : null}
      {first ? (
        <p className="text-sm">
          <Link href={submissionHref(first)} className="text-indigo-600 underline">Open the first submission</Link>
        </p>
      ) : null}
      {later.map((r) => (
        <p key={r.id} className="text-sm text-slate-700">
          There is also {aOr(marks.get(r.id) ?? "another submission")} {s.vendor_id ? "through this vendor" : "for this job"}.{" "}
          <Link href={submissionHref(r)} className="text-indigo-600 underline">Open it</Link>
        </p>
      ))}
      {siblings.failed !== undefined ? <PartFailed what="the other submissions of this job" reference={siblings.failed} /> : null}

      {alerts.length ? (
        <section aria-label="Needs attention" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <ul className="space-y-1">
            {alerts.map((a) => (
              <li key={a.text} className={a.tone === "red" ? "font-medium text-red-700" : undefined}>
                {a.text}.{" "}
                {a.about === "follow_up" ? <EditLink field="follow-up-on">Set a new follow-up date</EditLink> : null}
                {a.about === "rtr" ? <EditLink field={field("rtr")}>Change the RTR</EditLink> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>Status and next step</CardTitle>
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <span aria-hidden className="text-sm font-medium text-slate-700">Status</span>
              <StatusMenu submission={s} />
            </div>
            <ActionForm action={saveNextStep} requireChanges resetOnSuccess={false} successMessage="Saved." className="space-y-4">
              {seen}
              <Field label="Next step" htmlFor="next-step">
                <Input key={s.next_step} id="next-step" name="next_step" maxLength={300} placeholder="Call Rita about the rate" defaultValue={s.next_step ?? ""} />
              </Field>
              <Field label="Follow up on" htmlFor="follow-up-on">
                <Input key={s.follow_up_on} id="follow-up-on" name="follow_up_on" type="date" defaultValue={s.follow_up_on ?? ""} />
              </Field>
              <SubmitButton variant="secondary">Save next step</SubmitButton>
            </ActionForm>
            {open && s.follow_up_on ? (
              <ActionForm action={followedUp} resetOnSuccess={false}>
                <input type="hidden" name="id" value={id} />
                <SubmitButton variant="secondary">Followed up</SubmitButton>
              </ActionForm>
            ) : null}
            <div className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Tasks</h3>
              {tasks.failed !== undefined ? <PartFailed what="the tasks" reference={tasks.failed} /> : <TaskList tasks={tasks.value} now={new Date()} />}
              <div className="mt-4">
                <TaskForm links={{ submission_id: id, job_id: s.job_id }} compact />
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Details</CardTitle>
          <dl className="space-y-3 text-sm">
            <Fact name="Job">
              <Link href={`/app/jobs/${s.job_id}`} className="text-indigo-600 hover:underline">{s.job.title}</Link>
              <Line>{[s.job.location, s.job.work_mode && WORK_MODE_LABEL[s.job.work_mode], s.job.employment_type && EMPLOYMENT_TYPE_LABEL[s.job.employment_type]]}</Line>
            </Fact>
            <Fact name="Vendor">
              {s.vendor ? (
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/app/companies/${s.vendor.id}`} className="text-indigo-600 hover:underline">{s.vendor.name}</Link>
                  {s.vendor.relationship ? <Badge tone={s.vendor.relationship === "avoid" ? "red" : "slate"}>{RELATIONSHIP_LABEL[s.vendor.relationship]}</Badge> : null}
                  {s.vendor.archived_at ? <Badge>Archived</Badge> : null}
                </span>
              ) : (
                noVendor
              )}
            </Fact>
            <Fact name="Recruiter">
              {s.recruiter ? (
                <>
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/contacts/${s.recruiter.id}`} className="text-indigo-600 hover:underline">{s.recruiter.full_name}</Link>
                    {s.recruiter.archived_at ? <Badge>Archived</Badge> : null}
                  </span>
                  {s.recruiter.email ? <a href={`mailto:${s.recruiter.email}`} className="block py-1 text-indigo-600 hover:underline">{s.recruiter.email}</a> : null}
                  {s.recruiter.phone ? <a href={`tel:${s.recruiter.phone.replace(/[^\d+]/g, "")}`} className="block py-1 text-indigo-600 hover:underline">{s.recruiter.phone}</a> : null}
                </>
              ) : (
                <>
                  {wasDeleted(timeline, "recruiter") ? "Recruiter was removed." : "No recruiter."} <EditLink field={field("recruiter_id")}>Add one</EditLink>
                </>
              )}
            </Fact>
            <Fact name="Rate">{s.rate === null ? <None /> : formatRate(s.rate, s.rate_unit)}</Fact>
            <Fact name="Right to represent">
              {RTR_LABEL[s.rtr]}
              {s.rtr === "signed" ? <Line>{[expiry(s, today)]}</Line> : null}
            </Fact>
            <Fact name="Vendor contacted">{s.contacted_at ? formatDate(s.contacted_at, false, timeZone) : <None />}</Fact>
            <Fact name="Submitted on">{s.submitted_at ? formatDate(s.submitted_at, false, timeZone) : <None />}</Fact>
            {search ? (
              <Fact name="Resume used">
                {!s.resume_version_id ? (
                  <None />
                ) : resumes.failed !== undefined ? (
                  <PartFailed what="the name of the resume" reference={resumes.failed} />
                ) : (
                  <>
                    {resumes.value.find((r) => r.id === s.resume_version_id)?.label ?? "A version that is gone"}{" "}
                    {s.resume?.file_name ? <a href={`/app/resumes/file/${s.resume.id}`} download className="text-indigo-600 hover:underline">Download</a> : null}
                  </>
                )}
              </Fact>
            ) : null}
            {search && s.tailoring_notes ? <Fact name="What you tailored"><span className="whitespace-pre-wrap">{s.tailoring_notes}</span></Fact> : null}
            {s.portal ? <Fact name="Where you applied">{s.portal}</Fact> : null}
            {s.confirmed_on ? <Fact name="Confirmed on">{formatDate(s.confirmed_on, false, "UTC")}</Fact> : null}
            {s.confirmation_ref ? <Fact name="Confirmation number">{s.confirmation_ref}</Fact> : null}
          </dl>
        </Card>

        <Card>
          <CardTitle>Interviews</CardTitle>
          {interviews.failed !== undefined ? <PartFailed what="the interviews" reference={interviews.failed} /> : <Interviews submission={s} interviews={interviews.value} timeZone={timeZone} />}
        </Card>

        <Card>
          <CardTitle>Notes</CardTitle>
          <ActionForm action={saveNotes} requireChanges resetOnSuccess={false} successMessage="Saved." className="space-y-4">
            {seen}
            <Field label="Your notes" htmlFor="notes" hint={s.notes ? "Only you can see them." : "No notes yet. Only you can see them."}>
              <Textarea key={s.notes} id="notes" name="notes" rows={5} maxLength={5000} defaultValue={s.notes ?? ""} className="field-sizing-content min-h-28" />
            </Field>
            <SubmitButton variant="secondary">Save notes</SubmitButton>
          </ActionForm>
        </Card>
      </div>

      <Timeline timeline={timeline} versions={resumes.value ?? []} timeZone={timeZone}>
        <ActivityForm links={{ submission_id: id, job_id: s.job_id }} contacts={choices.value?.contacts} likely={[s.recruiter_id]} />
      </Timeline>

      <Details summary="Edit submission">
        {choices.failed !== undefined || resumes.failed !== undefined ? (
          <PartFailed what="the form" reference={(choices.failed ?? resumes.failed)!} />
        ) : (
          <ActionForm requireChanges action={updateSubmission} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
            {seen}
            <SubmissionFields
              used={new Set(rows.map((r) => r.vendor_id))}
              value={s}
              jobId={s.job_id}
              {...choices.value}
              resumes={search ? resumes.value : undefined}
              timeZone={timeZone}
            />
            <DuplicateQuestion />
            <SubmitButton>Save submission</SubmitButton>
          </ActionForm>
        )}
        <div className="mt-6 border-t border-slate-100 pt-4">
          {s.submitted_at ? (
            <p className="text-sm text-slate-500">This was sent, so it stays on record. Set its status to Withdrawn instead of removing it. Marked by mistake? Set it back to Prospect first.</p>
          ) : (
            <ConfirmButton action={deleteSubmission} fields={{ id }} label="Remove submission" confirmText="Remove this submission? The calls, emails, meetings and notes logged on the job stay." />
          )}
        </div>
      </Details>

      <p className="text-xs text-slate-600">
        Added {formatDate(s.created_at, true, timeZone)}
        {s.user_id === userId ? " by you" : ""}. Last changed {formatDate(s.updated_at, true, timeZone)}.
      </p>
    </div>
  );
}

/** "a 2nd submission", "an Exception: 2nd submission" */
const aOr = (mark: string) => (mark.startsWith("Exception") ? "an exception" + mark.slice("Exception".length) : mark.startsWith("another") ? mark : `a ${mark}`);

/** "Expires Jan 15 (in 17 days)" */
function expiry(s: Pick<Submission, "rtr_expires_on">, today: string): string {
  if (!s.rtr_expires_on) return "No expiry date recorded";
  const days = Math.round((Date.parse(s.rtr_expires_on) - Date.parse(today)) / 86_400_000);
  const day = formatDate(s.rtr_expires_on, false, "UTC");
  if (days < 0) return `Expired ${day}`;
  return `Expires ${day} (${days === 0 ? "today" : `in ${days} ${days === 1 ? "day" : "days"}`})`;
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 sm:grid-cols-[10rem_1fr]">
      <dt className="text-slate-600">{name}</dt>
      <dd className="min-w-0 text-slate-900">{children}</dd>
    </div>
  );
}

function Line({ children }: { children: (string | null | undefined)[] }) {
  const text = children.filter(Boolean).join(" · ");
  return text ? <span className="block text-slate-600">{text}</span> : null;
}

const None = () => <span className="text-slate-600">Not recorded</span>;
