import Link from "next/link";
import { Fragment } from "react";
import { Card, CardTitle, formatDate } from "@/components/ui";
import { describeEvent, type JobEvent } from "@/lib/job-search";
import type { VersionOption } from "./resume-data";

/** What happened to a job and its applications, newest first. The database writes it; nobody can change it. */
export function JobHistory({ events, versions, vendors, timeZone }: { events: JobEvent[]; versions: VersionOption[]; vendors: Map<string, string>; timeZone: string }) {
  const version = (id: string) => {
    const v = versions.find((x) => x.id === id);
    return v ? <Link href={`/app/resumes/${v.resumeId}`} className="text-indigo-600 hover:underline">{v.label}</Link> : "a deleted version";
  };
  const complete = events.some((e) => e.kind === "stage" && e.old_value === null);
  return (
    <Card>
      <CardTitle>History</CardTitle>
      <ol className="space-y-3">
        {events.map((e) => (
          <li key={e.id} className="text-sm">
            <p className="wrap-anywhere text-slate-800">
              {describeEvent(e).map((part, i) => <Fragment key={i}>{typeof part === "string" ? part : version(part.version)}</Fragment>)}
            </p>
            <p className="text-xs text-slate-500">
              {formatDate(e.created_at, true, timeZone)}
              {e.submission_id ? ` · ${vendors.get(e.submission_id) ?? "an application"}` : ""}
            </p>
          </li>
        ))}
      </ol>
      {complete ? null : <p className={`text-sm text-slate-500 ${events.length ? "mt-3" : ""}`}>This job is older than the history. Earlier changes were not recorded.</p>}
    </Card>
  );
}
