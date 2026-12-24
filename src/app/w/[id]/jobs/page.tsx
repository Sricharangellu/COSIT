import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Details, EmptyState, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { searchTerm } from "@/lib/crm";
import { EMPLOYMENT_TYPE_LABEL, JOB_STATUSES, JOB_STATUS_LABEL } from "@/lib/domain";
import type { OrgJob } from "@/lib/recruiting";
import { must, recruitingPage } from "../_crm/context";
import { CrmForm } from "../_crm/form";
import { Pages } from "../_crm/parts";
import { saveJob } from "../_recruiting/actions";
import { JobFields } from "../_recruiting/parts";

export const metadata: Metadata = { title: "Jobs" };

const SIZE = 50;

export default async function JobsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const { supabase, ctx } = await recruitingPage((await params).id);
  const search = await searchParams;
  const base = `/w/${ctx.ws}/jobs`;
  const page = Math.min(Math.max(1, Math.trunc(Number(search.page)) || 1), 10_000);
  const q = searchTerm(String(search.q ?? ""));
  const status = JOB_STATUSES.find((s) => s === search.status) ?? "open";
  let query = supabase
    .from("jobs")
    .select("*, client:companies(id, name), submissions(count)", { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .eq("status", status)
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1);
  if (q) query = query.or(`title.ilike.%${q}%,location.ilike.%${q}%`);
  const [res, companies] = await Promise.all([
    query,
    ctx.write ? supabase.from("companies").select("name").eq("workspace_id", ctx.ws).order("name").limit(500) : { data: [], error: null },
  ]);
  const past = res.error?.code === "PGRST103"; // a page after the last one
  const jobs = (past ? [] : must(res)) as (OrgJob & { submissions: { count: number }[] })[];
  const total = res.count ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Jobs" description={`${total} ${JOB_STATUS_LABEL[status].toLowerCase()}`} />
      {ctx.write ? (
        <Details summary="Add a job" open={total === 0 && !q && !past && status === "open"}>
          <CrmForm action={saveJob} workspace={ctx.ws} submit="Save job" className="space-y-4">
            <JobFields companies={must(companies).map((c) => c.name as string)} />
          </CrmForm>
        </Details>
      ) : null}
      <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        <Input name="q" defaultValue={q} aria-label="Search jobs" placeholder="Search title or location" />
        <Select name="status" defaultValue={status} aria-label="Status">
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <button className={buttonClass.secondary}>Search</button>
      </form>
      {jobs.length === 0 ? (
        <EmptyState title={q || past || status !== "open" ? "No matches" : "No open jobs"}>
          {q || past || status !== "open" ? "Try a different search or status." : "Add a job to start putting candidates forward."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`${base}/${j.id}`} className="font-medium hover:text-indigo-700">
                  {j.title}
                </Link>
                <p className="truncate text-xs text-slate-500">{[j.client?.name, j.location, j.employment_type && EMPLOYMENT_TYPE_LABEL[j.employment_type]].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {j.skills.slice(0, 6).map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
              </div>
              <p className="text-xs text-slate-500 sm:w-28 sm:text-right">
                {j.submissions[0]?.count ?? 0} {j.submissions[0]?.count === 1 ? "candidate" : "candidates"}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pages page={page} size={SIZE} total={total} href={(n) => `${base}?${new URLSearchParams({ q, status, page: String(n) })}`} />
    </div>
  );
}
