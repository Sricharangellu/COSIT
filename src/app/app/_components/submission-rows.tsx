import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { formatRate } from "@/lib/domain";
import type { SubmissionListRow } from "@/lib/types";
import { submissionMark } from "@/lib/submission-rules";
import { PipelineBadge } from "./status";

/** What the rows need, for the select of submission_list. */
export const SUBMISSION_ROW = "id, job_id, job_title, company_name, vendor_id, vendor_name, recruiter_id, recruiter_name, status, pipeline_stage, rate, rate_unit, submitted_at, submission_number, duplicate_reason";
export type SubmissionRow = Pick<
  SubmissionListRow,
  "id" | "job_id" | "job_title" | "company_name" | "vendor_id" | "vendor_name" | "recruiter_id" | "recruiter_name" | "status" | "pipeline_stage" | "rate" | "rate_unit" | "submitted_at" | "submission_number" | "duplicate_reason"
>;

/** The submissions of a company or a person. `detail` says what differs on that page: who handled it, or through which vendor it went. */
export function SubmissionRows({ rows, detail }: { rows: SubmissionRow[]; detail: (row: SubmissionRow) => ReactNode }) {
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((s) => {
        const mark = submissionMark(s.submission_number, Boolean(s.duplicate_reason));
        return (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <Link href={`/app/submissions/${s.id}`} className="line-clamp-2 text-sm font-medium wrap-anywhere hover:text-indigo-700">
                {s.job_title}
                {s.company_name ? <span className="font-normal text-slate-600"> · {s.company_name}</span> : null}
              </Link>
              <p className="text-xs wrap-anywhere text-slate-600">
                {formatRate(s.rate, s.rate_unit)} · {detail(s)}
              </p>
              {mark ? (
                <p className="mt-1">
                  <Badge tone={s.duplicate_reason ? "amber" : "slate"}>{mark}</Badge>
                </p>
              ) : null}
            </div>
            <PipelineBadge of={s} />
          </li>
        );
      })}
    </ul>
  );
}
