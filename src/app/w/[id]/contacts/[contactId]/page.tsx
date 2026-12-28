import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, Card, CardTitle, Details, PageHeader, buttonClass } from "@/components/ui";
import { CONTACT_TYPE_LABEL, formatDay, formatWhen, type CrmContact, type CrmTask } from "@/lib/crm";
import type { Activity } from "@/lib/types";
import { updateContact } from "../../_crm/actions";
import { requireWorkspace } from "@/lib/workspace";
import { crmPage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { ActivityCard, ContactFields, DeleteButton, TASK_COLUMNS, TaskForm, TaskList } from "../../_crm/parts";

export const metadata: Metadata = { title: "Contact" };

export default async function ContactPage({ params }: { params: Promise<{ id: string; contactId: string }> }) {
  const { id, contactId } = await params;
  const { supabase, workspace, ctx } = await crmPage(id);
  const { can } = await requireWorkspace(id);
  if (!z.uuid().safeParse(contactId).success) notFound();
  const contact = must(
    await supabase.from("contacts").select("*, company:companies(id, name)").eq("workspace_id", id).eq("id", contactId).maybeSingle<CrmContact>(),
  );
  if (!contact) notFound();
  const [activities, tasks, companies] = await Promise.all([
    supabase.from("activities").select("*").eq("contact_id", contactId).order("occurred_at", { ascending: false }).limit(100),
    supabase.from("tasks").select(TASK_COLUMNS).eq("contact_id", contactId).order("completed_at", { ascending: false, nullsFirst: true }).order("due_at").limit(50).returns<CrmTask[]>(),
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", id).order("name").limit(500) : { data: [], error: null },
  ]);
  const recruiting = workspace.type === "organization" && can("recruiting.read");
  const candidate = recruiting ? must(await supabase.from("candidates").select("id").eq("contact_id", contactId).maybeSingle<{ id: string }>()) : null;
  const owner = ctx.team.find((m) => m.user_id === contact.owner_id);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/contacts`, label: "Contacts" }}
        title={contact.full_name}
        description={contact.title}
        action={
          ctx.write ? (
            <DeleteButton ctx={ctx} table="contacts" id={contactId} name={contact.full_name} confirmText={`Delete ${contact.full_name} with their calls, emails and notes? This cannot be undone.`} />
          ) : null
        }
      />
      <div className="flex flex-wrap gap-2">
        {contact.email ? <a className={buttonClass.secondary} href={`mailto:${contact.email}`}>{contact.email}</a> : null}
        {contact.phone ? <a className={buttonClass.secondary} href={`tel:${contact.phone}`}>{contact.phone}</a> : null}
        {contact.linkedin_url ? <a className={buttonClass.secondary} href={contact.linkedin_url} target="_blank" rel="noopener noreferrer nofollow">LinkedIn</a> : null}
        {contact.company ? <Link className={buttonClass.secondary} href={`/w/${id}/companies/${contact.company.id}`}>{contact.company.name}</Link> : null}
        {candidate ? <Link className={buttonClass.secondary} href={`/w/${id}/candidates/${candidate.id}`}>Candidate details</Link> : null}
        {recruiting && !candidate && can("recruiting.write") ? <Link className={buttonClass.secondary} href={`/w/${id}/candidates?contact=${contactId}`}>Make candidate</Link> : null}
      </div>
      <Card>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          {[
            ["Type", contact.contact_type ? CONTACT_TYPE_LABEL[contact.contact_type] : "Not set"],
            ["Last contact", contact.last_contacted_at ? formatWhen(contact.last_contacted_at, ctx.timeZone, false) : "Not yet"],
            ["Next follow-up", contact.next_follow_up ? formatDay(contact.next_follow_up) : "Not set"],
            ["Source", contact.source ?? "Not set"],
            ...(ctx.team.length > 1 ? [["Looked after by", owner ? owner.full_name || owner.email : "Nobody"]] : []),
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {contact.tags.length ? (
          <div className="mt-4 flex flex-wrap gap-1">
            {contact.tags.map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
        ) : null}
        {contact.notes ? <p className="mt-4 text-sm break-words whitespace-pre-wrap text-slate-700">{contact.notes}</p> : null}
      </Card>
      {ctx.write ? (
        <Details summary="Edit contact">
          <CrmForm action={updateContact} workspace={id} submit="Save changes" className="space-y-4">
            <input type="hidden" name="$id" value={contactId} />
            <ContactFields value={contact} companies={must(companies).map((c) => c.name as string)} team={ctx.team} />
          </CrmForm>
        </Details>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ActivityCard ctx={ctx} activities={must(activities) as (Activity & { user_id: string | null })[]} links={{ contact_id: contactId, company_id: contact.company_id ?? undefined }} />
        <Card>
          <CardTitle>Tasks</CardTitle>
          <TaskList ctx={ctx} tasks={must(tasks)} now={new Date()} empty="No tasks for this contact." />
          {ctx.write ? (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <TaskForm ctx={ctx} links={{ contact_id: contactId }} />
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
