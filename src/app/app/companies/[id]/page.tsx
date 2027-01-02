import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Details, PageHeader, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CLOSED_STATUSES, COMPANY_KIND_LABEL } from "@/lib/domain";
import { chunk } from "@/lib/gmail-parse";
import { maybe, must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import { COMPANY_FORM, seenOf } from "@/lib/seen";
import type { Activity, Company, Contact, ContactListRow, Job, Task } from "@/lib/types";
import { RELATIONSHIP_LABEL, RELATIONSHIP_TONE, archiveCompanyQuestion, count } from "@/lib/vendors";
import { archiveCompany, deleteCompany, updateCompany } from "../../company-actions";
import { createContact } from "../../contact-actions";
import { ActivityLog } from "../../_components/activity-log";
import { ArchiveControl } from "../../_components/archive-control";
import { loadCompanyChoices } from "../../_components/company-data";
import { CompanyFields } from "../../_components/company-fields";
import { ContactFields } from "../../_components/contact-fields";
import { all } from "../../_components/search-data";
import { SUBMISSION_ROW, SubmissionRows, type SubmissionRow } from "../../_components/submission-rows";
import { SeenField } from "../../_components/seen-field";
import { TaskForm, TaskList } from "../../_components/task-list";

type Employed = Pick<ContactListRow, "id" | "company_id" | "company_name">;
type Entry = Activity & { contact: Pick<Contact, "id" | "full_name"> | null };

type Props = { params: Promise<{ id: string }> };

/** Once per request, for the title of the tab and the page. */
const loadCompany = cache(async (id: string) => {
  const { supabase } = await requireUser();
  return maybe(await supabase.from("companies").select("*").eq("id", id).maybeSingle<Company>());
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // The page itself says what went wrong.
  const company = await loadCompany(id).catch(() => null);
  return { title: company?.name ?? "Company" };
}

export default async function CompanyPage({ params }: Props) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const company = await loadCompany(id);
  if (!company) notFound();

  const [timeZone, contacts, submissions, jobs, sentHere, activities, tasks, choices] = await Promise.all([
    getTimeZone(),
    all<Contact>((from, to) => supabase.from("contacts").select("*").eq("company_id", id).order("archived_at", { nullsFirst: true }).order("full_name").order("id").range(from, to)),
    all<SubmissionRow>((from, to) => supabase.from("submission_list").select(SUBMISSION_ROW).eq("vendor_id", id).order("updated_at", { ascending: false }).order("id").range(from, to)),
    all<Pick<Job, "id" | "title" | "location">>((from, to) => supabase.from("jobs").select("id, title, location").eq("end_client_id", id).order("created_at", { ascending: false }).order("id").range(from, to)),
    supabase.from("submission_list").select("id").eq("end_client_id", id).not("submitted_at", "is", null).limit(1).then(must<{ id: string }[]>),
    all<Entry>((from, to) => supabase.from("activities").select("*, contact:contacts(id, full_name)").eq("company_id", id).order("occurred_at", { ascending: false }).order("id").range(from, to)),
    all<Task>((from, to) => supabase.from("tasks").select("*").eq("company_id", id).order("completed_at", { nullsFirst: true }).order("due_at").order("id").range(from, to)),
    loadCompanyChoices(supabase),
  ]);

  // Where the recruiters of these submissions work today, when that is not here any more.
  const here = new Set(contacts.map((c) => c.id));
  const elsewhere = [...new Set(submissions.map((s) => s.recruiter_id))].filter((r): r is string => r !== null && !here.has(r));
  const employed = await Promise.all(chunk(elsewhere, 100).map(async (ids) => must<Employed[]>(await supabase.from("contact_list").select("id, company_id, company_name").in("id", ids))));
  const now = new Map(employed.flat().map((c) => [c.id, c.company_name]));

  const vendor = company.kind === "vendor";
  const inUse = contacts.filter((c) => !c.archived_at);
  const open = submissions.filter((s) => !CLOSED_STATUSES.includes(s.status) && s.status !== "accepted").length;
  // deleteCompany() refuses these too: the vendor and the client of a submission that was sent stay on record.
  const keptAs = submissions.some((s) => s.submitted_at) ? "vendor" : sentHere.length ? "client" : null;
  const at = new Set(submissions.map((s) => s.job_id)).size;

  return (
    <div className="space-y-6">
      <PageHeader
        back={vendor ? { href: "/app/companies?kind=vendor", label: "Vendors" } : { href: "/app/companies?view=all", label: "All companies" }}
        title={company.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 wrap-anywhere">
            <Badge tone="indigo">{COMPANY_KIND_LABEL[company.kind]}</Badge>
            {company.relationship ? <Badge tone={RELATIONSHIP_TONE[company.relationship]}>{RELATIONSHIP_LABEL[company.relationship]}</Badge> : null}
            {company.location ? <span>{company.location}</span> : null}
            {company.website ? (
              <a href={company.website} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                Website
              </a>
            ) : null}
            {company.email ? <a href={`mailto:${company.email}`} className="text-indigo-600 hover:underline">{company.email}</a> : null}
            {company.phone ? <a href={`tel:${company.phone}`} className="text-indigo-600 hover:underline">{company.phone}</a> : null}
          </span>
        }
        action={
          <ArchiveControl
            action={archiveCompany}
            id={id}
            question={archiveCompanyQuestion({ ...company, submission_count: submissions.length, open_submission_count: open, recruiter_count: inUse.length }, jobs.length)}
            archivedOn={company.archived_at ? formatDate(company.archived_at, false, timeZone) : null}
          />
        }
      />
      {company.address ? <p className="text-sm wrap-anywhere whitespace-pre-wrap text-slate-700">{company.address}</p> : null}
      {company.notes ? <p className="text-sm wrap-anywhere whitespace-pre-wrap text-slate-700">{company.notes}</p> : null}

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <Card>
          <CardTitle>{vendor ? "Recruiters" : "People"}</CardTitle>
          {contacts.length === 0 ? (
            <p className="text-sm text-slate-500">No contacts here yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <li key={c.id} className="py-2">
                  <Link href={`/app/contacts/${c.id}`} className="text-sm font-medium wrap-anywhere hover:text-indigo-700">
                    {c.full_name}
                  </Link>{" "}
                  {c.archived_at ? <Badge>Archived</Badge> : null}
                  <p className="text-xs wrap-anywhere text-slate-500">{[c.title, c.email, c.phone].filter(Boolean).join(" · ") || "—"}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <Details plain summary="Add a contact here">
              <ActionForm action={createContact} className="space-y-4" successMessage="Contact added.">
                <ContactFields companies={choices} defaultCompanyId={id} />
                <SubmitButton>Save contact</SubmitButton>
              </ActionForm>
            </Details>
          </div>
        </Card>

        {/* A company that was a vendor before keeps its submissions, and a vendor can also be where a job is. */}
        <div className="space-y-6">
          {vendor || submissions.length ? (
            <Card>
              <CardTitle action={at ? <span className="shrink-0 text-sm text-slate-600">{count(at, "job")}</span> : null}>
                Submissions through {company.name} ({submissions.length})
              </CardTitle>
              {submissions.length === 0 ? (
                <p className="text-sm text-slate-500">No submissions through this vendor yet. Add them from a job page.</p>
              ) : (
                <SubmissionRows
                  rows={submissions}
                  detail={(s) => (s.recruiter_id ? `${s.recruiter_name}${here.has(s.recruiter_id) ? "" : now.get(s.recruiter_id) ? ` (now at ${now.get(s.recruiter_id)})` : " (no longer here)"}` : "No recruiter")}
                />
              )}
            </Card>
          ) : null}
          {!vendor || jobs.length ? (
            <Card>
              <CardTitle>Jobs at {company.name} ({jobs.length})</CardTitle>
              {jobs.length === 0 ? (
                <p className="text-sm text-slate-500">No jobs linked to this company yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {jobs.map((j) => (
                    <li key={j.id} className="py-2">
                      <Link href={`/app/jobs/${j.id}`} className="line-clamp-2 text-sm font-medium wrap-anywhere hover:text-indigo-700">
                        {j.title}
                      </Link>
                      <p className="text-xs text-slate-500">{j.location ?? "—"}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <ActivityLog activities={activities} links={{ company_id: id }} contacts={contacts} past={activities.map((a) => a.contact).filter((c) => c !== null)} likely={inUse.map((c) => c.id)} />
        <Card>
          <CardTitle>Follow-ups</CardTitle>
          <TaskList tasks={tasks} now={new Date()} />
          <div className="mt-4 border-t border-slate-100 pt-4">
            <TaskForm links={{ company_id: id }} compact />
          </div>
        </Card>
      </div>

      <Details summary="Edit company details">
        <ActionForm requireChanges action={updateCompany} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <SeenField seen={seenOf(company, COMPANY_FORM)} />
          <CompanyFields value={company} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
        <div className="mt-6 border-t border-slate-100 pt-4">
          {keptAs ? (
            <p className="text-sm text-slate-600">This is the {keptAs} of a submission that was sent, so it cannot be deleted. Archive it instead.</p>
          ) : (
            <ConfirmButton action={deleteCompany} fields={{ id }} label="Delete" confirmText={`Delete ${company.name}? Calls, emails, meetings and notes logged only on this company are deleted. Its contacts, jobs and follow-ups stay, with everything logged on them, but no longer name the company.${submissions.length ? " Unsent submissions through it become direct applications." : ""}`} />
          )}
        </div>
      </Details>
    </div>
  );
}
