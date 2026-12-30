import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
<<<<<<< HEAD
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
=======
import { chipsOf, cleared, ignoredText, listHref, sortOptions, without, writeList, type ListState } from "@/lib/filters";
import { SUBMISSION_LIST } from "@/lib/list-defs";
import { getTimeZone } from "@/lib/request-timezone";
import { onlyStage, STAGES } from "@/lib/stages";
import { dayKey } from "@/lib/timezone";
import { viewQuery } from "@/lib/views";
import { Board } from "../_components/board";
import { FilterChips } from "../_components/filter-chips";
import { FilterButton, FilterPanel } from "../_components/filter-panel";
import { countList, loadChoices, openList, toParams, type SearchParams } from "../_components/list-data";
import { LayoutSwitch, ListCount, ListFrame, ListLink, ListRows, SortSelect } from "../_components/list-nav";
import { ViewBar } from "../_components/view-bar";
import { loadBoard } from "./data";

export const metadata: Metadata = { title: "Pipeline" };

const PATH = "/app/pipeline";
const number = (n: number) => n.toLocaleString("en-US");
>>>>>>> 2cd462c (Pipeline board with ten columns, the filters and views of the table, and dragging with a mouse)

// The same filters, view, sorting and count as the table at /app/submissions, in columns.
export default async function PipelinePage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
<<<<<<< HEAD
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
=======
  const def = SUBMISSION_LIST;
  const params = toParams(await searchParams);
  // Which column a phone shows. No filter, so the list does not know it.
  const column = STAGES.find((s) => s === params.get("column")) ?? null;
  params.delete("column");
  const { state: opened, view, changed, own } = await openList(supabase, def, params);
  const state: ListState = { ...opened, page: 1 };
  const timeZone = await getTimeZone();
  const [columns, everything, { choices, names }] = await Promise.all([loadBoard(supabase, state, dayKey(new Date(), timeZone)), countList(supabase, def), loadChoices(supabase, def, state)]);
  const header = <PageHeader title="Pipeline" />;
  if (!everything) {
    return (
      <>
        {header}
        <EmptyState title="No submissions yet">
          Add a job, then add the vendors that sent you. <Link href="/app/jobs/new" className="text-indigo-700 underline">Add a job</Link>
        </EmptyState>
      </>
    );
  }

  const chips = chipsOf(def, state, names).map((c) => ({ ...c, href: listHref(PATH, def, without(def, state, c.key)) }));
  const clear = listHref(PATH, def, cleared(state));
  const left = ignoredText(state.ignored);
  const sorts = sortOptions(def);
  const total = columns.reduce((sum, c) => sum + c.total, 0);
  return (
    <ListFrame>
      <div data-wide>
        {header}
        <div className="space-y-4">
          <ViewBar page={def.page} path={PATH} view={{ id: view.id, name: view.name, query: view.query }} changed={changed} own={own} query={viewQuery(def, state)}>
            <FilterButton count={chips.length} />
            <LayoutSwitch at="board" address={writeList(def, state)} />
          </ViewBar>
          {left ? <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">{left}</p> : null}
          <FilterPanel list="submissions" path={PATH} state={state} choices={choices} />
          <FilterChips chips={chips} clear={clear} />
          <div className="flex flex-wrap items-center gap-3">
            <ListCount>
              {chips.length ? `${number(total)} of ` : ""}{number(everything)} {def.noun[everything === 1 ? 0 : 1]}
            </ListCount>
            <SortSelect className="sm:ml-auto" options={sorts} value={state.sort} hrefs={Object.fromEntries(sorts.map((o) => [o.value, listHref(PATH, def, { ...state, sort: o.value })]))} />
>>>>>>> 2cd462c (Pipeline board with ten columns, the filters and views of the table, and dragging with a mouse)
          </div>
          <ListRows>
            {total ? (
              <Board
                columns={columns.map((c) => ({ ...c, all: listHref("/app/submissions", def, { ...state, filters: onlyStage(state.filters, c.stage) }) }))}
                from={listHref(PATH, def, state)}
                column={column}
                narrowed={state.filters.some((f) => f.key === "stage")}
                timeZone={timeZone}
              />
            ) : (
              <EmptyState title="No submission matches these filters">
                Remove a filter above, or clear all. <ListLink href={clear} className="text-indigo-700 underline">Clear all filters</ListLink>
              </EmptyState>
            )}
          </ListRows>
        </div>
      </div>
    </ListFrame>
  );
}
