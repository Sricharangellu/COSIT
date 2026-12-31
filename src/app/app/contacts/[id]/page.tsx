import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Details, PageHeader, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { formatRate } from "@/lib/domain";
import type { Activity, Company, Contact, Job, Submission, Task } from "@/lib/types";
import { deleteContact, updateContact } from "../../contact-actions";
import { ContactFields } from "../../_components/contact-fields";
import { ActivityLog } from "../../_components/activity-log";
import { TaskForm, TaskList } from "../../_components/task-list";
import { ExceptionBadge, StatusBadge } from "../../_components/status";

export const metadata: Metadata = { title: "Contact" };

type Row = Contact & { company: Pick<Company, "id" | "name"> | null };
type SubRow = Submission & { job: Pick<Job, "id" | "title"> & { end_client: { name: string } | null } };

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const contact = maybe(await supabase
    .from("contacts")
    .select("*, company:companies(id, name)")
    .eq("id", id)
    .maybeSingle<Row>());
  if (!contact) notFound();

  const timeZone = await getTimeZone();
  const [subsRes, actsRes, tasksRes, companiesRes] = await Promise.all([
    supabase
      .from("submissions")
      .select("*, job:jobs(id, title, end_client:companies(name))")
      .eq("recruiter_id", id)
      .order("updated_at", { ascending: false }),
    supabase.from("activities").select("*").eq("contact_id", id).order("occurred_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("contact_id", id).order("completed_at", { nullsFirst: true }).order("due_at"),
    supabase.from("companies").select("id, name, kind").order("name"),
  ]);
  const submissions = must(subsRes) as SubRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/contacts", label: "Contacts" }}
        title={contact.full_name}
        description={
          <span>
            {[contact.title, contact.company?.name].filter(Boolean).join(" at ") || "No title"}
            {" · "}Last contact {formatDate(contact.last_contacted_at, false, timeZone)}
          </span>
        }
        action={<ConfirmButton action={deleteContact} fields={{ id }} label="Delete" confirmText={`Delete ${contact.full_name}? Calls, emails, meetings and notes that belong only to them are deleted. Those that also belong to a company or a job stay there. Submissions and follow-ups stay, but no longer name them.`} />}
      />

      <div className="flex flex-wrap gap-2 text-sm">
        {contact.email ? <a className="rounded-md bg-white px-3 py-1.5 ring-1 ring-slate-200 hover:bg-slate-50" href={`mailto:${contact.email}`}>✉ {contact.email}</a> : null}
        {contact.phone ? <a className="rounded-md bg-white px-3 py-1.5 ring-1 ring-slate-200 hover:bg-slate-50" href={`tel:${contact.phone}`}>☎ {contact.phone}</a> : null}
        {contact.linkedin_url ? (
          <a className="rounded-md bg-white px-3 py-1.5 ring-1 ring-slate-200 hover:bg-slate-50" href={contact.linkedin_url} target="_blank" rel="noopener noreferrer nofollow">
            LinkedIn
          </a>
        ) : null}
        {contact.company ? (
          <Link className="rounded-md bg-white px-3 py-1.5 ring-1 ring-slate-200 hover:bg-slate-50" href={`/app/companies/${contact.company.id}`}>
            {contact.company.name}
          </Link>
        ) : null}
      </div>
      {contact.notes ? <p className="text-sm whitespace-pre-wrap text-slate-700">{contact.notes}</p> : null}

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <ActivityLog activities={must(actsRes) as Activity[]} links={{ contact_id: id, company_id: contact.company_id ?? undefined }} title="Calls, emails and notes" />
        <div className="space-y-6">
          <Card>
            <CardTitle>Submissions handled</CardTitle>
            {submissions.length === 0 ? (
              <p className="text-sm text-slate-500">Not linked to any submissions yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {submissions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <Link href={`/app/jobs/${s.job.id}`} className="block truncate text-sm font-medium hover:text-indigo-700">
                        {s.job.title}
                        {s.job.end_client ? <span className="font-normal text-slate-500"> · {s.job.end_client.name}</span> : null}
                      </Link>
                      <p className="text-xs text-slate-500">{formatRate(s.rate, s.rate_unit)}</p>
                    </div>
                    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      <ExceptionBadge of={s} />
                      <StatusBadge status={s.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle>Follow-ups</CardTitle>
            <TaskList tasks={must(tasksRes) as Task[]} now={new Date()} />
            <div className="mt-4 border-t border-slate-100 pt-4">
              <TaskForm links={{ contact_id: id }} compact />
            </div>
          </Card>
        </div>
      </div>

      <Details summary="Edit contact details">
        <ActionForm requireChanges action={updateContact} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <ContactFields value={contact} companies={must(companiesRes) as Company[]} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
      </Details>
    </div>
  );
}
