import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { chipsOf, cleared, ignoredText, listHref, sortOptions, without, writeList, type ListState } from "@/lib/filters";
import { SUBMISSION_LIST, SUBMISSION_READ, type SubmissionRow } from "@/lib/list-defs";
import { submittedHref } from "@/lib/submitted";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { viewQuery } from "@/lib/views";
import { ColumnPicker } from "../_components/column-picker";
import { FilterChips } from "../_components/filter-chips";
import { FilterButton, FilterPanel } from "../_components/filter-panel";
import { countList, loadChoices, loadList, openList, PAGE_SIZE, toParams, type SearchParams } from "../_components/list-data";
import { ExportLink, LayoutSwitch, ListCount, ListFrame, ListLink, ListPages, ListRows, SortSelect } from "../_components/list-nav";
import { SubmissionTable } from "../_components/submission-table";
import { ViewBar } from "../_components/view-bar";

export const metadata: Metadata = { title: "Submissions" };

const PATH = "/app/submissions";
const number = (n: number) => n.toLocaleString("en-US");

export default async function SubmissionsPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const def = SUBMISSION_LIST;
  const { state: asked, view, changed, own } = await openList(supabase, def, toParams(await searchParams));
  const [list, everything, { choices, names }, timeZone] = await Promise.all([
    loadList<SubmissionRow>(supabase, def, asked, SUBMISSION_READ.join()),
    countList(supabase, def),
    loadChoices(supabase, def, asked),
    getTimeZone(),
  ]);
  const state: ListState = { ...asked, page: list.page };
  const to = (change: Partial<ListState>) => listHref(PATH, def, { ...state, ...change });
  const header = (
    <PageHeader
      title="Submissions"
      description={
        <>
          Every submission and direct application. A new one starts at its job: choose the job, then add the vendor.{" "}
          <Link href={submittedHref()} className="text-indigo-700 underline">Was I already submitted?</Link>
        </>
      }
      action={<Link href="/app/jobs" className={buttonClass.primary}>Add a submission</Link>}
    />
  );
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
  const filtered = chips.length > 0;
  return (
    <ListFrame>
      {header}
      <div className="space-y-4">
        <ViewBar page={def.page} path={PATH} view={{ id: view.id, name: view.name, query: view.query }} changed={changed} own={own} query={viewQuery(def, state)}>
          <FilterButton count={chips.length} />
          <LayoutSwitch at="table" address={writeList(def, { ...state, page: 1 })} />
        </ViewBar>
        {left ? <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">{left}</p> : null}
        <FilterPanel list="submissions" path={PATH} state={state} choices={choices} />
        <FilterChips chips={chips} clear={clear} />
        <div className="flex flex-wrap items-center gap-3">
          <ListCount>
            {filtered ? `${number(list.total)} of ` : ""}{number(everything)} {def.noun[everything === 1 ? 0 : 1]}
          </ListCount>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <SortSelect className="md:hidden" options={sorts} value={state.sort} hrefs={Object.fromEntries(sorts.map((o) => [o.value, to({ sort: o.value, page: 1 })]))} />
            <div className="hidden md:block"><ColumnPicker list="submissions" path={PATH} state={state} /></div>
            {list.total ? <ExportLink href={listHref(`${PATH}/export`, def, { ...state, page: 1 })} /> : null}
          </div>
        </div>
        <ListRows>
          {list.rows.length ? (
            <SubmissionTable rows={list.rows} state={state} today={dayKey(new Date(), timeZone)} timeZone={timeZone} />
          ) : (
            <EmptyState title="No submission matches these filters">
              Remove a filter above, or clear all. <ListLink href={clear} className="text-indigo-700 underline">Clear all filters</ListLink>
            </EmptyState>
          )}
        </ListRows>
        <ListPages page={state.page} size={PAGE_SIZE} total={list.total} previous={to({ page: state.page - 1 })} next={to({ page: state.page + 1 })} />
      </div>
    </ListFrame>
  );
}
