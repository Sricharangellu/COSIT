import Link from "next/link";
import { Badge, Card, CardTitle, Field, Input, Select, Textarea, buttonClass, cn } from "@/components/ui";
import { CONTACT_TYPES, CONTACT_TYPE_LABEL, dueState, formatWhen, type CrmContact, type CrmTask, type Teammate } from "@/lib/crm";
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABEL, COMPANY_KINDS, COMPANY_KIND_LABEL } from "@/lib/domain";
import type { Activity, Company } from "@/lib/types";
import { createActivity, createTask, deleteRecord, toggleTask } from "./actions";
import { CrmForm } from "./form";

/** What every part needs to know about the page it is on. */
export type PageContext = { ws: string; write: boolean; team: Teammate[]; timeZone: string; userId: string };

export const TASK_COLUMNS = "id, title, due_at, completed_at, assignee_id, contact:contacts(id, full_name), company:companies(id, name)";

export const personName = (team: Teammate[], id: string | null) => {
  const m = team.find((t) => t.user_id === id);
  return m ? m.full_name || m.email : null;
};

export function TeamOptions({ team, none }: { team: Teammate[]; none: string }) {
  return (
    <>
      <option value="">{none}</option>
      {team.map((m) => (
        <option key={m.user_id} value={m.user_id}>
          {m.full_name || m.email}
        </option>
      ))}
    </>
  );
}

export function ContactFields({ value, companies, team, company }: { value?: CrmContact; companies: string[]; team: Teammate[]; company?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor="full_name">
        <Input id="full_name" name="full_name" defaultValue={value?.full_name} maxLength={120} required />
      </Field>
      <Field label="Company" htmlFor="company_name" hint="A name that is not in the list is added as a new company.">
        <Input id="company_name" name="company_name" list="companies" defaultValue={value?.company?.name ?? company} maxLength={160} autoComplete="off" />
        <datalist id="companies">
          {companies.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" defaultValue={value?.email ?? ""} />
      </Field>
      <Field label="Phone" htmlFor="phone">
        <Input id="phone" name="phone" type="tel" defaultValue={value?.phone ?? ""} />
      </Field>
      <Field label="Job title" htmlFor="title">
        <Input id="title" name="title" defaultValue={value?.title ?? ""} />
      </Field>
      <Field label="Type" htmlFor="contact_type">
        <Select id="contact_type" name="contact_type" defaultValue={value?.contact_type ?? ""}>
          <option value="">Not set</option>
          {CONTACT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONTACT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Next follow-up" htmlFor="next_follow_up" hint="Home shows a reminder from this day on.">
        <Input id="next_follow_up" name="next_follow_up" type="date" defaultValue={value?.next_follow_up ?? ""} />
      </Field>
      {team.length > 1 ? (
        <Field label="Looked after by" htmlFor="owner_id">
          <Select id="owner_id" name="owner_id" defaultValue={value?.owner_id ?? ""}>
            <TeamOptions team={team} none="Nobody" />
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="owner_id" value={value?.owner_id ?? ""} />
      )}
      <Field label="Tags" htmlFor="tags" hint="Separate tags with commas.">
        <Input id="tags" name="tags" defaultValue={value?.tags.join(", ")} placeholder="java, texas" />
      </Field>
      <Field label="Source" htmlFor="source">
        <Input id="source" name="source" defaultValue={value?.source ?? ""} placeholder="LinkedIn, referral" maxLength={120} />
      </Field>
      <Field label="LinkedIn" htmlFor="linkedin_url">
        <Input id="linkedin_url" name="linkedin_url" type="url" defaultValue={value?.linkedin_url ?? ""} placeholder="https://linkedin.com/in/" />
      </Field>
      <Field label="Notes" htmlFor="notes" className="sm:col-span-2">
        <Textarea id="notes" name="notes" defaultValue={value?.notes ?? ""} maxLength={5000} />
      </Field>
    </div>
  );
}

export function CompanyFields({ value }: { value?: Company }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" defaultValue={value?.name} maxLength={160} required />
      </Field>
      <Field label="Type" htmlFor="kind">
        <Select id="kind" name="kind" defaultValue={value?.kind ?? "vendor"}>
          {COMPANY_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPANY_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Website" htmlFor="website">
        <Input id="website" name="website" type="url" placeholder="https://" defaultValue={value?.website ?? ""} />
      </Field>
      <Field label="Location" htmlFor="location">
        <Input id="location" name="location" defaultValue={value?.location ?? ""} />
      </Field>
      <Field label="Notes" htmlFor="notes" className="sm:col-span-2">
        <Textarea id="notes" name="notes" defaultValue={value?.notes ?? ""} maxLength={5000} />
      </Field>
    </div>
  );
}

export function DeleteButton({ ctx, table, id, name, confirmText }: { ctx: PageContext; table: string; id: string; name: string; confirmText: string }) {
  const page = table === "contacts" || table === "companies";
  return (
    <CrmForm action={deleteRecord} workspace={ctx.ws} submit="Delete" variant={page ? "danger" : "plain"} pendingText="Deleting…" confirmText={confirmText} label={`Delete ${name}`}>
      <input type="hidden" name="$table" value={table} />
      <input type="hidden" name="$id" value={id} />
    </CrmForm>
  );
}

type Links = { contact_id?: string; company_id?: string };
const LinkInputs = ({ links }: { links: Links }) => Object.entries(links).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null));

