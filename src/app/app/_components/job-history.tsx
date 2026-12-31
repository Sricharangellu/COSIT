import { Card, CardTitle, formatDate } from "@/components/ui";
import type { JobEvent } from "@/lib/job-search";
import { ACTOR_LABEL, describeEvent, historyComplete } from "@/lib/timeline";
import { EventText } from "./event-text";
import type { VersionOption } from "./resume-data";

/** What happened to a job and its submissions, newest first. The database writes it; nobody can change it. */
export function JobHistory({ events, versions, vendors, timeZone }: { events: JobEvent[]; versions: VersionOption[]; vendors: Map<string, string>; timeZone: string }) {
  /** A submission without a vendor either never had one, or lost it. */
  const via = (id: string) => (events.find((e) => e.kind === "vendor" && e.submission_id === id)?.new_value === null ? "vendor was removed" : (vendors.get(id) ?? "a submission"));
  return (
    <Card>
      <CardTitle>History</CardTitle>
      <ol className="space-y-3">
        {events.map((e) => (
          <li key={e.id} className="text-sm">
            <p className="wrap-anywhere text-slate-800">
              <EventText parts={describeEvent(e)} versions={versions} timeZone={timeZone} />
            </p>
            <p className="text-xs wrap-anywhere text-slate-500">
              <time dateTime={e.created_at}>{formatDate(e.created_at, true, timeZone)}</time>
              {e.submission_id ? ` · ${via(e.submission_id)}` : ""}
              {/* /app is one person's own workspace, so whoever is recorded is the reader. */}
              {` · ${ACTOR_LABEL[e.actor_id ? "you" : "unknown"]}`}
            </p>
          </li>
        ))}
      </ol>
      {historyComplete(events, "stage") ? null : (
        <p className={`text-sm text-slate-500 ${events.length ? "mt-3" : ""}`}>This job is older than the history. Earlier changes were not recorded.</p>
      )}
    </Card>
  );
}
