import Link from "next/link";
import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader, buttonClass, cn } from "@/components/ui";
import { routeNames } from "@/lib/submission-rules";
import { requireUser } from "@/lib/auth";
import { jobSearchEnabled } from "@/lib/env";
import { chipsOf, cleared, ignoredText, listHref, sortOptions, without, type ListState } from "@/lib/filters";
import { scoreJob, type Posting } from "@/lib/job-score";
import { JOB_STAGES, JOB_STAGE_LABEL } from "@/lib/job-search";
import { EMPLOYMENT_TYPE_LABEL, JOB_STATUSES, JOB_STATUS_LABEL, findDuplicateSubmissions, furthestSubmission, type SubmissionStatus } from "@/lib/domain";
import { JOB_LIST_MATCHED, JOB_LIST_PLAIN, JOB_READ, VIEW_LISTS, type JobRow } from "@/lib/list-defs";
import { viewQuery } from "@/lib/views";
import { FilterChips } from "../_components/filter-chips";
import { FilterButton, FilterPanel } from "../_components/filter-panel";
import { countList, loadAll, loadChoices, loadList, openList, PAGE_SIZE, toParams, type SearchParams } from "../_components/list-data";
import { ExportLink, ListCount, ListFrame, ListLink, ListPages, ListRows, SortSelect } from "../_components/list-nav";
import { POSTING, all, loadMe } from "../_components/search-data";
import { ScoreBadge, StageBadge, StatusBadge } from "../_components/status";
import { ViewBar } from "../_components/view-bar";

export const metadata: Metadata = { title: "Jobs" };

const PATH = "/app/jobs";
const number = (n: number) => n.toLocaleString("en-US");
type Scored = Posting & { id: string };
type Route = { id: string; job_id: string; status: SubmissionStatus; vendor_id: string | null; vendor: { name: string } | null };

