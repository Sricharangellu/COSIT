import Link from "next/link";
import type { Metadata } from "next";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import {
  PIPELINE_COLUMNS,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  formatRate,
} from "@/lib/domain";
import type { SubmissionWithRefs } from "@/lib/types";
import { setSubmissionStatus } from "../actions";

export const metadata: Metadata = { title: "Pipeline" };

// The board shows active submissions only. Rejected and withdrawn ones stay on their job page.
export default async function PipelinePage() {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("submissions")
    .select("*, job:jobs(id, title, location, employment_type, end_client:companies(id, name)), vendor:companies(id, name), recruiter:contacts(id, full_name)")
    .order("updated_at", { ascending: false });
  const submissions = ((data ?? []) as SubmissionWithRefs[]).filter((s) => PIPELINE_COLUMNS.includes(s.status));
  const columns = PIPELINE_COLUMNS;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipeline"
        description="Active submissions, from prospect to accepted offer."
      />
      {submissions.length === 0 ? (
        <EmptyState title="No active submissions">
          <Link href="/app/jobs/new" className="text-indigo-600 hover:underline">Add a job</Link>, then add the vendors that submitted you.
        </EmptyState>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
          <div className="flex gap-4" style={{ minWidth: `${columns.length * 17}rem` }}>
            {columns.map((status) => {
              const items = submissions.filter((s) => s.status === status);
              return (
                <section key={status} aria-label={SUBMISSION_STATUS_LABEL[status]} className="w-64 shrink-0 rounded-lg bg-slate-100 p-3">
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
                          via {s.vendor?.name ?? "direct"} · {formatRate(s.rate, s.rate_unit)}
                        </p>
                        {s.next_step ? <p className="mt-1 text-xs text-slate-800">Next: {s.next_step}</p> : null}
                        <form action={setSubmissionStatus} className="mt-2">
                          <input type="hidden" name="id" value={s.id} />
                          <label htmlFor={`pipe-${s.id}`} className="sr-only">Move to</label>
                          <AutoSubmitSelect id={`pipe-${s.id}`} name="status" defaultValue={s.status} className="py-1 text-xs">
                            {SUBMISSION_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {SUBMISSION_STATUS_LABEL[st]}
                              </option>
                            ))}
                          </AutoSubmitSelect>
                        </form>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
