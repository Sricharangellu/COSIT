import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { EmptyState, PageHeader } from "@/components/ui";
import { must } from "@/lib/query";
import { requireUser } from "@/lib/auth";
import {
  PIPELINE_COLUMNS,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  formatRate,
} from "@/lib/domain";
import type { SubmissionWithRefs } from "@/lib/types";
import { setSubmissionStatus } from "../submission-actions";
import { DuplicateQuestion } from "../_components/duplicate-question";
import { ExceptionBadge } from "../_components/status";

export const metadata: Metadata = { title: "Pipeline" };

type Card = Pick<SubmissionWithRefs, "id" | "job_id" | "status" | "rate" | "rate_unit" | "next_step" | "duplicate_reason"> & {
  job: { title: string; end_client: { name: string } | null } | null;
  vendor: { name: string } | null;
};

// The board shows active submissions only. Rejected and withdrawn ones stay on their job page.
export default async function PipelinePage() {
  const { supabase } = await requireUser();
  const result = await supabase
    .from("submissions")
    .select("id, job_id, status, rate, rate_unit, next_step, duplicate_reason, job:jobs(title, end_client:companies(name)), vendor:companies(name)")
    .in("status", PIPELINE_COLUMNS)
    .order("updated_at", { ascending: false });
  const submissions = must<Card[]>(result);
  const columns = PIPELINE_COLUMNS;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipeline"
        description="Every active submission, grouped by stage."
      />
      {submissions.length === 0 ? (
        <EmptyState title="No active submissions">
          <Link href="/app/jobs/new" className="text-indigo-600 hover:underline">Add a job</Link>, then add the vendors that submitted you.
        </EmptyState>
      ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {columns.map((status) => {
              const items = submissions.filter((s) => s.status === status);
              return (
                <section key={status} aria-label={SUBMISSION_STATUS_LABEL[status]} className="min-w-0 rounded-lg bg-slate-100 p-3">
                  <h2 className="mb-3 flex items-center justify-between text-sm font-semibold text-slate-700">
                    {SUBMISSION_STATUS_LABEL[status]}
                    <span className="rounded-full bg-white px-2 text-xs text-slate-500">{items.length}</span>
                  </h2>
                  <ul className="space-y-2">
                    {items.map((s) => (
                      <li key={s.id} className="rounded-md bg-white p-3 shadow-sm ring-1 ring-slate-200">
                        <Link href={`/app/jobs/${s.job_id}`} className="block text-sm font-medium hover:text-indigo-700">
                          {s.job?.title}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {s.job?.end_client?.name ?? "Client undisclosed"}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          via {s.vendor?.name ?? "direct"} · {formatRate(s.rate, s.rate_unit)} <ExceptionBadge of={s} />
                        </p>
                        {s.next_step ? <p className="mt-1 text-xs text-slate-800">Next: {s.next_step}</p> : null}
                        <ActionForm action={setSubmissionStatus} resetOnSuccess={false} resetOnError className="mt-2">
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="$status_before" value={s.status} />
                          <label htmlFor={`pipe-${s.id}`} className="sr-only">Move to</label>
                          <AutoSubmitSelect key={s.status} id={`pipe-${s.id}`} name="status" defaultValue={s.status} className="py-1 text-xs">
                            {SUBMISSION_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {SUBMISSION_STATUS_LABEL[st]}
                              </option>
                            ))}
                          </AutoSubmitSelect>
                          <DuplicateQuestion />
                        </ActionForm>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
      )}
    </div>
  );
}
