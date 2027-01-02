import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { Badge, Card, CardTitle, Details, PageHeader, buttonClass, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { scoreJob } from "@/lib/job-score";
import { JOB_STAGES, JOB_STAGE_LABEL, type JobEvent } from "@/lib/job-search";
import {
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUS_LABEL,
  RTR_LABEL,
  WORK_MODE_LABEL,
  findDuplicateSubmissions,
  formatRate,
} from "@/lib/domain";
import { JOB_FORM, seenOf } from "@/lib/seen";
import { JOB_HISTORY, jobHistory } from "@/lib/timeline";
import { routeNames, submissionHref, submissionMarks } from "@/lib/submission-rules";
import type { Activity, Company, Contact, Job, Submission, Task } from "@/lib/types";
import { deleteJob, setJobStage, updateJob } from "../../job-actions";
import { createSubmission } from "../../submission-actions";
import { JobFields } from "../../_components/job-fields";
import { SubmissionFields } from "../../_components/submission-fields";
import { MatchCard, RequirementsCard, type SavedScore } from "../../_components/match-card";
import { all, loadMe } from "../../_components/search-data";
import { loadVersionOptions, suggestResume, type Suggestion } from "../../_components/resume-data";
import { Timeline } from "../../_components/timeline";
import { DuplicateQuestion } from "../../_components/duplicate-question";
import { ActivityLog } from "../../_components/activity-log";
import { SeenField } from "../../_components/seen-field";
import { TaskForm, TaskList } from "../../_components/task-list";
import { SentToClient } from "../../_components/submitted-answer";
import { StageMenu } from "../../_components/stage-menu";
import { PipelineBadge } from "../../_components/status";
import { loadChoices } from "../../_components/submission-choices";
import { findSimilarJobs } from "../../_components/similar-jobs-data";

type JobRow = Job & { end_client: Pick<Company, "id" | "name"> | null };
type SubRow = Submission & {
  vendor: Pick<Company, "id" | "name"> | null;
  recruiter: Pick<Contact, "id" | "full_name" | "phone" | "email"> | null;
};

type Props = { params: Promise<{ id: string }> };

/** Once per request, for the title of the tab and the page. */
const loadJob = cache(async (id: string) => {
  const { supabase } = await requireUser();
  return maybe(await supabase.from("jobs").select("*, end_client:companies(id, name)").eq("id", id).maybeSingle<JobRow>());
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // The page itself says what went wrong.
  const job = await loadJob(id).catch(() => null);
  return { title: job?.title ?? "Job" };
}

export default async function JobPage({ params }: Props) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  const job = await loadJob(id);
  if (!job) notFound();

  const timeZone = await getTimeZone();
  const [subsRes, { companies, contacts }, actsRes, tasksRes, events] = await Promise.all([
    supabase
      .from("submissions")
      .select("*, vendor:companies(id, name), recruiter:contacts(id, full_name, phone, email)")
      .eq("job_id", id)
      .order("created_at"),
    loadChoices(supabase),
    supabase.from("activities").select("*").eq("job_id", id).order("occurred_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("job_id", id).order("completed_at", { nullsFirst: true }).order("due_at"),
    // Oldest first: what is added while this reads comes at the end, and no page is shifted.
    all<JobEvent>((from, to) => supabase.from("job_events").select("*").eq("job_id", id).or(JOB_HISTORY).order("id").range(from, to)),
  ]);
  const submissions = must(subsRes) as SubRow[];
  const duplicates = findDuplicateSubmissions(submissions);
  const sent = submissions.some((s) => s.submitted_at);
  const search = jobSearchEnabled() ? await loadSearchSide(supabase, job) : null;
  const usedVendors = new Set(submissions.map((s) => s.vendor_id));
  const marks = submissionMarks(submissions);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/jobs", label: "Jobs" }}
        title={job.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {job.end_client ? (
              <Link href={`/app/companies/${job.end_client.id}`} className="font-medium text-slate-800 hover:text-indigo-700">
                {job.end_client.name}
              </Link>
            ) : (
              <span>End client not disclosed</span>
            )}
            {job.location ? <span>· {job.location}</span> : null}
            {job.work_mode ? <span>· {WORK_MODE_LABEL[job.work_mode]}</span> : null}
            {job.employment_type ? <span>· {EMPLOYMENT_TYPE_LABEL[job.employment_type]}</span> : null}
            <PayAndReference job={job} />
            {search && job.posted_on ? <span>· Posted {formatDate(job.posted_on, false, "UTC")}</span> : null}
            {search && job.source ? <span>· {job.source}</span> : null}
            {job.duration ? <span>· {job.duration}</span> : null}
            <span>· Added {formatDate(job.created_at, false, timeZone)}</span>
            {job.status !== "open" ? <Badge>{JOB_STATUS_LABEL[job.status]}</Badge> : null}
            {job.source_url ? (
              <a href={job.source_url} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                Posting
              </a>
            ) : null}
            {job.more_links.map((l, i) => (
              <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                Link {i + 2}
              </a>
            ))}
          </span>
        }
        action={
          // What was sent stays on record. The database refuses it too, once 20261227000000_job_search.sql ran.
          sent ? null : (
            <ConfirmButton action={deleteJob} fields={{ id }} label="Delete job" confirmText="Delete this job and all its submissions? Calls, emails, meetings and notes that belong only to this job are deleted. Those that also belong to a contact or a company stay there. Its follow-ups stay, but no longer name the job." />
          )
        }
      />

      {search && !sent ? (
        <ActionForm action={setJobStage} resetOnSuccess={false} resetOnError className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={id} />
          <label htmlFor="job-stage" className="text-sm font-medium text-slate-700">Stage</label>
          <div className="w-40">
          <AutoSubmitSelect key={job.stage} id="job-stage" name="stage" defaultValue={job.stage} className="py-1.5">
            {JOB_STAGES.map((s) => (
              <option key={s} value={s}>
                {JOB_STAGE_LABEL[s]}
              </option>
            ))}
          </AutoSubmitSelect>
          </div>
          <span className="text-sm text-slate-500">Once you apply, the submission&apos;s status takes over.</span>
        </ActionForm>
      ) : null}

      {search && !sent && search.similar.length > 0 ? (
        <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <p className="font-semibold">You may have this job twice</p>
          <ul className="mt-1 space-y-1">
            {search.similar.map((s) => (
              <li key={s.href} className="wrap-anywhere">
                <Link href={s.href} className="underline">{s.label}</Link>: {[...s.reasons, s.differs?.toLowerCase()].filter(Boolean).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {duplicates.length > 0 ? (
        <div role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <p className="font-semibold">Duplicate submission risk</p>
          <p className="mt-1">
            Your profile has been sent to {job.end_client?.name ?? "this client"} by{" "}
            {routeNames(duplicates, "you directly").join(" and ")}. Many clients reject candidates
            who arrive through more than one vendor. Confirm which vendor holds your right to represent, and withdraw the
            other.
          </p>
        </div>
      ) : null}

      {/* After the page itself: it waits for nothing here. */}
      {job.end_client ? (
        <Suspense>
          <SentToClient client={job.end_client} jobId={id} companies={companies} />
        </Suspense>
      ) : null}

      {search ? <MatchCard match={search.match} saved={search.saved} stage={job.stage} timeZone={timeZone} /> : null}
      {search ? <RequirementsCard job={job} /> : null}
      {!search && job.skills.length + job.preferred_skills.length ? (
        <p className="text-sm wrap-anywhere text-slate-700">
          {[job.skills.length ? `Skills: ${job.skills.join(", ")}.` : null, job.preferred_skills.length ? `Preferred: ${job.preferred_skills.join(", ")}.` : null].filter(Boolean).join(" ")}
        </p>
      ) : null}
      {search && !sent ? <ResumeCard jobId={id} suggestion={search.suggestion} any={search.resumes.length > 0} asks={job.skills.length + job.preferred_skills.length > 0} /> : null}

      <Card>
        <CardTitle>Submissions ({submissions.length})</CardTitle>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500">No vendors yet. Add the first one below.</p>
        ) : (
          <ul className="space-y-3">
            {submissions.map((s) => (
              <li
                key={s.id}
                id={`submission-${s.id}`}
                className={`scroll-mt-4 rounded-lg p-4 ring-1 target:ring-2 target:ring-indigo-500 ${duplicates.some((d) => d.id === s.id) ? "bg-amber-50/50 ring-amber-300" : "ring-slate-200"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {s.vendor ? (
                        <Link href={`/app/companies/${s.vendor.id}`} className="hover:text-indigo-700">
                          {s.vendor.name}
                        </Link>
                      ) : (
                        "Direct application"
                      )}
                      {s.recruiter ? (
                        <>
                          {" · "}
                          <Link href={`/app/contacts/${s.recruiter.id}`} className="font-normal text-slate-600 hover:text-indigo-700">
                            {s.recruiter.full_name}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    {marks.has(s.id) ? (
                      <p className="mt-1">
                        <Badge tone={s.duplicate_reason ? "amber" : "slate"}>{marks.get(s.id)}</Badge>
                      </p>
                    ) : null}
                    {s.duplicate_reason ? (
                      <p className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap text-slate-600">
                        Added on {formatDate(s.created_at, false, timeZone)} although {s.vendor ? `a submission through ${s.vendor.name}` : "a direct application"} existed. Reason: {s.duplicate_reason}
                      </p>
                    ) : null}
                    <p className="mt-1 text-sm text-slate-600">
                      {formatRate(s.rate, s.rate_unit)} · RTR {RTR_LABEL[s.rtr].toLowerCase()}
                      {s.submitted_at ? ` · Submitted ${formatDate(s.submitted_at, false, timeZone)}` : ""}
                      {s.follow_up_on ? ` · Follow up on ${formatDate(s.follow_up_on, false, "UTC")}` : ""}
                    </p>
                    {search ? <Receipt s={s} /> : null}
                    {s.resume_version_id && search ? (
                      <p className="mt-1 text-sm text-slate-600">
                        Resume: {search.resumes.find((r) => r.id === s.resume_version_id)?.label ?? "a version that is gone"}{" "}
                        {search.withFile.has(s.resume_version_id) ? <a href={`/app/resumes/file/${s.resume_version_id}`} download className="text-indigo-600 hover:underline">Download</a> : null}
                      </p>
                    ) : null}
                    {s.tailoring_notes ? <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600">Tailored: {s.tailoring_notes}</p> : null}
                    {s.next_step ? <p className="mt-1 text-sm text-slate-800">Next: {s.next_step}</p> : null}
                    {s.notes ? <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600">{s.notes}</p> : null}
                  </div>
                  <PipelineBadge of={s} />
                </div>
                <div className="mt-3 max-w-xl">
                  <StageMenu submission={{ id: s.id, status: s.status, pipeline_stage: s.pipeline_stage, vendor_id: s.vendor_id }} name={s.vendor ? `${job.title} via ${s.vendor.name}` : `${job.title}, no vendor`} />
                </div>
                <p className="mt-3">
                  <Link href={submissionHref(s, `/app/jobs/${id}`)} className={buttonClass.secondary}>
                    Open submission<span className="sr-only"> {s.vendor ? `through ${s.vendor.name}` : "without a vendor"}</span>
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5">
          <Details summary="Add a vendor submission" open={submissions.length === 0}>
            {companies.some((c) => c.kind === "vendor" && !usedVendors.has(c.id)) || !usedVendors.has(null) ? null : (
              <p className="mb-3 text-sm text-slate-500">Every vendor you have is already on this job. Add a new vendor first.</p>
            )}
            <ActionForm action={createSubmission} className="space-y-4" successMessage="Submission added.">
              <SubmissionFields used={usedVendors} jobId={id} companies={companies} contacts={contacts} resumes={search?.resumes} suggested={search?.suggestion?.versionId} timeZone={timeZone} />
              <DuplicateQuestion />
              <SubmitButton>Add submission</SubmitButton>
            </ActionForm>
            <p className="mt-3 text-xs text-slate-500">
              Vendor not listed? <Link href="/app/companies?kind=vendor" className="text-indigo-600 hover:underline">Add it under Vendors</Link>.
            </p>
          </Details>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ActivityLog activities={must(actsRes) as Activity[]} links={{ job_id: id }} contacts={contacts} likely={submissions.map((s) => s.recruiter_id)} />
        <Card>
          <CardTitle>Follow-ups</CardTitle>
          <TaskList tasks={must(tasksRes) as Task[]} now={new Date()} />
          <div className="mt-4 border-t border-slate-100 pt-4">
            <TaskForm links={{ job_id: id }} compact />
          </div>
        </Card>
      </div>

      <Timeline of="job" timeline={jobHistory(events, new Map(submissions.map((s) => [s.id, s.vendor?.name ?? null])), user.id)} versions={null} timeZone={timeZone} />

      {job.description ? (
        <Card>
          <CardTitle>Description</CardTitle>
          <p className="text-sm whitespace-pre-wrap text-slate-700">{job.description}</p>
        </Card>
      ) : null}

      <Details summary="Edit job details">
        <ActionForm requireChanges action={updateJob} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <SeenField seen={seenOf(job, JOB_FORM)} />
          <JobFields value={job} companies={companies} search={search !== null} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
      </Details>
    </div>
  );
}

async function loadSearchSide(supabase: SupabaseClient, job: JobRow) {
  const [me, saved, similar, resumes, suggestion, files] = await Promise.all([
    loadMe(supabase),
    supabase.from("job_scores").select("score, reasons, created_at").eq("job_id", job.id).order("created_at", { ascending: false }).limit(1).maybeSingle<SavedScore>(),
    findSimilarJobs(supabase, { link: job.source_url, reference: job.reference_id, title: job.title, company: job.end_client?.name ?? null, description: job.description, location: job.location }, job.id),
    loadVersionOptions(supabase),
    suggestResume(supabase, job.skills.length ? job.skills : job.preferred_skills),
    supabase.from("submissions").select("version:resume_versions!inner(id, file_name)").eq("job_id", job.id).not("version.file_name", "is", null),
  ]);
  const withFile = new Set(must<{ version: { id: string } }[]>(files).map((f) => f.version.id));
  return { resumes, suggestion, withFile, match: scoreJob(job, me), saved: maybe(saved), similar };
}

/** Where an application went, and whether it was received. */
function Receipt({ s }: { s: Submission }) {
  const confirmed = s.submitted_at && s.confirmed_on ? `Confirmed ${formatDate(s.confirmed_on, false, "UTC")}` : s.status === "submitted" ? "No confirmation yet" : null;
  const facts = [s.portal ? `Applied at ${s.portal}` : null, confirmed, s.confirmation_ref ? `Number ${s.confirmation_ref}` : null].filter(Boolean);
  return facts.length ? <p className="mt-1 text-sm wrap-anywhere text-slate-600">{facts.join(" · ")}</p> : null;
}

function PayAndReference({ job }: { job: Job }) {
  const range = [...new Set([job.salary_min, job.salary_max].filter((v) => v !== null))].map((v) => formatRate(v, job.salary_unit)).join(" to ");
  return (
    <>
      {range || job.pay_note ? <span className="wrap-anywhere">· {range || job.pay_note}</span> : null}
      {job.reference_id ? <span className="wrap-anywhere">· Reference {job.reference_id}</span> : null}
    </>
  );
}

/** Which resume to use. A suggestion with its reason; the person decides. */
function ResumeCard({ jobId, suggestion, any, asks }: { jobId: string; suggestion: Suggestion | null; any: boolean; asks: boolean }) {
  return (
    <Card>
      <CardTitle>Resume</CardTitle>
      <div className="space-y-2 text-sm text-slate-700">
        {suggestion ? (
          <>
            <p>
              Suggested: <Link href={`/app/resumes/${suggestion.resumeId}`} className="font-medium text-indigo-600 hover:underline">{suggestion.label}</Link>
            </p>
            <p>
              It names {suggestion.named.join(", ")}.{suggestion.missing.length ? ` It does not name ${suggestion.missing.join(", ")}. Add only what is true.` : ""}
            </p>
          </>
        ) : (
          <p>
            {!any ? "You have no resume here yet." : asks ? "None of your resume texts names the skills this job asks for." : "This job lists no skills, so no resume can be suggested."}
          </p>
        )}
        <p>
          <Link href={any ? `/app/resumes?job=${jobId}` : "/app/resumes"} className="text-indigo-600 hover:underline">{any ? "Make a resume for this job" : "Add your resume"}</Link>
        </p>
      </div>
    </Card>
  );
}
