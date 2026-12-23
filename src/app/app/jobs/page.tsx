import Link from "next/link";
import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader, buttonClass, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import {
  EMPLOYMENT_TYPE_LABEL,
  JOB_STATUSES,
  JOB_STATUS_LABEL,
  findDuplicateSubmissions,
  type JobStatus,
  type SubmissionStatus,
} from "@/lib/domain";
import type { Job } from "@/lib/types";
import { StatusBadge } from "../_components/status";

export const metadata: Metadata = { title: "Jobs" };

type Row = Job & {
  end_client: { id: string; name: string } | null;
  submissions: { id: string; status: SubmissionStatus; vendor_id: string | null; vendor: { name: string } | null }[];
};

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const status = JOB_STATUSES.includes(sp.status as JobStatus) ? (sp.status as JobStatus) : sp.status === "all" ? null : "open";
  let query = supabase
    .from("jobs")
    .select("*, end_client:companies(id, name), submissions(id, status, vendor_id, vendor:companies(name))")
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  const { data } = await query;
  const jobs = (data ?? []) as Row[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Each job is one real role at one end client. Add every vendor that submitted you to it."
        action={<Link href="/app/jobs/new" className={buttonClass.primary}>Add a job</Link>}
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
      {jobs.length === 0 ? (
        <EmptyState title={status ? `No ${JOB_STATUS_LABEL[status].toLowerCase()} jobs` : "No jobs yet"}>
          <Link href={status && status !== "open" ? "/app/jobs?status=all" : "/app/jobs/new"} className="text-indigo-600 hover:underline">
            {status && status !== "open" ? "See all jobs" : "Add a job"}
          </Link>
        </EmptyState>
      ) : (
        <ul className="grid gap-3">
          {jobs.map((j) => {
            const dupes = findDuplicateSubmissions(j.submissions);
            const lead = j.submissions[0];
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
                      {[j.location, EMPLOYMENT_TYPE_LABEL[j.employment_type]].filter(Boolean).join(" · ")}
                      {" · "}
                      {j.submissions.length === 0
                        ? "No submissions"
                        : `${j.submissions.length} vendor${j.submissions.length > 1 ? "s" : ""}: ${j.submissions
                            .map((s) => s.vendor?.name ?? "direct")
                            .join(", ")}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {dupes.length > 0 ? <Badge tone="amber">Duplicate risk</Badge> : null}
                    {lead ? <StatusBadge status={lead.status} /> : null}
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
