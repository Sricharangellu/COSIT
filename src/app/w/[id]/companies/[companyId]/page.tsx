import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card, CardTitle, Details, PageHeader } from "@/components/ui";
import type { CrmTask } from "@/lib/crm";
import { COMPANY_KIND_LABEL, JOB_STATUS_LABEL } from "@/lib/domain";
import type { Activity, Company, Job } from "@/lib/types";
import { updateCompany } from "../../_crm/actions";
import { requireWorkspace } from "@/lib/workspace";
import { crmPage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { ActivityCard, CompanyFields, DeleteButton, TASK_COLUMNS, TaskForm, TaskList } from "../../_crm/parts";

export const metadata: Metadata = { title: "Company" };

export default async function CompanyPage({ params }: { params: Promise<{ id: string; companyId: string }> }) {
  const { id, companyId } = await params;
  const { supabase, workspace, ctx } = await crmPage(id);
  const recruiting = workspace.type === "organization" && (await requireWorkspace(id)).can("recruiting.read");
  if (!z.uuid().safeParse(companyId).success) notFound();
  const company = must(await supabase.from("companies").select("*").eq("workspace_id", id).eq("id", companyId).maybeSingle<Company>());
  if (!company) notFound();
  const [people, activities, tasks, jobs] = await Promise.all([
    supabase.from("contacts").select("id, full_name, title").eq("company_id", companyId).order("full_name").limit(200),
    supabase.from("activities").select("*").eq("company_id", companyId).order("occurred_at", { ascending: false }).limit(100),
    supabase.from("tasks").select(TASK_COLUMNS).eq("company_id", companyId).order("completed_at", { ascending: false, nullsFirst: true }).order("due_at").limit(50).returns<CrmTask[]>(),
    recruiting ? supabase.from("jobs").select("id, title, status").eq("end_client_id", companyId).order("created_at", { ascending: false }).limit(100).returns<Pick<Job, "id" | "title" | "status">[]>() : { data: [], error: null },
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/companies`, label: "Companies" }}
        title={company.name}
        description={[COMPANY_KIND_LABEL[company.kind], company.location].filter(Boolean).join(" · ")}
        action={
          ctx.write ? (
            <DeleteButton
              ctx={ctx}
              table="companies"
              id={companyId}
              name={company.name}
              confirmText={`Delete ${company.name} with its calls, emails and notes? Its contacts stay. This cannot be undone.`}
            />
          ) : null
        }
      />
      {company.website || company.notes ? (
        <Card className="space-y-3 text-sm">
          {company.website ? (
            <a href={company.website} target="_blank" rel="noopener noreferrer nofollow" className="break-words text-indigo-600 hover:underline">
              {company.website}
            </a>
          ) : null}
          {company.notes ? <p className="break-words whitespace-pre-wrap text-slate-700">{company.notes}</p> : null}
        </Card>
      ) : null}
      {ctx.write ? (
        <Details summary="Edit company">
          <CrmForm action={updateCompany} workspace={id} submit="Save changes" className="space-y-4">
            <input type="hidden" name="$id" value={companyId} />
            <CompanyFields value={company} />
          </CrmForm>
        </Details>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ActivityCard ctx={ctx} activities={must(activities) as (Activity & { user_id: string | null })[]} links={{ company_id: companyId }} />
        <div className="space-y-6">
          <Card>
            <CardTitle>People</CardTitle>
            {must(people).length ? (
              <ul className="space-y-2 text-sm">
                {must(people).map((p) => (
                  <li key={p.id}>
                    <Link href={`/w/${id}/contacts/${p.id}`} className="font-medium hover:text-indigo-700">
                      {p.full_name}
                    </Link>
                    {p.title ? <span className="text-slate-500"> · {p.title}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No contacts at this company yet.</p>
            )}
          </Card>
          {recruiting ? (
            <Card>
              <CardTitle>Jobs</CardTitle>
              {must(jobs).length ? (
                <ul className="space-y-2 text-sm">
                  {must(jobs).map((j) => (
                    <li key={j.id}>
                      <Link href={`/w/${id}/jobs/${j.id}`} className="font-medium hover:text-indigo-700">
                        {j.title}
                      </Link>
                      <span className="text-slate-500"> · {JOB_STATUS_LABEL[j.status]}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No jobs with this client yet.</p>
              )}
            </Card>
          ) : null}
          <Card>
            <CardTitle>Tasks</CardTitle>
            <TaskList ctx={ctx} tasks={must(tasks)} now={new Date()} empty="No tasks for this company." />
            {ctx.write ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <TaskForm ctx={ctx} links={{ company_id: companyId }} />
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
