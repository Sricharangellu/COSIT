import Link from "next/link";
import { getTimeZone } from "@/lib/request-timezone";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Field, Input, Select, cn, formatDate } from "@/components/ui";
import { taskState } from "@/lib/domain";
import { submissionHref } from "@/lib/submission-rules";
import type { Company, Task } from "@/lib/types";
import { CompanyOptions, ContactOptions, JobOptions } from "./options";
import { createTask, deleteTask, toggleTask } from "../task-actions";

type Links = { company_id?: string; contact_id?: string; job_id?: string; submission_id?: string };

export function TaskForm({ links = {},
  compact = false,
  choices,
}: {
  links?: Links;
  compact?: boolean;
  choices?: { jobs: { id: string; title: string }[]; contacts: { id: string; full_name: string; archived_at?: string | null }[]; companies: (Pick<Company, "id" | "name" | "kind"> & { archived_at?: string | null })[] };
}) {
  const p = Object.values(links)[0] ?? "global";
  return (
    <ActionForm successMessage="Task added." action={createTask} className={cn("grid gap-3", compact ? "grid-cols-1" : "sm:grid-cols-[1fr_14rem_auto] sm:items-end")}>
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
        <div className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
          <Field label="Job (optional)" htmlFor={`${p}-task-job`}>
            <Select id={`${p}-task-job`} name="job_id" defaultValue="">
              <option value="">None</option>
              <JobOptions jobs={choices.jobs} />
            </Select>
          </Field>
          <Field label="Contact (optional)" htmlFor={`${p}-task-contact`}>
            <Select id={`${p}-task-contact`} name="contact_id" defaultValue="">
              <option value="">None</option>
              <ContactOptions contacts={choices.contacts} current={null} />
            </Select>
          </Field>
          <Field label="Company (optional)" htmlFor={`${p}-task-company`}>
            <Select id={`${p}-task-company`} name="company_id" defaultValue="">
              <option value="">None</option>
              <CompanyOptions companies={choices.companies} />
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

/** For pages with tasks of many records. On the page of a record itself, `select("*")` is enough. */
export const TASK_ROW =
  "*, job:jobs(id, title), contact:contacts(id, full_name), company:companies(id, name), submission:submissions(id, job:jobs(title), vendor:companies(name))";
type Linked = {
  job: { id: string; title: string } | null;
  contact: { id: string; full_name: string } | null;
  company: { id: string; name: string } | null;
  submission: { id: string; job: { title: string } | null; vendor: { name: string } | null } | null;
};
export type TaskRow = Task & Linked;

/** What a task is about. A submission names its job and vendor, so those are not repeated. `from`: see submissionHref(). */
function about(t: Task & Partial<Linked>, from?: string): { href: string; text: string }[] {
  const s = t.submission;
  return [
    ...(s ? [{ href: submissionHref(s, from), text: `${s.job?.title ?? "Submission"} ${s.vendor ? `via ${s.vendor.name}` : "without a vendor"}` }] : []),
    ...(t.job && !s ? [{ href: `/app/jobs/${t.job.id}`, text: t.job.title }] : []),
    ...(t.contact ? [{ href: `/app/contacts/${t.contact.id}`, text: t.contact.full_name }] : []),
    ...(t.company && t.company.name !== s?.vendor?.name ? [{ href: `/app/companies/${t.company.id}`, text: t.company.name }] : []),
  ];
}

export async function TaskList({ tasks, now, from, empty = "No tasks." }: { tasks: (Task & Partial<Linked>)[]; now: Date; from?: string; empty?: string }) {
  const timeZone = await getTimeZone();
  if (tasks.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const state = taskState(t, now, timeZone);
        const links = about(t, from);
        return (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 py-2.5">
            {/* A message goes on its own line below the task. */}
            <ActionForm action={toggleTask} className="contents *:[[role=alert]]:order-last *:[[role=alert]]:w-full">
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="done" value={t.completed_at ? "false" : "true"} />
              <button
                type="submit"
                aria-label={t.completed_at ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                // 44 px to tap. The negative margin keeps the space of the 20 px box.
                className="group -m-3 grid size-11 place-items-center"
              >
                <span
                  className={cn(
                    "grid h-5 w-5 place-items-center rounded border text-xs",
                    t.completed_at ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-500 group-hover:border-indigo-500",
                  )}
                >
                  {t.completed_at ? "✓" : ""}
                </span>
              </button>
            </ActionForm>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm", t.completed_at ? "text-slate-500 line-through" : "text-slate-800")}>{t.title}</p>
              {t.due_at ? <p className="text-xs text-slate-500">Due {formatDate(t.due_at, true, timeZone)}</p> : null}
              {links.length ? (
                <p className="flex flex-wrap gap-x-3 text-xs">
                  {links.map((l) => (
                    <Link key={l.href} href={l.href} prefetch={false} className="py-0.5 wrap-anywhere text-indigo-600 hover:underline">{l.text}</Link>
                  ))}
                </p>
              ) : null}
            </div>
            {stateBadge[state]}
            <ConfirmButton
              action={deleteTask}
              fields={{ id: t.id }}
              label="Delete"
              ariaLabel={`Delete "${t.title}"`}
              confirmText="Delete this task?"
            />
          </li>
        );
      })}
    </ul>
  );
}
