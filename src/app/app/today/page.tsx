import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { MINUTES, doneToday, planDay, type WorkItem, type WorkKind } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { setJobStage } from "../job-actions";
import { followedUp } from "../submission-actions";
import { finishTask } from "../task-actions";
import { loadDone, loadSearch, loadWork } from "../_components/search-data";

export const metadata: Metadata = { title: "Today" };

const GROUPS: { title: string; kinds: WorkKind[] }[] = [
  { title: "Replies and interviews", kinds: ["reply", "interview"] },
  { title: "Follow-ups due", kinds: ["follow_up"] },
  { title: "Jobs to approve", kinds: ["approve"] },
  { title: "Applications to send", kinds: ["apply"] },
  { title: "New jobs to review", kinds: ["review"] },
];

export default async function TodayPage() {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const now = new Date();
  const timeZone = await getTimeZone();
  const search = await loadSearch(supabase);
  const [items, recorded] = await Promise.all([loadWork(supabase, search, now, timeZone), loadDone(supabase, now, timeZone)]);
  const budget = search.prefs.minutes_per_day;
  const day = planDay(items, budget);
  const done = doneToday(recorded.events, recorded.tasks, recorded.logged);
  const doneLines = [
    [done.sent, "application sent", "applications sent"],
    [done.added, "job added", "jobs added"],
    [done.moved, "stage changed", "stages changed"],
    [done.tasksDone, "task completed", "tasks completed"],
    [done.logged, "call, email or meeting logged", "calls, emails and meetings logged"],
  ].filter(([n]) => n) as [number, string, string][];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Today"
        description={
          <>
            {day.now.length === 0
              ? "Nothing needs you right now."
              : `${day.now.length} ${day.now.length === 1 ? "thing" : "things"} to do, about ${day.minutes} minutes`}
            {day.now.length > 0 && budget !== null ? ` of your ${budget}` : ""}
            {day.now.length > 0 ? ". " : " "}
            <Link href="/app/settings#your-day" className="text-indigo-600 hover:underline">
              {budget === null ? "Set your time per day" : "Change your time"}
            </Link>
          </>
        }
        action={<Link href="/app/jobs/new" className={buttonClass.primary}>Add a job</Link>}
      />
      {day.now.length === 0 && day.later.length === 0 ? (
        <EmptyState title="You are up to date">Add a job, or check back when a follow-up is due.</EmptyState>
      ) : null}
      <Groups items={day.now} followUpDays={search.prefs.follow_up_days} />
      {day.later.length > 0 ? (
        <details className="rounded-lg bg-slate-100 p-4">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">If you have more time ({day.later.length})</summary>
          <div className="mt-4 space-y-4">
            <Groups items={day.later} followUpDays={search.prefs.follow_up_days} />
          </div>
        </details>
      ) : null}
      <Card>
        <CardTitle>Done today</CardTitle>
        {doneLines.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing recorded yet.</p>
        ) : (
          <ul className="space-y-1 text-sm text-slate-700">
            {doneLines.map(([n, one, many]) => (
              <li key={one}>{n} {n === 1 ? one : many}</li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs text-slate-500">
        This list is worked out when you open the page. Times are rough guesses. COSIT does not send reminders, messages or applications for you.
      </p>
    </div>
  );
}

function Groups({ items, followUpDays }: { items: WorkItem[]; followUpDays: number }) {
  return GROUPS.map(({ title, kinds }) => {
    const mine = items.filter((i) => kinds.includes(i.kind));
    if (mine.length === 0) return null;
    return (
      <Card key={title}>
        <CardTitle>{title}</CardTitle>
        <ul className="divide-y divide-slate-100">
          {mine.map((item) => (
            <li key={item.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={item.href} className="text-sm font-medium wrap-anywhere hover:text-indigo-700">{item.title}</Link>
                {item.detail ? <p className="text-xs wrap-anywhere text-slate-500">{item.detail}</p> : null}
              </div>
              <div className="flex items-center gap-3">
                {item.overdue ? <Badge tone="red">Overdue</Badge> : null}
                <span className="text-xs whitespace-nowrap text-slate-500">about {MINUTES[item.kind]} min</span>
                <Actions item={item} followUpDays={followUpDays} />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    );
  });
}

function Actions({ item, followUpDays }: { item: WorkItem; followUpDays: number }) {
  const id = <input type="hidden" name="id" value={item.recordId} />;
  if (item.source === "task")
    return (
      <ActionForm action={finishTask} resetOnSuccess={false}>
        {id}
        <SubmitButton variant="secondary"><span className="sr-only">{item.title}: </span>Done</SubmitButton>
      </ActionForm>
    );
  if (item.source === "application" && item.kind === "follow_up")
    return (
      <ActionForm action={followedUp} resetOnSuccess={false}>
        {id}
        <SubmitButton variant="secondary"><span className="sr-only">{item.title}: </span>Done, again in {followUpDays} days</SubmitButton>
      </ActionForm>
    );
  if (item.kind === "approve" || item.kind === "review")
    return (
      <ActionForm action={setJobStage} resetOnSuccess={false} className="flex flex-wrap gap-2">
        {id}
        {(item.kind === "approve" ? (["approved", "skipped"] as const) : (["qualified", "skipped"] as const)).map((stage) => (
          <button key={stage} type="submit" name="stage" value={stage} aria-label={`${item.title}: ${stage}`} className={buttonClass[stage === "skipped" ? "ghost" : "secondary"]}>
            {{ approved: "Approve", qualified: "Qualify", skipped: "Skip" }[stage]}
          </button>
        ))}
      </ActionForm>
    );
  return null;
}
