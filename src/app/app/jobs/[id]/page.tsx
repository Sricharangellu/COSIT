import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { Badge, Card, CardTitle, Details, PageHeader, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { scoreJob } from "@/lib/job-score";
import { JOB_STAGES, JOB_STAGE_LABEL } from "@/lib/job-search";
import {
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUS_LABEL,
  RTR_LABEL,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  WORK_MODE_LABEL,
  findDuplicateSubmissions,
  formatRate,
} from "@/lib/domain";
import type { Activity, Company, Contact, Job, Submission, Task } from "@/lib/types";
import {
  createSubmission,
  deleteJob,
  deleteSubmission,
  setJobStage,
  setSubmissionStatus,
  updateJob,
  updateSubmission,
} from "../../actions";
import { JobFields, SubmissionFields } from "../../_components/fields";
import { MatchCard, RequirementsCard, type SavedScore } from "../../_components/match-card";
import { loadMe, must } from "../../_components/search-data";
import { ActivityLog } from "../../_components/activity-log";
import { TaskForm, TaskList } from "../../_components/task-list";
import { StatusBadge } from "../../_components/status";

export const metadata: Metadata = { title: "Job" };

type JobRow = Job & { end_client: Pick<Company, "id" | "name"> | null };
type SubRow = Submission & {
  vendor: Pick<Company, "id" | "name"> | null;
  recruiter: Pick<Contact, "id" | "full_name" | "phone" | "email"> | null;
};

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { data: job } = await supabase
    .from("jobs")
    .select("*, end_client:companies(id, name)")
    .eq("id", id)
    .maybeSingle<JobRow>();
  if (!job) notFound();

  const timeZone = await getTimeZone();
  const [subsRes, companiesRes, contactsRes, actsRes, tasksRes] = await Promise.all([
    supabase
      .from("submissions")
      .select("*, vendor:companies(id, name), recruiter:contacts(id, full_name, phone, email)")
      .eq("job_id", id)
      .order("created_at"),
    supabase.from("companies").select("id, name, kind").order("name"),
    supabase.from("contacts").select("id, full_name").order("full_name"),
    supabase.from("activities").select("*").eq("job_id", id).order("occurred_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("job_id", id).order("completed_at", { nullsFirst: true }).order("due_at"),
  ]);
  const submissions = (subsRes.data ?? []) as SubRow[];
  const companies = (companiesRes.data ?? []) as Company[];
  const contacts = (contactsRes.data ?? []) as Contact[];
  const duplicates = findDuplicateSubmissions(submissions);
  const sent = submissions.some((s) => s.submitted_at);
  const search = jobSearchEnabled() ? await loadSearchSide(supabase, job) : null;
  const usedVendors = new Set(submissions.map((s) => s.vendor_id ?? "direct"));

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
            {search ? <SearchFacts job={job} /> : null}
            {job.duration ? <span>· {job.duration}</span> : null}
            {job.status !== "open" ? <Badge>{JOB_STATUS_LABEL[job.status]}</Badge> : null}
            {job.source_url ? (
              <a href={job.source_url} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                Posting
              </a>
            ) : null}
            {search
              ? job.more_links.map((l, i) => (
                  <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                    Link {i + 2}
                  </a>
                ))
              : null}
          </span>
        }
        action={
          // The database refuses this too. What was sent stays on record.
          sent ? null : (
            <ConfirmButton action={deleteJob} fields={{ id }} label="Delete job" confirmText="Delete this job and all its submissions?" />
          )
        }
      />

      {search && !sent ? (
        <ActionForm action={setJobStage} resetOnSuccess={false} className="flex flex-wrap items-center gap-3">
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
              <li key={s.id}>
                <Link href={`/app/jobs/${s.id}`} className="underline">{s.title}</Link>: {s.reason.toLowerCase()}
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
            {duplicates.map((s) => s.vendor?.name ?? "you directly").join(" and ")}. Many clients reject candidates
            who arrive through more than one vendor. Confirm which vendor holds your right to represent, and withdraw the
            other.
          </p>
        </div>
      ) : null}

      {search ? <MatchCard match={search.match} saved={search.saved} stage={job.stage} timeZone={timeZone} /> : null}
      {search ? <RequirementsCard job={job} /> : null}

      <Card>
        <CardTitle>Submissions ({submissions.length})</CardTitle>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500">No vendors yet. Add the first one below.</p>
        ) : (
          <ul className="space-y-3">
            {submissions.map((s) => (
              <li
                key={s.id}
                className={`rounded-lg p-4 ring-1 ${duplicates.some((d) => d.id === s.id) ? "bg-amber-50/50 ring-amber-300" : "ring-slate-200"}`}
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
                    <p className="mt-1 text-sm text-slate-600">
                      {formatRate(s.rate, s.rate_unit)} · RTR {RTR_LABEL[s.rtr].toLowerCase()}
                      {s.submitted_at ? ` · Submitted ${formatDate(s.submitted_at, false, timeZone)}` : ""}
                    </p>
                    {s.next_step ? <p className="mt-1 text-sm text-slate-800">Next: {s.next_step}</p> : null}
                    {s.notes ? <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600">{s.notes}</p> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={s.status} />
                    <form action={setSubmissionStatus}>
                      <input type="hidden" name="id" value={s.id} />
                      <label htmlFor={`status-${s.id}`} className="sr-only">Change status</label>
                      <AutoSubmitSelect key={s.status} id={`status-${s.id}`} name="status" defaultValue={s.status} className="w-36 py-1.5">
                        {SUBMISSION_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {SUBMISSION_STATUS_LABEL[st]}
                          </option>
                        ))}
                      </AutoSubmitSelect>
                      <noscript><button type="submit">Update</button></noscript>
                    </form>
                  </div>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-indigo-700">Edit submission</summary>
                  <div className="mt-3 space-y-3">
                    <ActionForm requireChanges action={updateSubmission} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
                      <input type="hidden" name="id" value={s.id} />
                      <SubmissionFields value={s} jobId={id} companies={companies} contacts={contacts} followUp={jobSearchEnabled()} />
                      <SubmitButton>Save submission</SubmitButton>
                    </ActionForm>
                    {s.submitted_at ? (
                      <p className="text-sm text-slate-500">This was sent, so it stays on record. Set its status to Withdrawn instead of removing it.</p>
                    ) : (
                      <ConfirmButton action={deleteSubmission} fields={{ id: s.id }} label="Remove submission" confirmText="Remove this submission?" />
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5">
          <Details summary="Add a vendor submission" open={submissions.length === 0}>
            {companies.some((c) => c.kind === "vendor" && !usedVendors.has(c.id)) || !usedVendors.has("direct") ? null : (
              <p className="mb-3 text-sm text-slate-500">Every vendor you have is already on this job. Add a new vendor first.</p>
            )}
            <ActionForm action={createSubmission} className="space-y-4" successMessage="Submission added.">
              <SubmissionFields jobId={id} companies={companies} contacts={contacts} followUp={jobSearchEnabled()} />
              <SubmitButton>Add submission</SubmitButton>
            </ActionForm>
            <p className="mt-3 text-xs text-slate-500">
              Vendor not listed? <Link href="/app/companies" className="text-indigo-600 hover:underline">Add it under Vendors &amp; companies</Link>.
            </p>
          </Details>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ActivityLog activities={(actsRes.data ?? []) as Activity[]} links={{ job_id: id }} />
        <Card>
          <CardTitle>Follow-ups</CardTitle>
          <TaskList tasks={(tasksRes.data ?? []) as Task[]} now={new Date()} />
          <div className="mt-4 border-t border-slate-100 pt-4">
            <TaskForm links={{ job_id: id }} compact />
          </div>
        </Card>
      </div>

      {job.description ? (
        <Card>
          <CardTitle>Description</CardTitle>
          <p className="text-sm whitespace-pre-wrap text-slate-700">{job.description}</p>
        </Card>
      ) : null}

      <Details summary="Edit job details">
        <ActionForm requireChanges action={updateJob} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <JobFields value={job} companies={companies} search={search !== null} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
      </Details>
    </div>
  );
}

async function loadSearchSide(supabase: SupabaseClient, job: JobRow) {
  const [me, saved, similar] = await Promise.all([
    loadMe(supabase),
    supabase.from("job_scores").select("score, reasons, created_at").eq("job_id", job.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.rpc("similar_jobs", { p_link: job.source_url, p_title: job.title, p_company: job.end_client?.name ?? null, p_except: job.id }),
  ]);
  return { match: scoreJob(job, me), saved: must<SavedScore | null>(saved), similar: must<{ id: string; title: string; reason: string }[]>(similar) };
}

function SearchFacts({ job }: { job: Job }) {
  const range = [...new Set([job.salary_min, job.salary_max].filter((v) => v !== null))].map((v) => formatRate(v, job.salary_unit)).join(" to ");
  return (
    <>
      {range || job.pay_note ? <span className="wrap-anywhere">· {range || job.pay_note}</span> : null}
      {job.posted_on ? <span>· Posted {formatDate(job.posted_on, false, "UTC")}</span> : null}
      {job.source ? <span>· {job.source}</span> : null}
    </>
  );
}
