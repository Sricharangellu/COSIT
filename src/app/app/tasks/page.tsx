import { getTimeZone } from "@/lib/request-timezone";
import type { Metadata } from "next";
import { BulkBar } from "@/components/bulk-bar";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { taskState } from "@/lib/domain";
import type { Task } from "@/lib/types";
import { bulkTasks } from "../actions";
import { TaskForm, TaskList } from "../_components/task-list";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage() {
  const { supabase } = await requireUser();
  const timeZone = await getTimeZone();
  const [openRes, doneRes, contactsRes, jobsRes] = await Promise.all([
    supabase.from("tasks").select("*").is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }),
    supabase.from("tasks").select("*").not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(20),
    supabase.from("contacts").select("id, full_name").order("full_name"),
    supabase.from("jobs").select("id, title").order("created_at", { ascending: false }),
  ]);
  const open = (openRes.data ?? []) as Task[];
  const now = new Date();
  const overdue = open.filter((t) => taskState(t, now, timeZone) === "overdue");
  const today = open.filter((t) => taskState(t, now, timeZone) === "today");
  const later = open.filter((t) => ["upcoming", "someday"].includes(taskState(t, now, timeZone)));

  return (
    <div className="space-y-6">
      <PageHeader title="Tasks" description="Follow-ups and reminders across your search." />
      <Card>
        <TaskForm choices={{ contacts: contactsRes.data ?? [], jobs: jobsRes.data ?? [] }} />
      </Card>
      {open.length > 0 ? <BulkBar id="bulk-tasks" action={bulkTasks} canComplete /> : null}
      {overdue.length > 0 ? (
        <Card>
          <CardTitle>Overdue</CardTitle>
          <TaskList bulkForm="bulk-tasks" tasks={overdue} now={now} />
        </Card>
      ) : null}
      <Card>
        <CardTitle>Today</CardTitle>
        <TaskList bulkForm="bulk-tasks" tasks={today} now={now} empty="Nothing due today." />
      </Card>
      <Card>
        <CardTitle>Upcoming</CardTitle>
        <TaskList bulkForm="bulk-tasks" tasks={later} now={now} empty="Nothing scheduled." />
      </Card>
      <Card>
        <CardTitle>Recently completed</CardTitle>
        <TaskList tasks={(doneRes.data ?? []) as Task[]} now={now} empty="Nothing completed yet." />
      </Card>
    </div>
  );
}
