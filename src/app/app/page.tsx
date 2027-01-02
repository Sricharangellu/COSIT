import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { Card, CardTitle, EmptyState, buttonClass, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { findDuplicateSubmissions, needsFollowUp } from "@/lib/domain";
import { showInterviewTime } from "@/lib/interviews";
import { INTERVIEW_KIND_LABEL } from "@/lib/recruiting";
import { STAGE_LABEL } from "@/lib/stages";
import { routeNames, submissionHref } from "@/lib/submission-rules";
import type { Contact, Job, Submission } from "@/lib/types";
import { TASK_ROW, TaskForm, TaskList, type TaskRow } from "./_components/task-list";
import { all, loadSearch } from "./_components/search-data";
import { SearchOverview } from "./_components/search-overview";
import { ExceptionBadge, PipelineBadge } from "./_components/status";
import { byStage, loadFigures, loadInterviews, stageHref, type Figure } from "./_components/dashboard-data";

export const metadata: Metadata = { title: "Dashboard" };

type Light = Pick<Submission, "id" | "job_id" | "vendor_id" | "status" | "pipeline_stage">;
type Named = Light & Pick<Submission, "next_step" | "duplicate_reason"> & {
  job: { title: string; end_client: { name: string } | null } | null;
  vendor: { name: string } | null;
};
const number = (n: number) => n.toLocaleString("en-US");
const NAMED_DUPLICATES = 20;
const NAMED = "id, job_id, vendor_id, status, pipeline_stage, next_step, duplicate_reason, job:jobs(title, end_client:companies(name)), vendor:companies(name)";

export default async function Dashboard() {
  const { supabase } = await requireUser();
  const now = new Date();
  const endOfWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const timeZone = await getTimeZone();
  const [submissions, recentRes, tasksRes, contactsRes, profileRes, interviews] = await Promise.all([
    // Every submission for the counts, and names only for the few that are shown.
    all<Light>((from, to) => supabase.from("submissions").select("id, job_id, vendor_id, status, pipeline_stage").order("created_at", { ascending: false }).order("id").range(from, to)),
    supabase.from("submissions").select(NAMED).order("updated_at", { ascending: false }).limit(6),
    supabase
      .from("tasks")
      .select(TASK_ROW)
      .is("completed_at", null)
      .or(`due_at.lte.${endOfWeek},due_at.is.null`)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(10),
    supabase.from("contacts").select("id, full_name, title, last_contacted_at, archived_at").order("archived_at", { ascending: false, nullsFirst: true }).order("last_contacted_at", { ascending: true, nullsFirst: true }).limit(50),
    supabase.from("profiles").select("full_name").maybeSingle(),
    loadInterviews(supabase, now),
  ]);

  const recent = must<Named[]>(recentRes);
  const tasks = must<TaskRow[]>(tasksRes);
  const contacts = must(contactsRes) as Pick<Contact, "id" | "full_name" | "title" | "last_contacted_at" | "archived_at">[];
  const stale = contacts.filter((c) => !c.archived_at && needsFollowUp(c.last_contacted_at, now)).slice(0, 6);
  const stages = submissions.map((s) => s.pipeline_stage);
  const figures = await loadFigures(supabase, stages, now, timeZone);

  const twiceSent = sentTwice(submissions).map((subs) => subs[0].job_id);
  const duplicates = twiceSent.length
    ? sentTwice(must<Named[]>(await supabase.from("submissions").select(NAMED).in("job_id", twiceSent.slice(0, NAMED_DUPLICATES)).order("updated_at", { ascending: false })))
    : [];

  const firstName = maybe(profileRes)?.full_name?.split(" ")[0];

  const search = jobSearchEnabled() ? await loadSearch(supabase) : null;

  // Only for someone without a submission: nobody else waits for it.
  const firstJob = submissions.length === 0 ? maybe(await supabase.from("jobs").select("id, title").eq("status", "open").order("created_at", { ascending: false }).limit(1).maybeSingle<Pick<Job, "id" | "title">>()) : null;

  if (submissions.length === 0 && contacts.length === 0 && !search?.jobs.length && !firstJob) {
    return <Onboarding name={firstName} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{firstName ? `Hi ${firstName}` : "Dashboard"}</h1>
          <p className="text-sm text-slate-600">Here&apos;s where your search stands.</p>
        </div>
        <Link href="/app/jobs/new" className={submissions.length ? buttonClass.primary : buttonClass.secondary}>
          Add a job
        </Link>
      </div>

      {submissions.length === 0 ? (
        <Card>
          <CardTitle>Get started</CardTitle>
          <FirstSteps job={firstJob} card />
        </Card>
      ) : null}

      {duplicates.length > 0 ? (
        <div role="alert" className="rounded-lg bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="text-sm font-semibold text-amber-900">Possible duplicate submissions</p>
          <ul className="mt-1 space-y-1 text-sm text-amber-900">
            {duplicates.map((subs) => (
              <li key={subs[0].job_id}>
                <Link className="underline" href={`/app/jobs/${subs[0].job_id}`}>
                  {subs[0].job?.title}
                  {subs[0].job?.end_client ? ` at ${subs[0].job.end_client.name}` : ""}
                </Link>{" "}
                was sent by {routeNames(findDuplicateSubmissions(subs), "you directly").join(" and ")}.
              </li>
            ))}
            {twiceSent.length > NAMED_DUPLICATES ? (
              <li>
                And {twiceSent.length - NAMED_DUPLICATES} more {twiceSent.length === NAMED_DUPLICATES + 1 ? "job" : "jobs"}. <Link className="underline" href="/app/jobs?status=all">The job list</Link> marks them all.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {search ? <SearchOverview supabase={supabase} search={search} now={now} timeZone={timeZone} /> : null}
      {/* "Jobs discovered" above is the same number. */}
      <ul aria-label="Your numbers" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {[...(search ? [] : [figures.jobs]), figures.active, figures.pending, figures.expiring, figures.overdue, figures.tasks].map((f) => <Stat key={f.label} figure={f} />)}
      </ul>

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/app/pipeline" className="text-sm text-indigo-600">Open pipeline</Link>}>
            Pipeline
          </CardTitle>
          <ul aria-label="Submissions by status" className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {byStage(stages).map(({ stage, value }) => (
              <li key={stage}>
                <Link href={stageHref(stage)} prefetch={false} className="flex h-full flex-col-reverse justify-end rounded-md bg-slate-50 p-2 text-center hover:bg-indigo-50">
                  <span className="text-xs text-slate-600">{STAGE_LABEL[stage]}</span>
                  <span className="text-lg font-semibold">{number(value)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="mb-2 text-sm font-medium text-slate-700">Recently updated</h3>
          {submissions.length === 0 ? (
            <p className="text-sm text-slate-500">No submissions yet. Add a job, then add the vendors that sent you.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={submissionHref(s, "/app")} prefetch={false} className="block truncate text-sm font-medium hover:text-indigo-700">
                      {s.job?.title}
                      {s.job?.end_client ? <span className="font-normal text-slate-500"> · {s.job.end_client.name}</span> : null}
                    </Link>
                    <p className="truncate text-xs text-slate-500">
                      via {s.vendor?.name ?? "direct"}
                      {s.next_step ? ` · Next: ${s.next_step}` : ""}
                    </p>
                  </div>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1"><ExceptionBadge of={s} /><PipelineBadge of={s} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardTitle>Upcoming interviews{interviews.total ? ` (${number(interviews.total)})` : ""}</CardTitle>
            {interviews.next.length ? (
              <ul className="space-y-3">
                {interviews.next.map((i) => (
                  <li key={i.id} className="text-sm">
                    <Link href={submissionHref(i.submission, "/app")} prefetch={false} className="font-medium wrap-anywhere hover:text-indigo-700">
                      {i.submission.job?.title}
                    </Link>
                    <p className="text-xs wrap-anywhere text-slate-600">
                      {showInterviewTime(i.starts_at, timeZone)} · {INTERVIEW_KIND_LABEL[i.kind]} · via {i.submission.vendor?.name ?? "direct"}
                    </p>
                  </li>
                ))}
                {interviews.total > interviews.next.length ? <li className="text-xs text-slate-600">And {number(interviews.total - interviews.next.length)} later.</li> : null}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">None scheduled. Add the time of an interview on the page of its submission.</p>
            )}
          </Card>
          <Card>
            <CardTitle action={<Link href="/app/tasks" className="text-sm text-indigo-600">All tasks</Link>}>
              Due this week
            </CardTitle>
            <TaskList tasks={tasks} now={now} from="/app" empty="Nothing due. Nice." />
            <div className="mt-4 border-t border-slate-100 pt-4">
              <TaskForm compact />
            </div>
          </Card>
          <Card>
            <CardTitle>Time to check in</CardTitle>
            {contacts.length === 0 ? (
              <p className="text-sm text-slate-500">
                No contacts yet. <Link href="/app/contacts" className="text-indigo-600 hover:underline">Add the recruiters you talk to</Link>.
              </p>
            ) : stale.length === 0 ? (
              <p className="text-sm text-slate-500">You&apos;ve spoken to every recruiter in the last two weeks.</p>
            ) : (
              <ul className="space-y-2">
                {stale.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                    <Link href={`/app/contacts/${c.id}`} className="truncate font-medium hover:text-indigo-700">
                      {c.full_name}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">
                      {c.last_contacted_at ? `Last ${formatDate(c.last_contacted_at, false, timeZone)}` : "Never logged"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The submissions of each job that was sent by more than one route. */
function sentTwice<T extends Light>(submissions: T[]): T[][] {
  const byJob = new Map<string, T[]>();
  for (const s of submissions) byJob.set(s.job_id, [...(byJob.get(s.job_id) ?? []), s]);
  return [...byJob.values()].filter((subs) => findDuplicateSubmissions(subs).length > 0);
}

function Stat({ figure: { label, value, href } }: { figure: Figure }) {
  return (
    <li>
      <Link href={href} prefetch={false} className="flex h-full flex-col rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        <span className="mt-1 text-2xl font-semibold">{number(value)}</span>
      </Link>
    </li>
  );
}

/**
 * The way to the first submission. It goes away with that one. `job`: the newest open job, which then is the first step. `card`: above the
 * dashboard of someone who has other records already.
 */
function FirstSteps({ job, card = false }: { job: Pick<Job, "id" | "title"> | null; card?: boolean }) {
  const Title = card ? "h3" : "h2";
  const box = card ? "rounded-md bg-slate-50 p-4" : "rounded-lg bg-white p-5 shadow-sm ring-1 ring-slate-200";
  return (
    <ol className={`grid gap-4 md:grid-cols-2 ${card ? "" : "mt-6"}`}>
      <li className={box}>
        <span className="text-sm font-semibold text-indigo-600">Step 1{job ? ": done" : ""}</span>
        <Title className="mt-1 font-semibold">Add a job</Title>
        {job ? (
          <p className="mt-1 text-sm wrap-anywhere text-slate-600">
            {job.title}. <Link href="/app/jobs/new" className="text-indigo-600 hover:underline">Add another job</Link>
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-600">Paste the link or the text of the posting, or fill in the form.</p>
            <Link href="/app/jobs/new" className={`mt-4 inline-block ${buttonClass.primary}`}>Add a job</Link>
          </>
        )}
      </li>
      <li className={box}>
        <span className="text-sm font-semibold text-indigo-600">Step 2</span>
        <Title className="mt-1 font-semibold">Add who submitted you</Title>
        <p className="mt-1 text-sm text-slate-600">
          Choose the vendor or type a new one. You applied yourself? Choose Direct application.{job ? "" : " You do this on the page of the job."}
        </p>
        {job ? <Link href={`/app/jobs/${job.id}#add-submission`} className={`mt-4 inline-block ${buttonClass.primary}`}>Add who submitted you</Link> : null}
      </li>
    </ol>
  );
}

function Onboarding({ name }: { name?: string }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome{name ? `, ${name}` : ""}</h1>
      <p className="mt-1 text-sm text-slate-600">Two steps to your first submission.</p>
      <FirstSteps job={null} />
      <div className="mt-8">
        <EmptyState title="Your dashboard fills in as you go">
          Pipeline stats, duplicate-submission warnings and follow-ups appear here.
        </EmptyState>
      </div>
    </div>
  );
}
