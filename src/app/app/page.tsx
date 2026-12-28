import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { Card, CardTitle, EmptyState, buttonClass, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { findDuplicateSubmissions, formatPercent, needsFollowUp, pipelineStats, PIPELINE_COLUMNS, SUBMISSION_STATUS_LABEL } from "@/lib/domain";
import type { Contact, SubmissionWithRefs, Task } from "@/lib/types";
import { TaskForm, TaskList } from "./_components/task-list";
import { loadSearch } from "./_components/search-data";
import { SearchOverview } from "./_components/search-overview";
import { StatusBadge } from "./_components/status";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const { supabase } = await requireUser();
  const now = new Date();
  const endOfWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const timeZone = await getTimeZone();
  const [subsRes, tasksRes, contactsRes, profileRes] = await Promise.all([
    supabase
      .from("submissions")
      .select("*, job:jobs(id, title, location, employment_type, end_client:companies(id, name)), vendor:companies(id, name), recruiter:contacts(id, full_name)")
      .order("updated_at", { ascending: false }),
    supabase
      .from("tasks")
      .select("*")
      .is("completed_at", null)
      .or(`due_at.lte.${endOfWeek},due_at.is.null`)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(10),
    supabase.from("contacts").select("id, full_name, title, last_contacted_at").order("last_contacted_at", { ascending: true, nullsFirst: true }).limit(50),
    supabase.from("profiles").select("full_name").maybeSingle(),
  ]);

  const submissions = must(subsRes) as SubmissionWithRefs[];
  const tasks = must(tasksRes) as Task[];
  const contacts = must(contactsRes) as Pick<Contact, "id" | "full_name" | "title" | "last_contacted_at">[];
  const stale = contacts.filter((c) => needsFollowUp(c.last_contacted_at, now)).slice(0, 6);
  const stats = pipelineStats(submissions);

  const byJob = new Map<string, SubmissionWithRefs[]>();
  for (const s of submissions) byJob.set(s.job_id, [...(byJob.get(s.job_id) ?? []), s]);
  const duplicates = [...byJob.values()].filter((subs) => findDuplicateSubmissions(subs).length > 0);

  const firstName = maybe(profileRes)?.full_name?.split(" ")[0];

  const search = jobSearchEnabled() ? await loadSearch(supabase) : null;

  if (submissions.length === 0 && contacts.length === 0 && !search?.jobs.length) {
    return <Onboarding name={firstName} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{firstName ? `Hi ${firstName}` : "Dashboard"}</h1>
          <p className="text-sm text-slate-600">Here&apos;s where your search stands.</p>
        </div>
        <Link href="/app/jobs/new" className={buttonClass.primary}>
          Add a job
        </Link>
      </div>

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
                was sent by {findDuplicateSubmissions(subs).map((s) => s.vendor?.name ?? "you directly").join(" and ")}.
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {search ? (
        <SearchOverview supabase={supabase} search={search} now={now} timeZone={timeZone} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Active submissions" value={String(stats.active)} />
          <Stat label="Interviewing" value={String(stats.byStatus.interviewing)} />
          <Stat label="Submission → interview" value={formatPercent(stats.interviewRate)} />
          <Stat label="Interview → offer" value={formatPercent(stats.offerRate)} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/app/pipeline" className="text-sm text-indigo-600">Open pipeline</Link>}>
            Pipeline
          </CardTitle>
          <div className="mb-5 grid grid-cols-3 gap-2 xl:grid-cols-6">
            {PIPELINE_COLUMNS.map((s) => (
              <div key={s} className="rounded-md bg-slate-50 p-2 text-center">
                <p className="text-lg font-semibold">{stats.byStatus[s]}</p>
                <p className="text-xs text-slate-500">{SUBMISSION_STATUS_LABEL[s]}</p>
              </div>
            ))}
          </div>
          <h3 className="mb-2 text-sm font-medium text-slate-700">Recently updated</h3>
          {submissions.length === 0 ? (
            <p className="text-sm text-slate-500">No submissions yet. Add a job, then add the vendors that sent you.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {submissions.slice(0, 6).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/app/jobs/${s.job_id}`} className="block truncate text-sm font-medium hover:text-indigo-700">
                      {s.job?.title}
                      {s.job?.end_client ? <span className="font-normal text-slate-500"> · {s.job.end_client.name}</span> : null}
                    </Link>
                    <p className="truncate text-xs text-slate-500">
                      via {s.vendor?.name ?? "direct"}
                      {s.next_step ? ` · Next: ${s.next_step}` : ""}
                    </p>
                  </div>
                  <StatusBadge status={s.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardTitle action={<Link href="/app/tasks" className="text-sm text-indigo-600">All tasks</Link>}>
              Due this week
            </CardTitle>
            <TaskList tasks={tasks} now={now} empty="Nothing due. Nice." />
            <div className="mt-4 border-t border-slate-100 pt-4">
              <TaskForm compact />
            </div>
          </Card>
          <Card>
            <CardTitle>Time to check in</CardTitle>
            {stale.length === 0 ? (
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function Onboarding({ name }: { name?: string }) {
  const steps = [
    { href: "/app/companies", title: "Add your staffing vendors", body: "The agencies you work with, plus end clients you know about." },
    { href: "/app/contacts", title: "Add the recruiters", body: "Who you talk to at each vendor, with phone and email." },
    { href: "/app/jobs/new", title: "Add a job and its submissions", body: "One job, every vendor that submitted you, with rate and RTR." },
  ];
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome{name ? `, ${name}` : ""}</h1>
      <p className="mt-1 text-sm text-slate-600">Three steps to get your search organized.</p>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.href}>
            <Link href={s.href} className="block h-full rounded-lg bg-white p-5 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300">
              <span className="text-sm font-semibold text-indigo-600">Step {i + 1}</span>
              <p className="mt-1 font-semibold">{s.title}</p>
              <p className="mt-1 text-sm text-slate-600">{s.body}</p>
            </Link>
          </li>
        ))}
      </ol>
      <div className="mt-8">
        <EmptyState title="Your dashboard fills in as you go">
          Pipeline stats, duplicate-submission warnings and follow-ups appear here.
        </EmptyState>
      </div>
    </div>
  );
}
