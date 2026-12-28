import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, CardTitle, EmptyState, Field, Input, PageHeader, Select, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { RESUME_KIND_LABEL, type Resume } from "@/lib/job-search";
import { getTimeZone } from "@/lib/request-timezone";
import { createResume } from "../resume-actions";
import { all } from "../_components/search-data";

export const metadata: Metadata = { title: "Resumes" };

type Row = Resume & { versions: { number: number; created_at: string }[]; job: { title: string } | null };

export default async function ResumesPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const { supabase } = await requireUser();
  if (!jobSearchEnabled()) redirect("/app");
  const [{ job: forJob }, timeZone, resumes, jobs] = await Promise.all([
    searchParams,
    getTimeZone(),
    all<Row>((from, to) => supabase.from("resumes").select("*, versions:resume_versions(number, created_at), job:jobs(title)").order("created_at").order("id").range(from, to)),
    all<{ id: string; title: string; end_client: { name: string } | null }>((from, to) =>
      supabase.from("jobs").select("id, title, end_client:companies(name)").eq("status", "open").order("created_at", { ascending: false }).order("id").range(from, to),
    ),
  ]);
  const master = resumes.some((r) => r.kind === "master");
  const chosen = jobs.some((j) => j.id === forJob) ? forJob : undefined;
  const groups = [
    { title: "In use", rows: resumes.filter((r) => !r.archived_at) },
    { title: "Archived", rows: resumes.filter((r) => r.archived_at) },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Resumes" description="Keep every version, and see which one went with which application. Other users cannot see them." />
      {resumes.length === 0 ? <EmptyState title="No resumes yet">Start with your master resume below. Everything else is made from it.</EmptyState> : null}
      {groups.map(({ title, rows }) =>
        rows.length ? (
          <Card key={title}>
            <CardTitle>{title}</CardTitle>
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => {
                const newest = r.versions.reduce<Row["versions"][number] | null>((a, v) => (!a || v.number > a.number ? v : a), null);
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <Link href={`/app/resumes/${r.id}`} className="font-medium wrap-anywhere hover:text-indigo-700">{r.name}</Link>
                      <p className="text-sm wrap-anywhere text-slate-500">
                        {[r.target_role, r.job?.title, newest ? `Version ${newest.number}, ${formatDate(newest.created_at, false, timeZone)}` : "Nothing added yet"].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <Badge tone={r.kind === "master" ? "indigo" : "slate"}>{RESUME_KIND_LABEL[r.kind]}</Badge>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null,
      )}
      <Card>
        <CardTitle>{master ? "New resume" : "Your master resume"}</CardTitle>
        <ActionForm action={createResume} resetOnSuccess={false} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="name">
              <Input id="name" name="name" placeholder={master ? "Data engineer resume" : "Master resume"} required />
            </Field>
            {master ? (
              <>
                <Field label="What it is for" htmlFor="kind">
                  <Select id="kind" name="kind" defaultValue={chosen ? "job" : "role"}>
                    <option value="role">A role</option>
                    <option value="job">One job</option>
                  </Select>
                </Field>
                <Field label="Target role" htmlFor="target_role">
                  <Input id="target_role" name="target_role" placeholder="Data Engineer" />
                </Field>
                <Field label="Job" htmlFor="job_id" hint="Only for one job.">
                  <Select id="job_id" name="job_id" defaultValue={chosen ?? ""}>
                    <option value="">None</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>{[j.title, j.end_client?.name].filter(Boolean).join(" at ")}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Why this job needs its own resume" htmlFor="reason" hint="Only for one job. If a role resume fits, use that." className="sm:col-span-2">
                  <Input id="reason" name="reason" />
                </Field>
              </>
            ) : (
              <input type="hidden" name="kind" value="master" />
            )}
          </div>
          <SubmitButton>Create resume</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
