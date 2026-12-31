import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, Details, PageHeader } from "@/components/ui";
import { maybe, must } from "@/lib/query";
import { requireUser } from "@/lib/auth";
import { COMPANY_KIND_LABEL, formatRate } from "@/lib/domain";
import type { Activity, Company, Contact, Job, Submission, Task } from "@/lib/types";
import { deleteCompany, updateCompany } from "../../company-actions";
import { createContact } from "../../contact-actions";
import { CompanyFields } from "../../_components/company-fields";
import { ContactFields } from "../../_components/contact-fields";
import { ActivityLog } from "../../_components/activity-log";
import { TaskForm, TaskList } from "../../_components/task-list";
import { ExceptionBadge, StatusBadge } from "../../_components/status";

export const metadata: Metadata = { title: "Company" };

type SubRow = Submission & { job: Pick<Job, "id" | "title"> & { end_client: { name: string } | null }; recruiter: { full_name: string } | null };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();
  const company = maybe(await supabase.from("companies").select("*").eq("id", id).maybeSingle<Company>());
  if (!company) notFound();

  const [contactsRes, subsRes, jobsRes, actsRes, tasksRes, allCompaniesRes] = await Promise.all([
    supabase.from("contacts").select("*").eq("company_id", id).order("full_name"),
    supabase
      .from("submissions")
      .select("*, job:jobs(id, title, end_client:companies(name)), recruiter:contacts(full_name)")
      .eq("vendor_id", id)
      .order("updated_at", { ascending: false }),
    supabase.from("jobs").select("*").eq("end_client_id", id).order("created_at", { ascending: false }),
    supabase.from("activities").select("*").eq("company_id", id).order("occurred_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("company_id", id).order("completed_at", { nullsFirst: true }).order("due_at"),
    supabase.from("companies").select("id, name, kind").order("name"),
  ]);
  const contacts = must(contactsRes) as Contact[];
  const submissions = must(subsRes) as SubRow[];
  const jobs = must(jobsRes) as Job[];

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/companies", label: "Vendors & companies" }}
        title={company.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="indigo">{COMPANY_KIND_LABEL[company.kind]}</Badge>
            {company.location ? <span>{company.location}</span> : null}
            {company.website ? (
              <a href={company.website} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                Website
              </a>
            ) : null}
          </span>
        }
        action={<ConfirmButton action={deleteCompany} fields={{ id }} label="Delete" confirmText={`Delete ${company.name}? Calls, emails, meetings and notes logged only on this company are deleted. Its contacts, jobs and follow-ups stay, with everything logged on them, but no longer name the company.${submissions.some((s) => !s.submitted_at) ? " Unsent submissions through it become direct applications." : ""}`} />}
      />
      {company.notes ? <p className="text-sm whitespace-pre-wrap text-slate-700">{company.notes}</p> : null}

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <Card>
          <CardTitle>People</CardTitle>
          {contacts.length === 0 ? (
            <p className="text-sm text-slate-500">No contacts here yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <li key={c.id} className="py-2">
                  <Link href={`/app/contacts/${c.id}`} className="text-sm font-medium hover:text-indigo-700">
                    {c.full_name}
                  </Link>
                  <p className="text-xs text-slate-500">{[c.title, c.email, c.phone].filter(Boolean).join(" · ") || "—"}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <Details summary="Add a contact here">
              <ActionForm action={createContact} className="space-y-4" successMessage="Contact added.">
                <ContactFields companies={must(allCompaniesRes) as Company[]} defaultCompanyId={id} />
                <SubmitButton>Save contact</SubmitButton>
              </ActionForm>
            </Details>
          </div>
        </Card>

        {company.kind === "vendor" ? (
          <Card>
            <CardTitle>Submissions through {company.name}</CardTitle>
            {submissions.length === 0 ? (
              <p className="text-sm text-slate-500">No submissions through this vendor yet. Add them from a job page.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {submissions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <Link href={`/app/jobs/${s.job.id}`} className="block truncate text-sm font-medium hover:text-indigo-700">
                        {s.job.title}
                        {s.job.end_client ? <span className="font-normal text-slate-500"> · {s.job.end_client.name}</span> : null}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {formatRate(s.rate, s.rate_unit)}
                        {s.recruiter ? ` · ${s.recruiter.full_name}` : ""}
                      </p>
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
        ) : (
          <Card>
            <CardTitle>Jobs at {company.name}</CardTitle>
            {jobs.length === 0 ? (
              <p className="text-sm text-slate-500">No jobs linked to this company yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <li key={j.id} className="py-2">
                    <Link href={`/app/jobs/${j.id}`} className="text-sm font-medium hover:text-indigo-700">
                      {j.title}
                    </Link>
                    <p className="text-xs text-slate-500">{j.location ?? "—"}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <ActivityLog activities={must(actsRes) as Activity[]} links={{ company_id: id }} contacts={contacts} likely={contacts.map((c) => c.id)} />
        <Card>
          <CardTitle>Follow-ups</CardTitle>
          <TaskList tasks={must(tasksRes) as Task[]} now={new Date()} />
          <div className="mt-4 border-t border-slate-100 pt-4">
            <TaskForm links={{ company_id: id }} compact />
          </div>
        </Card>
      </div>

      <Details summary="Edit company details">
        <ActionForm requireChanges action={updateCompany} className="space-y-4" resetOnSuccess={false} successMessage="Saved.">
          <input type="hidden" name="id" value={id} />
          <CompanyFields value={company} />
          <SubmitButton>Save changes</SubmitButton>
        </ActionForm>
      </Details>
    </div>
  );
}
