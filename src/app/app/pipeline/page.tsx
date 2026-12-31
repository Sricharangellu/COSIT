import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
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

// The same filters, view, sorting and count as the table at /app/submissions, in columns.
export default async function PipelinePage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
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
