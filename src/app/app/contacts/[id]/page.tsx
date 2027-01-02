import { maybe } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { Fragment, cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Details, PageHeader, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CLOSED_STATUSES } from "@/lib/domain";
import { CONTACT_FORM, seenOf } from "@/lib/seen";
import type { Activity, Company, Contact, Task } from "@/lib/types";
import { archiveContactQuestion, count, earlierCompanies, isRecruiterTitle } from "@/lib/vendors";
import { archiveContact, deleteContact, updateContact } from "../../contact-actions";
import { ActivityLog } from "../../_components/activity-log";
import { ArchiveControl } from "../../_components/archive-control";
import { loadCompanyChoices } from "../../_components/company-data";
import { ContactFields } from "../../_components/contact-fields";
import { all } from "../../_components/search-data";
import { SUBMISSION_ROW, SubmissionRows, type SubmissionRow } from "../../_components/submission-rows";
import { SeenField } from "../../_components/seen-field";
import { TaskForm, TaskList } from "../../_components/task-list";

type Row = Contact & { company: Pick<Company, "id" | "name" | "kind"> | null };
type Entry = Activity & { company: Pick<Company, "id" | "name"> | null };

type Props = { params: Promise<{ id: string }> };

/** Once per request, for the title of the tab and the page. */
const loadContact = cache(async (id: string) => {
  const { supabase } = await requireUser();
  return maybe(await supabase.from("contacts").select("*, company:companies(id, name, kind)").eq("id", id).maybeSingle<Row>());
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // The page itself says what went wrong.
  const contact = await loadContact(id).catch(() => null);
  return { title: contact?.full_name ?? "Contact" };
}

export default async function ContactPage({ params }: Props) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const contact = await loadContact(id);
  if (!contact) notFound();

  const [timeZone, submissions, activities, tasks, companies] = await Promise.all([
    getTimeZone(),
    all<SubmissionRow>((from, to) => supabase.from("submission_list").select(SUBMISSION_ROW).eq("recruiter_id", id).order("updated_at", { ascending: false }).order("id").range(from, to)),
    all<Entry>((from, to) => supabase.from("activities").select("*, company:companies(id, name)").eq("contact_id", id).order("occurred_at", { ascending: false }).order("id").range(from, to)),
    all<Task>((from, to) => supabase.from("tasks").select("*").eq("contact_id", id).order("completed_at", { nullsFirst: true }).order("due_at").order("id").range(from, to)),
    loadCompanyChoices(supabase),
  ]);
  const open = submissions.filter((s) => !CLOSED_STATUSES.includes(s.status) && s.status !== "accepted");
  const earlier = earlierCompanies(contact.company_id, activities);
  const kinds = new Map(companies.map((c) => [c.id, c.kind]));
  const behind = open.filter((s) => s.vendor_id && earlier.some((e) => e.id === s.vendor_id));
  const sent = submissions.some((s) => s.submitted_at);
  const recruiter = contact.company?.kind === "vendor" || submissions.length > 0 || (!contact.company_id && isRecruiterTitle(contact.title));

  return (
    <div className="space-y-6">
      <PageHeader
        back={recruiter ? { href: "/app/contacts?who=recruiters", label: "Recruiters" } : { href: "/app/contacts?view=all", label: "All contacts" }}
        title={contact.full_name}
        description={
          <span>
            {[contact.title, contact.company?.name].filter(Boolean).join(" at ") || "No title"}
            {" · "}Last contact {formatDate(contact.last_contacted_at, false, timeZone)}
            {earlier.length ? (
              <span className="mt-1 block wrap-anywhere">
                Earlier {earlier.every((e) => kinds.get(e.id) === "vendor") ? "vendors" : "companies"}:{" "}
                {earlier.map((e, i) => (
                  <Fragment key={e.id}>
                    {i ? "; " : null}
                    <Link href={`/app/companies/${e.id}`} className="text-indigo-600 hover:underline">{e.name}</Link>
                    {`, until ${formatDate(e.until, false, timeZone)}`}
                  </Fragment>
                ))}
              </span>
            ) : null}
          </span>
        }
        action={
          <ArchiveControl
            action={archiveContact}
            id={id}
            question={archiveContactQuestion(contact.full_name, submissions.length, open.length)}
            archivedOn={contact.archived_at ? formatDate(contact.archived_at, false, timeZone) : null}
          />
        }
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
        <ActivityLog activities={activities} links={{ contact_id: id, company_id: contact.company_id ?? undefined }} title="Calls, emails and notes" />
        <div className="space-y-6">
          <Card>
            <CardTitle>Submissions handled ({submissions.length})</CardTitle>
            {submissions.length === 0 ? (
              <p className="text-sm text-slate-500">Not linked to any submissions yet.</p>
            ) : (
              <>
                {behind.length ? (
                  <p className="mb-2 text-sm text-slate-600">
                    {count(behind.length, "open submission")} {behind.length === 1 ? "stays" : "stay"} with an earlier vendor.{" "}
                    <Link href={`/app/submissions?vendor=in:${[...new Set(behind.map((s) => s.vendor_id))].join(",")}&recruiter=in:${id}&stage=out:hired,rejected,withdrawn`} className="text-indigo-600 hover:underline">
                      Review them
                    </Link>
                  </p>
                ) : null}
                <SubmissionRows rows={submissions} detail={(s) => (s.vendor_id ? `Through ${s.vendor_name}` : "Direct application")} />
              </>
            )}
          </Card>
          <Card>
            <CardTitle>Follow-ups</CardTitle>
            <TaskList tasks={tasks} now={new Date()} />
            <div className="mt-4 border-t border-slate-100 pt-4">
              <TaskForm links={{ contact_id: id }} compact />
            </div>
          </Card>
        </div>
      </div>

      <Details summary="Edit contact details">
        <ActionForm requireChanges action={updateContact} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <SeenField seen={seenOf(contact, CONTACT_FORM)} />
          <ContactFields value={contact} companies={companies} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
        <div className="mt-6 border-t border-slate-100 pt-4">
          {sent ? (
            <p className="text-sm text-slate-600">The recruiter of a submission that was sent, so this contact cannot be deleted. Archive it instead.</p>
          ) : (
            <ConfirmButton action={deleteContact} fields={{ id }} label="Delete" confirmText={`Delete ${contact.full_name}? Calls, emails, meetings and notes that belong only to them are deleted. Those that also belong to a company or a job stay there. Submissions and follow-ups stay, but no longer name them.`} />
          )}
        </div>
      </Details>
    </div>
  );
}
