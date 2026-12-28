import { must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import type { Metadata } from "next";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { taskState } from "@/lib/domain";
import type { Company, Task } from "@/lib/types";
import { TaskForm, TaskList } from "../_components/task-list";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage() {
  const { supabase } = await requireUser();
  const timeZone = await getTimeZone();
  const [openRes, doneRes, jobsRes, contactsRes, companiesRes] = await Promise.all([
    supabase.from("tasks").select("*").is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }),
    supabase.from("tasks").select("*").not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(20),
    supabase.from("jobs").select("id, title").order("title"),
    supabase.from("contacts").select("id, full_name").order("full_name"),
    supabase.from("companies").select("id, name, kind").order("name"),
  ]);
  const open = must(openRes) as Task[];
  const now = new Date();
  const overdue = open.filter((t) => taskState(t, now, timeZone) === "overdue");
  const today = open.filter((t) => taskState(t, now, timeZone) === "today");
  const later = open.filter((t) => ["upcoming", "someday"].includes(taskState(t, now, timeZone)));

  return (
    <div className="space-y-6">
      <PageHeader title="Tasks" description="Follow-ups and reminders across your search." />
      <Card>
        <TaskForm
          choices={{ jobs: must(jobsRes), contacts: must(contactsRes), companies: must(companiesRes) as Company[] }}
        />
      </Card>
      {overdue.length > 0 ? (
        <Card>
          <CardTitle>Overdue</CardTitle>
          <TaskList tasks={overdue} now={now} />
        </Card>
      ) : null}
      <Card>
        <CardTitle>Today</CardTitle>
        <TaskList tasks={today} now={now} empty="Nothing due today." />
      </Card>
      <Card>
        <CardTitle>Upcoming</CardTitle>
        <TaskList tasks={later} now={now} empty="Nothing scheduled." />
      </Card>
      <Card>
        <CardTitle>Recently completed</CardTitle>
        <TaskList tasks={must(doneRes) as Task[]} now={now} empty="Nothing completed yet." />
      </Card>
    </div>
  );
}
