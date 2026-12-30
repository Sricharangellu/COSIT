"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmButton } from "@/components/action-form";
import { Badge, Card, CardTitle, buttonClass, formatDate } from "@/components/ui";
import { ACTIVITY_KIND_LABEL } from "@/lib/domain";
import { ACTOR_LABEL, type LoadedTimeline, type TimelineEntry } from "@/lib/timeline";
import { deleteActivity } from "../task-actions";
import { EventText } from "./event-text";
import { PartFailed } from "./part-failed";
import type { VersionOption } from "./resume-data";

const PAGE = 50;

/**
 * The timeline of one submission, from loadTimeline(), or the history of a job, from jobHistory(). `versions`: null when the resumes were not
 * read. `children`: the form to log an activity, shown above the list, folded. Recorded changes cannot be deleted; logged activities can.
 */
export function Timeline({ of = "submission", timeline, versions, timeZone, children }: { of?: "submission" | "job"; timeline: LoadedTimeline; versions: VersionOption[] | null; timeZone: string; children?: ReactNode }) {
  const title = of === "job" ? "History" : "Timeline";
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {children ? <div className="mb-6 border-b border-slate-100 pb-4">{children}</div> : null}
      {"failed" in timeline ? <PartFailed what={`the ${title.toLowerCase()}`} reference={timeline.failed} /> : <Entries {...timeline} of={of} versions={versions} timeZone={timeZone} />}
    </Card>
  );
}

function Entries({ of, entries, complete, versions, timeZone }: { of: "submission" | "job"; entries: TimelineEntry[]; complete: boolean; versions: VersionOption[] | null; timeZone: string }) {
  const [shown, setShown] = useState(PAGE);
  const list = useRef<HTMLOListElement>(null);
  // The button may be gone after the last entries, so the keyboard goes on at the first new one.
  useEffect(() => {
    if (shown > PAGE) (list.current?.children[shown - PAGE] as HTMLElement | undefined)?.focus();
  }, [shown]);
  const older = entries.length - shown;
  return (
    <div className="space-y-4">
      {of === "job" ? <p className="text-sm text-slate-600">Each submission has its own full history on its page.</p> : null}
      {entries.length ? (
        <ol ref={list} className="space-y-4">
          {entries.slice(0, shown).map((e) => (
            <li key={e.key} tabIndex={-1} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 text-sm">
              <div className="min-w-0 flex-1 basis-48">
                <p className="wrap-anywhere whitespace-pre-wrap text-slate-800">
                  {e.source === "activity" ? <><Badge tone={e.kind === "note" ? "slate" : "blue"}>{ACTIVITY_KIND_LABEL[e.kind]}</Badge>{" "}</> : null}
                  <EventText parts={e.text} versions={versions} timeZone={timeZone} />
                </p>
                <p className="mt-0.5 text-xs wrap-anywhere text-slate-500">
                  <time dateTime={e.at}>{formatDate(e.at, true, timeZone)}</time>
                  {e.about ? <> · <Link href={e.about.href} className="text-indigo-600 hover:underline">{e.about.text}</Link></> : null}
                  {` · ${ACTOR_LABEL[e.by]}`}
                  {e.source === "activity" && e.with ? ` · with ${e.with}` : null}
                  {e.source === "activity" && e.link ? (
                    <>
                      {" · "}
                      <a href={e.link} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-600 hover:underline">
                        Open link
                      </a>
                    </>
                  ) : null}
                </p>
              </div>
              {e.source === "activity" ? (
                <ConfirmButton
                  action={deleteActivity}
                  fields={{ id: e.id }}
                  label="Delete"
                  ariaLabel={`Delete this ${ACTIVITY_KIND_LABEL[e.kind].toLowerCase()} of ${formatDate(e.at, true, timeZone)}`}
                  confirmText="Delete this entry?"
                />
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {older > 0 ? (
        <button type="button" onClick={() => setShown(shown + PAGE)} className={buttonClass.secondary}>
          Show older ({older})
        </button>
      ) : null}
      {complete ? null : <p className="text-sm text-slate-500">This {of} is older than its history. Earlier changes were not recorded.</p>}
    </div>
  );
}
