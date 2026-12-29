import Link from "next/link";
import type { Metadata } from "next";
import { Card, CardTitle, PageHeader, cn } from "@/components/ui";
import { dueState, type CrmTask } from "@/lib/crm";
import { crmPage, must } from "../_crm/context";
import { TASK_COLUMNS, TaskForm, TaskList } from "../_crm/parts";

export const metadata: Metadata = { title: "Tasks" };

const LIMIT = 300;

export default async function TasksPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const { supabase, ctx } = await crmPage((await params).id);
  const shared = ctx.team.length > 1;
  const mine = shared && (await searchParams).show !== "all";
  const tasks = () => {
    const q = supabase.from("tasks").select(TASK_COLUMNS).eq("workspace_id", ctx.ws);
    // Mine includes tasks for anyone, so that nobody misses them.
    return mine ? q.or(`assignee_id.eq.${ctx.userId},assignee_id.is.null`) : q;
  };
  const [openRes, doneRes] = await Promise.all([
    tasks().is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }).limit(LIMIT).returns<CrmTask[]>(),
    tasks().not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(20).returns<CrmTask[]>(),
  ]);
  const open = must(openRes);
  const now = new Date();
  const group = (state: string) => open.filter((t) => dueState(t, now, ctx.timeZone) === state);
  const overdue = group("overdue");

  return (
    <div className="space-y-6">
      <PageHeader title="Tasks" description="Follow-ups and reminders." />
      {shared ? (
        <nav aria-label="Whose tasks" className="flex gap-1 text-sm">
          {[
            { label: "Mine", href: `/w/${ctx.ws}/tasks`, active: mine },
            { label: "Everyone's", href: `/w/${ctx.ws}/tasks?show=all`, active: !mine },
          ].map((l) => (
            <Link key={l.label} href={l.href} aria-current={l.active ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 font-medium", l.active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100")}>
              {l.label}
            </Link>
          ))}
        </nav>
      ) : null}
      {ctx.write ? (
        <Card>
          <TaskForm ctx={ctx} />
        </Card>
      ) : null}
      {open.length === LIMIT ? <p className="text-sm text-slate-600">Showing the {LIMIT} open tasks that are due first.</p> : null}
      {overdue.length ? (
        <Card>
          <CardTitle>Overdue</CardTitle>
          <TaskList ctx={ctx} tasks={overdue} now={now} empty="" />
        </Card>
      ) : null}
      <Card>
        <CardTitle>Today</CardTitle>
        <TaskList ctx={ctx} tasks={group("today")} now={now} empty="Nothing due today." />
      </Card>
      <Card>
        <CardTitle>Later</CardTitle>
        <TaskList ctx={ctx} tasks={group("later")} now={now} empty="Nothing planned." />
      </Card>
      <Card>
        <CardTitle>Recently finished</CardTitle>
        <TaskList ctx={ctx} tasks={must(doneRes)} now={now} empty="Nothing finished yet." />
      </Card>
    </div>
  );
}
