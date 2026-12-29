import Link from "next/link";
import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader, buttonClass, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { scoreJob } from "@/lib/job-score";
import { JOB_STAGES, JOB_STAGE_LABEL, type JobStage } from "@/lib/job-search";
import {
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUSES,
  JOB_STATUS_LABEL,
  findDuplicateSubmissions,
  furthestSubmission,
  type JobStatus,
  type SubmissionStatus,
} from "@/lib/domain";
import type { Job } from "@/lib/types";
import { POSTING, all, loadMe } from "../_components/search-data";
import { ScoreBadge, StageBadge, StatusBadge } from "../_components/status";

export const metadata: Metadata = { title: "Jobs" };

type Row = Job & {
  end_client: { id: string; name: string } | null;
  submissions: { id: string; status: SubmissionStatus; submitted_at: string | null; vendor_id: string | null; vendor: { name: string } | null }[];
};

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ status?: string; stage?: string }> }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const status = JOB_STATUSES.includes(sp.status as JobStatus) ? (sp.status as JobStatus) : sp.status === "all" ? null : "open";
  const stages = jobSearchEnabled();
  const stage = stages && JOB_STAGES.includes(sp.stage as JobStage) ? (sp.stage as JobStage) : null;
  const query = () => {
    let q = supabase
      .from("jobs")
      .select(`id, title, status, location, employment_type, ${stages ? `stage, ${POSTING}, ` : ""}end_client:companies(id, name), submissions(id, status, submitted_at, vendor_id, vendor:companies(name))`)
      .order("created_at", { ascending: false })
      .order("id");
    if (status) q = q.eq("status", status);
    return stage ? q.eq("stage", stage) : q;
  };
  const [rows, me] = await Promise.all([all<Row>((from, to) => query().range(from, to)), stages ? loadMe(supabase) : null]);
  // Once an application is sent, its status is the stage.
  const applied = (j: Row) => j.submissions.some((s) => s.submitted_at);
  // The best matches first. The rest keep the newest first.
  const jobs = rows
    .filter((j) => !stage || !applied(j))
    .map((j) => ({ ...j, score: me && !applied(j) ? scoreJob(j, me).score : null }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Jobs (${jobs.length})`}
        description="Each job is one real role at one end client. Add every vendor that submitted you to it."
        action={
          <div className="flex gap-2">
            {stages ? <Link href="/app/jobs/import" className={buttonClass.secondary}>Import</Link> : null}
            <Link href="/app/jobs/new" className={buttonClass.primary}>Add a job</Link>
          </div>
        }
      />
      <div className="flex gap-1">
        {[...JOB_STATUSES, "all" as const].map((s) => (
          <Link
            key={s}
            href={`/app/jobs?status=${s}`}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              (status ?? "all") === s ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200",
            )}
          >
            {s === "all" ? "All" : JOB_STATUS_LABEL[s]}
          </Link>
        ))}
      </div>
      {stages ? (
        <nav aria-label="Stage" className="flex flex-wrap gap-1">
          {[null, ...JOB_STAGES].map((s) => (
            <Link
              key={s ?? "any"}
              href={`/app/jobs?status=${status ?? "all"}${s ? `&stage=${s}` : ""}`}
              aria-current={stage === s ? "true" : undefined}
              className={cn("rounded-md px-3 py-1.5 text-sm", stage === s ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-200")}
            >
              {s ? JOB_STAGE_LABEL[s] : "Any stage"}
            </Link>
          ))}
        </nav>
      ) : null}
      {jobs.length === 0 ? (
        <EmptyState title={stage ? `No ${JOB_STAGE_LABEL[stage].toLowerCase()} jobs` : status ? `No ${JOB_STATUS_LABEL[status].toLowerCase()} jobs` : "No jobs yet"}>
          <Link href="/app/jobs/new" className="text-indigo-600 hover:underline">Add a job</Link>
        </EmptyState>
      ) : (
        <ul className="grid gap-3">
          {jobs.map((j) => {
            const dupes = findDuplicateSubmissions(j.submissions);
            const lead = furthestSubmission(j.submissions);
            return (
              <li key={j.id}>
                <Link
                  href={`/app/jobs/${j.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {j.title}
                      {j.end_client ? <span className="font-normal text-slate-500"> · {j.end_client.name}</span> : null}
                    </p>
                    <p className="text-sm text-slate-500">
                      {[j.location, j.employment_type && EMPLOYMENT_TYPE_LABEL[j.employment_type]].filter(Boolean).map((x) => `${x} · `).join("")}
                      {j.submissions.length === 0
                        ? "No submissions"
                        : `${j.submissions.length} vendor${j.submissions.length > 1 ? "s" : ""}: ${j.submissions
                            .map((s) => s.vendor?.name ?? "direct")
                            .join(", ")}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {dupes.length > 0 ? <Badge tone="amber">Duplicate risk</Badge> : null}
                    {j.score === null ? null : <ScoreBadge score={j.score} />}
                    {stages && !applied(j) ? <StageBadge stage={j.stage} /> : lead ? <StatusBadge status={lead.status} /> : null}
                    {j.status !== "open" ? <Badge>{JOB_STATUS_LABEL[j.status]}</Badge> : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