export default async function JobsPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const stages = jobSearchEnabled();
  const def = stages ? JOB_LIST_MATCHED : JOB_LIST_PLAIN;
  const list = stages ? "jobs_matched" : "jobs";
  const { state: asked, view, changed, own } = await openList(supabase, def, toParams(await searchParams));
  const postings = (ids?: string[]) =>
    all<Scored>((from, to) => {
      const query = supabase.from("jobs").select(`id, ${POSTING}`);
      return (ids ? query.in("id", ids) : query).order("id").range(from, to);
    });

  /** The best match is worked out here, so that sorting reads every job that fits. All others are sorted and paged in the database. */
  const load = async () => {
    const me = stages ? await loadMe(supabase) : null;
    // Once an application is sent, its status counts and the match does not.
    const score = (rows: JobRow[], from: Scored[]) => {
      const posting = new Map(from.map((p) => [p.id, p]));
      return rows.map((j) => ({ ...j, score: me && !j.sent_count && posting.has(j.id) ? scoreJob(posting.get(j.id)!, me).score : null }));
    };
    if (me && asked.sort.replace("-", "") === "match") {
      const [rows, from] = await Promise.all([loadAll<JobRow>(supabase, def, { ...asked, sort: "-match" }, JOB_READ.join()), postings()]);
      const page = Math.min(asked.page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
      const best = score(rows, from).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
      return { rows: best.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: rows.length, page };
    }
    const found = await loadList<JobRow>(supabase, def, asked, JOB_READ.join());
    return { ...found, rows: score(found.rows, me && found.rows.length ? await postings(found.rows.map((j) => j.id)) : []) };
  };
  const [found, everything, { choices, names }] = await Promise.all([load(), countList(supabase, def), loadChoices(supabase, def, asked)]);
  const ids = found.rows.filter((j) => j.submission_count).map((j) => j.id);
  const routes = ids.length
    ? await all<Route>((from, to) => supabase.from("submissions").select("id, job_id, status, vendor_id, vendor:companies(name)").in("job_id", ids).order("created_at").order("id").range(from, to))
    : [];

  const state: ListState = { ...asked, page: found.page };
  const href = (change: Partial<ListState>) => listHref(PATH, def, { ...state, ...change });
  /** The list with only this choice of a field, or without it. The other filters stay. */
  const only = (key: string, value: string | null) => href({ filters: [...state.filters.filter((f) => f.key !== key), ...(value ? [{ key, op: "in" as const, value }] : [])], page: 1 });
  const chosen = (key: string) => state.filters.filter((f) => f.key === key);
  const isOn = (key: string, value: string | null) => (value ? chosen(key).length === 1 && chosen(key)[0]!.op === "in" && chosen(key)[0]!.value === value : !chosen(key).length);
  const chips = chipsOf(def, state, names).map((c) => ({ ...c, href: listHref(PATH, def, without(def, state, c.key)) }));
  const clear = listHref(PATH, def, cleared(state));
  const sorts = sortOptions(def);
  const left = ignoredText(state.ignored);
  // "No open jobs" says more than "nothing matches".
  const single = state.filters.length === 1 && !state.q ? [...JOB_STATUSES.filter((s) => isOn("status", s)).map((s) => JOB_STATUS_LABEL[s]), ...JOB_STAGES.filter((s) => isOn("stage", s)).map((s) => JOB_STAGE_LABEL[s])][0] : undefined;

  return (
    <ListFrame>
      <PageHeader
        title={`Jobs (${number(found.total)})`}
        description="Each job is one real role at one end client. Add every vendor that submitted you to it."
        action={
          <div className="flex gap-2">
            {stages ? <Link href="/app/jobs/import" className={buttonClass.secondary}>Import</Link> : null}
            <Link href="/app/jobs/new" className={buttonClass.primary}>Add a job</Link>
          </div>
        }
      />
      <div className="space-y-4">
        {everything || own.length ? <ViewBar page={def.page} path={PATH} view={{ id: view.id, name: view.name, query: view.query }} changed={changed} own={own} query={viewQuery(VIEW_LISTS.jobs, state)} /> : null}
        <nav aria-label="Job status" className="flex flex-wrap gap-1">
          {[...JOB_STATUSES, null].map((s) => (
            <ListLink
              key={s ?? "all"}
              href={only("status", s)}
              aria-current={isOn("status", s) ? "true" : undefined}
              className={cn("rounded-md px-3 py-1.5 text-sm", isOn("status", s) ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200")}
            >
              {s ? JOB_STATUS_LABEL[s] : "All"}
            </ListLink>
          ))}
        </nav>
        {stages ? (
          <nav aria-label="Stage" className="flex flex-wrap gap-1">
            {[null, ...JOB_STAGES].map((s) => (
              <ListLink
                key={s ?? "any"}
                href={only("stage", s)}
                aria-current={isOn("stage", s) ? "true" : undefined}
                className={cn("rounded-md px-3 py-1.5 text-sm", isOn("stage", s) ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-200")}
              >
                {s ? JOB_STAGE_LABEL[s] : "Any stage"}
              </ListLink>
            ))}
          </nav>
        ) : null}
        {everything ? (
          <>
            {left ? <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">{left}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              <FilterButton count={chips.length} />
              <SortSelect options={sorts} value={state.sort} hrefs={Object.fromEntries(sorts.map((o) => [o.value, href({ sort: o.value, page: 1 })]))} />
              {found.total ? <ExportLink href={listHref(`${PATH}/export`, def, { ...state, page: 1 })} /> : null}
            </div>
            <FilterPanel list={list} path={PATH} state={state} choices={choices} />
            <FilterChips chips={chips} clear={clear} />
            <ListCount>
              {chips.length ? `${number(found.total)} of ` : ""}{number(everything)} {def.noun[everything === 1 ? 0 : 1]}
            </ListCount>
          </>
        ) : null}
        <ListRows>
          {!everything ? (
            <EmptyState title="No jobs yet">
              <Link href="/app/jobs/new" className="text-indigo-700 underline">Add a job</Link>
            </EmptyState>
          ) : !found.rows.length ? (
            <EmptyState title={single ? `No ${single.toLowerCase()} jobs` : "No job matches these filters"}>
              Remove a filter above, or clear all. <ListLink href={clear} className="text-indigo-700 underline">Clear all filters</ListLink>
            </EmptyState>
          ) : (
            <ul className="grid gap-3">
              {found.rows.map((j) => {
                const submissions = routes.filter((r) => r.job_id === j.id);
                const dupes = findDuplicateSubmissions(submissions);
                const names = routeNames(submissions, "direct");
                const lead = furthestSubmission(submissions);
                return (
                  <li key={j.id} className="min-w-0">
                    <Link
                      href={`/app/jobs/${j.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300"
                    >
                      <div className="min-w-0">
                        <p className="font-medium wrap-anywhere">
                          {j.title}
                          {j.company_name ? <span className="font-normal text-slate-500"> · {j.company_name}</span> : null}
                        </p>
                        <p className="text-sm wrap-anywhere text-slate-500">
                          {[j.location, j.employment_type && EMPLOYMENT_TYPE_LABEL[j.employment_type]].filter(Boolean).map((x) => `${x} · `).join("")}
                          {submissions.length === 0
                            ? "No submissions"
                            : `${names.length} vendor${names.length > 1 ? "s" : ""}: ${names.join(", ")}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {dupes.length > 0 ? <Badge tone="amber">Duplicate risk</Badge> : null}
                        {j.score === null ? null : <ScoreBadge score={j.score} />}
                        {stages && !j.sent_count ? <StageBadge stage={j.stage} /> : lead ? <StatusBadge status={lead.status} /> : null}
                        {j.status !== "open" ? <Badge>{JOB_STATUS_LABEL[j.status]}</Badge> : null}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </ListRows>
        <ListPages page={state.page} size={PAGE_SIZE} total={found.total} previous={href({ page: state.page - 1 })} next={href({ page: state.page + 1 })} />
      </div>
    </ListFrame>
  );
}
