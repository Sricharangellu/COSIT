import { getTimeZone } from "@/lib/request-timezone";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Field, Input, Select, Textarea, formatDate } from "@/components/ui";
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABEL } from "@/lib/domain";
import type { Activity, Contact } from "@/lib/types";
import { createActivity, deleteActivity } from "../task-actions";
import { ContactOptions } from "./options";
import { WithSelect } from "./with-select";

type Links = { company_id?: string; contact_id?: string; job_id?: string; submission_id?: string };

type FormProps = { links: Links; contacts?: (Pick<Contact, "id" | "full_name"> & Partial<Pick<Contact, "archived_at">>)[]; likely?: (string | null)[] };

/**
 * The form to log a note, call, email or meeting on one record. Pass `contacts` to ask who it was with. `likely` holds the ids of the
 * people it usually is: if that is one person, a call, email or meeting starts with them.
 */
export function ActivityForm({ links, contacts = [], likely = [] }: FormProps) {
  const p = Object.values(links)[0] ?? "x";
  const people = [...new Set(likely.filter(Boolean))];
  const onlyPerson = (people.length === 1 && people[0]) || "";
  return (
    <ActionForm successMessage="Logged." action={createActivity} className="space-y-3">
      {Object.entries(links).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Field label="Type" htmlFor={`${p}-act-kind`}>
          <Select id={`${p}-act-kind`} name="kind" defaultValue="note">
            {ACTIVITY_KINDS.map((k) => (
              <option key={k} value={k}>
                {ACTIVITY_KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="When" htmlFor={`${p}-act-when`} hint="Leave empty for now.">
          <Input id={`${p}-act-when`} name="occurred_at" type="datetime-local" />
        </Field>
      </div>
      {contacts.length > 0 ? (
        <Field label="With (optional)" htmlFor={`${p}-act-contact`}>
          <WithSelect id={`${p}-act-contact`} name="contact_id" likely={onlyPerson}>
            <ContactOptions contacts={contacts} current={null} />
          </WithSelect>
        </Field>
      ) : null}
      <Field label="What happened" htmlFor={`${p}-act-summary`}>
        <Textarea id={`${p}-act-summary`} name="summary" placeholder="Called John, he'll submit me to ABC by Friday." required />
      </Field>
      <Field label="Email or document link (optional)" htmlFor={`${p}-act-link`}>
        <Input id={`${p}-act-link`} name="link_url" type="url" placeholder="https://mail.google.com/…" />
      </Field>
      <SubmitButton>Log it</SubmitButton>
    </ActionForm>
  );
}

/**
 * Notes, call logs, email links and meetings for one record, with a form to add more. `contacts` also names the people on each entry; `past` names
 * more of them, but does not offer them: they were here before.
 */
export async function ActivityLog({ activities, title = "Activity", past = [], ...form }: FormProps & { activities: Activity[]; title?: string; past?: Pick<Contact, "id" | "full_name">[] }) {
  const timeZone = await getTimeZone();
  const names = new Map([...past, ...(form.contacts ?? [])].map((c) => [c.id, c.full_name]));
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <ActivityForm {...form} />
      {activities.length > 0 ? (
        <ol className="mt-6 space-y-4 border-t border-slate-100 pt-4">
          {activities.map((a) => (
            <li key={a.id} className="flex gap-3">
              <div className="w-20 shrink-0 pt-0.5">
                <Badge tone={a.kind === "note" ? "slate" : "blue"}>{ACTIVITY_KIND_LABEL[a.kind]}</Badge>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm whitespace-pre-wrap text-slate-800">{a.summary}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDate(a.occurred_at, true, timeZone)}
                  {a.contact_id && names.has(a.contact_id) ? ` · with ${names.get(a.contact_id)}` : null}
                  {a.link_url ? (
                    <>
                      {" · "}
                      <a href={a.link_url} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                        Open link
                      </a>
                    </>
                  ) : null}
                </p>
              </div>
              <ConfirmButton action={deleteActivity} fields={{ id: a.id }} label="Delete" confirmText="Delete this entry?" />
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 text-sm text-slate-500">Nothing logged yet.</p>
      )}
    </Card>
  );
}
