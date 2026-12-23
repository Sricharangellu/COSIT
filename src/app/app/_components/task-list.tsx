import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Field, Input, Select, cn, formatDate } from "@/components/ui";
import { taskState } from "@/lib/domain";
import type { Task } from "@/lib/types";
import { ContactOptions, JobOptions } from "./options";
import { createTask, deleteTask, toggleTask } from "../actions";

type Links = { company_id?: string; contact_id?: string; job_id?: string; submission_id?: string };

type Choices = { contacts: { id: string; full_name: string }[]; jobs: { id: string; title: string }[] };

export function TaskForm({ links = {}, compact = false, choices }: { links?: Links; compact?: boolean; choices?: Choices }) {
  const p = Object.values(links)[0] ?? "global";
  return (
    <ActionForm action={createTask} className={cn("grid gap-3", compact ? "" : "sm:grid-cols-[1fr_14rem_auto] sm:items-end")}>
      {Object.entries(links).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <Field label="New follow-up" htmlFor={`${p}-task-title`}>
        <Input id={`${p}-task-title`} name="title" placeholder="Follow up with David on ABC submission" required />
      </Field>
      <Field label="Due" htmlFor={`${p}-task-due`}>
        <Input id={`${p}-task-due`} name="due_at" type="datetime-local" />
      </Field>
      <div>
        <SubmitButton>Add</SubmitButton>
      </div>
      {choices ? (
        <div className="grid gap-3 sm:col-span-3 sm:grid-cols-2">
          <Field label="Contact (optional)" htmlFor={`${p}-task-contact`}>
            <Select id={`${p}-task-contact`} name="contact_id" defaultValue="">
              <option value="">None</option>
              <ContactOptions contacts={choices.contacts} />
            </Select>
          </Field>
          <Field label="Job (optional)" htmlFor={`${p}-task-job`}>
            <Select id={`${p}-task-job`} name="job_id" defaultValue="">
              <option value="">None</option>
              <JobOptions jobs={choices.jobs} />
            </Select>
          </Field>
        </div>
      ) : null}
    </ActionForm>
  );
}

const stateBadge = {
  overdue: <Badge tone="red">Overdue</Badge>,
  today: <Badge tone="amber">Today</Badge>,
  upcoming: null,
  someday: null,
  done: null,
};

export async function TaskList({ tasks, now, empty = "No tasks.", bulkForm }: { tasks: Task[]; now: Date; empty?: string; bulkForm?: string }) {
  const timeZone = await getTimeZone();
  if (tasks.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const state = taskState(t, now, timeZone);
        return (
          <li key={t.id} className="flex items-center gap-3 py-2.5">
            {bulkForm ? <input type="checkbox" name="ids" value={t.id} form={bulkForm} aria-label={`Select "${t.title}"`} /> : null}
            <form action={toggleTask}>
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="done" value={t.completed_at ? "false" : "true"} />
              <button
                type="submit"
                aria-label={t.completed_at ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                className={cn(
                  "grid h-5 w-5 place-items-center rounded border text-xs",
                  t.completed_at ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 hover:border-indigo-500",
                )}
              >
                {t.completed_at ? "✓" : ""}
              </button>
            </form>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm", t.completed_at ? "text-slate-400 line-through" : "text-slate-800")}>{t.title}</p>
              {t.due_at ? <p className="text-xs text-slate-500">Due {formatDate(t.due_at, true, timeZone)}</p> : null}
              {t.contact_id || t.job_id ? (
                <p className="flex gap-2 text-xs">
                  {t.contact_id ? <Link className="text-indigo-600 hover:underline" href={`/app/contacts/${t.contact_id}`}>Contact</Link> : null}
                  {t.job_id ? <Link className="text-indigo-600 hover:underline" href={`/app/jobs/${t.job_id}`}>Job</Link> : null}
                </p>
              ) : null}
            </div>
            {stateBadge[state]}
            <ConfirmButton action={deleteTask} fields={{ id: t.id }} label="Delete" confirmText="Delete task?" variant="ghost" />
          </li>
        );
      })}
    </ul>
  );
}