export function TaskForm({ ctx, links = {} }: { ctx: PageContext; links?: Links }) {
  return (
    <CrmForm action={createTask} workspace={ctx.ws} submit="Add task" pendingText="Adding…" reset className="space-y-3">
      <LinkInputs links={links} />
      <Field label="New task" htmlFor="task-title">
        <Input id="task-title" name="title" maxLength={200} placeholder="Call David about the contract" required />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Due" htmlFor="task-due">
          <Input id="task-due" name="due_at" type="datetime-local" />
        </Field>
        {ctx.team.length > 1 ? (
          <Field label="For" htmlFor="task-for">
            <Select id="task-for" name="assignee_id" defaultValue={ctx.userId}>
              <TeamOptions team={ctx.team} none="Anyone" />
            </Select>
          </Field>
        ) : null}
      </div>
    </CrmForm>
  );
}

export function TaskList({ ctx, tasks, now, empty }: { ctx: PageContext; tasks: CrmTask[]; now: Date; empty: string }) {
  if (!tasks.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const state = dueState(t, now, ctx.timeZone);
        const who = ctx.team.length > 1 ? personName(ctx.team, t.assignee_id) : null;
        return (
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <div className="min-w-0 flex-1 basis-48">
              <p className={cn("text-sm break-words", t.completed_at ? "text-slate-500 line-through" : "text-slate-800")}>{t.title}</p>
              <p className="text-xs text-slate-500">
                {t.due_at ? `Due ${formatWhen(t.due_at, ctx.timeZone)}` : "No due date"}
                {who ? ` · ${who}` : ""}
                {t.contact ? (
                  <>
                    {" · "}
                    <Link href={`/w/${ctx.ws}/contacts/${t.contact.id}`} className="hover:text-indigo-700">
                      {t.contact.full_name}
                    </Link>
                  </>
                ) : null}
                {t.company ? (
                  <>
                    {" · "}
                    <Link href={`/w/${ctx.ws}/companies/${t.company.id}`} className="hover:text-indigo-700">
                      {t.company.name}
                    </Link>
                  </>
                ) : null}
              </p>
            </div>
            {state === "overdue" ? <Badge tone="red">Overdue</Badge> : state === "today" ? <Badge tone="amber">Today</Badge> : null}
            {ctx.write ? (
              <>
                <CrmForm action={toggleTask} workspace={ctx.ws} submit={t.completed_at ? "Reopen" : "Done"} variant="ghost" label={`${t.completed_at ? "Reopen" : "Finish"} ${t.title}`}>
                  <input type="hidden" name="$id" value={t.id} />
                  <input type="hidden" name="done" value={String(!t.completed_at)} />
                </CrmForm>
                <DeleteButton ctx={ctx} table="tasks" id={t.id} name={t.title} confirmText="Delete this task?" />
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function ActivityCard({ ctx, activities, links }: { ctx: PageContext; activities: (Activity & { user_id: string | null })[]; links: Links }) {
  return (
    <Card>
      <CardTitle>Calls, emails and notes</CardTitle>
      {ctx.write ? (
        <CrmForm action={createActivity} workspace={ctx.ws} submit="Log it" reset className="mb-4 space-y-3">
          <LinkInputs links={links} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type" htmlFor="activity-kind">
              <Select id="activity-kind" name="kind" defaultValue="note">
                {ACTIVITY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ACTIVITY_KIND_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="When" htmlFor="activity-when" hint="Leave empty for now.">
              <Input id="activity-when" name="occurred_at" type="datetime-local" />
            </Field>
          </div>
          <Field label="What happened" htmlFor="activity-summary">
            <Textarea id="activity-summary" name="summary" maxLength={5000} required />
          </Field>
        </CrmForm>
      ) : null}
      {activities.length ? (
        <ol className="space-y-4 border-t border-slate-100 pt-4">
          {activities.map((a) => {
            const who = ctx.team.length > 1 ? (personName(ctx.team, a.user_id) ?? "Former member") : null;
            return (
              <li key={a.id} className="flex items-start gap-3">
                <Badge tone={a.kind === "note" ? "slate" : "blue"}>{ACTIVITY_KIND_LABEL[a.kind]}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-sm break-words whitespace-pre-wrap text-slate-800">{a.summary}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatWhen(a.occurred_at, ctx.timeZone)}
                    {who ? ` · ${who}` : ""}
                  </p>
                </div>
                {ctx.write ? <DeleteButton ctx={ctx} table="activities" id={a.id} name="entry" confirmText="Delete this entry?" /> : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-slate-500">Nothing logged yet.</p>
      )}
    </Card>
  );
}

/** Previous and next links for a list that is loaded one page at a time. */
export function Pages({ page, size, total, href }: { page: number; size: number; total: number; href: (page: number) => string }) {
  if (total <= size) return null;
  const last = Math.ceil(total / size);
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-slate-600">
      {page > 1 ? <Link href={href(page - 1)} className={buttonClass.secondary}>Previous</Link> : <span />}
      <span>
        Page {page} of {last}
      </span>
      {page < last ? <Link href={href(page + 1)} className={buttonClass.secondary}>Next</Link> : <span />}
    </nav>
  );
}
