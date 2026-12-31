import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, cn, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { COMPANY_KINDS, COMPANY_KIND_LABEL } from "@/lib/domain";
import { chipsOf, cleared, ignoredText, listHref, sortOptions, without, writeList, type ListState } from "@/lib/filters";
import { COMPANY_LIST, COMPANY_READ, type CompanyRow } from "@/lib/list-defs";
import { getTimeZone } from "@/lib/request-timezone";
import { COMPANY_KIND_PLURAL, RELATIONSHIP_LABEL, RELATIONSHIP_TONE, count } from "@/lib/vendors";
import { openPage, viewQuery } from "@/lib/views";
import { createCompany } from "../company-actions";
import { CompanyFields } from "../_components/company-fields";
import { FilterChips } from "../_components/filter-chips";
import { FilterButton, FilterPanel } from "../_components/filter-panel";
import { countList, loadArchived, loadChoices, loadList, openList, PAGE_SIZE, toParams, type SearchParams } from "../_components/list-data";
import { ListCount, ListFrame, ListLink, ListPages, ListRows, ListSearch, SortSelect } from "../_components/list-nav";
import { AllArchived, LeftOut, ShowSelect, tabClass, withOnly } from "../_components/list-parts";
import { ViewBar } from "../_components/view-bar";

const PATH = "/app/companies";
const def = COMPANY_LIST;
const number = (n: number) => n.toLocaleString("en-US");

/** The tab of the page. None is right when several types are asked for. */
function kindOf(state: ListState) {
  const kinds = state.filters.filter((f) => f.key === "kind");
  const kind = COMPANY_KINDS.find((k) => kinds.length === 1 && kinds[0]!.op === "in" && kinds[0]!.value === k) ?? null;
  return { kinds, kind, title: kind ? COMPANY_KIND_PLURAL[kind] : kinds.length ? "Companies" : "All companies" };
}

/** From the address alone: the menu loads this title ahead on every page, so it must not read the database. "Companies" when only a view knows. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = toParams(await searchParams);
  const { state } = openPage(def, params, []);
  const unknown = !state.filters.length && (!params.size || state.ignored.includes("View"));
  return { title: unknown ? "Companies" : kindOf(state).title };
}

export default async function CompaniesPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const { state: asked, view, changed, own } = await openList(supabase, def, toParams(await searchParams));
  const show = asked.filters.filter((f) => f.key === "show");
  const [list, everything, { choices, names }, timeZone] = await Promise.all([
    loadList<CompanyRow>(supabase, def, asked, COMPANY_READ.join()),
    countList(supabase, def, { q: "", filters: show }),
    loadChoices(supabase, def, asked),
    getTimeZone(),
  ]);
  const state: ListState = { ...asked, page: list.page };
  const href = (change: Partial<ListState>) => listHref(PATH, def, { ...state, ...change });
  const chips = chipsOf(def, state, names).map((c) => ({ ...c, href: listHref(PATH, def, without(def, state, c.key)) }));
  const clear = listHref(PATH, def, cleared(state, def));
  const sorts = sortOptions(def);

  const { kinds, kind, title } = kindOf(state);
  // A tab is a filter too. Any other one, or a search, may be why nothing is there.
  const narrowed = Boolean(state.q) || state.filters.length > kinds.length;
  const archived = list.rows.length || narrowed ? null : await loadArchived(supabase, def, kinds, everything > 0);
  const vendors = kind === "vendor";
  const what = vendors ? "vendor" : "company";
  const people = vendors ? "recruiter" : "contact";
  const wide = "hidden px-4 py-3 sm:table-cell";

  return (
    <ListFrame>
      <PageHeader
        title={`${title} (${number(list.total)})`}
        description={vendors ? "The staffing vendors you work with." : "Staffing vendors, end clients and direct employers."}
      />
      <div className="space-y-4">
        <Details summary={`Add a ${what}`} open={!everything && !archived && !show.length && (!kind || vendors)}>
          <ActionForm key={what} action={createCompany} className="space-y-4">
            <input type="hidden" name="$redirect" value="detail" />
            <CompanyFields defaultKind={kind ?? "vendor"} />
            <SubmitButton>{vendors ? "Save vendor" : "Save company"}</SubmitButton>
          </ActionForm>
        </Details>

        {everything || archived || show.length || own.length ? <ViewBar page={def.page} path={PATH} view={{ id: view.id, name: view.name, query: view.query }} changed={changed} own={own} query={viewQuery(def, state)} /> : null}
        <nav aria-label="Types of companies" className="flex flex-wrap gap-1">
          {[...COMPANY_KINDS, null].map((k) => {
            const current = k ? kind === k : !kinds.length;
            return (
              <ListLink key={k ?? "all"} href={href({ filters: withOnly(state.filters, "kind", k), page: 1 })} aria-current={current ? "page" : undefined} className={tabClass(current)}>
                {k ? COMPANY_KIND_PLURAL[k] : "All companies"}
              </ListLink>
            );
          })}
        </nav>
        <LeftOut>{ignoredText(state.ignored)}</LeftOut>
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch path={PATH} label="Search companies" placeholder="Search" q={state.q} kept={writeList(def, { ...state, q: "", page: 1 })} />
          <FilterButton count={chips.length} />
          <ShowSelect path={PATH} def={def} state={state} />
          <SortSelect options={sorts} value={state.sort} hrefs={Object.fromEntries(sorts.map((o) => [o.value, href({ sort: o.value, page: 1 })]))} />
        </div>
        <FilterPanel list="companies" path={PATH} state={state} choices={choices} />
        <FilterChips chips={chips} clear={clear} />
        <ListCount>
          {chips.length ? `${number(list.total)} of ` : ""}{count(everything, ...def.noun)}
        </ListCount>
        <ListRows>
          {list.rows.length ? (
            <div className="overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium text-slate-600 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3">Name</th>
                    {kind ? null : <th scope="col" className={wide}>Type</th>}
                    {vendors || !kind ? <th scope="col" className={wide}>Relationship</th> : null}
                    {vendors ? null : <th scope="col" className="hidden px-4 py-3 lg:table-cell">Location</th>}
                    <th scope="col" className={cn(wide, "text-right")}>{vendors ? "Recruiters" : "Contacts"}</th>
                    <th scope="col" className={cn(wide, "text-right")}>Submissions</th>
                    <th scope="col" className={wide}>Last activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.rows.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link href={`/app/companies/${c.id}`} className="line-clamp-2 font-medium wrap-anywhere hover:text-indigo-700">
                            {c.name}
                          </Link>
                          {c.archived_at ? <Badge>Archived</Badge> : null}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 sm:hidden">
                          {kind ? null : <span>{COMPANY_KIND_LABEL[c.kind]}</span>}
                          <RelationshipBadge of={c.relationship} />
                          <span>
                            {count(c.recruiter_count, people)} · {count(c.submission_count, "submission")}
                          </span>
                        </span>
                      </td>
                      {kind ? null : (
                        <td className={wide}>
                          <Badge tone={c.kind === "vendor" ? "indigo" : c.kind === "client" ? "blue" : "green"}>{COMPANY_KIND_LABEL[c.kind]}</Badge>
                        </td>
                      )}
                      {vendors || !kind ? <td className={wide}>{c.relationship ? <RelationshipBadge of={c.relationship} /> : <span className="text-slate-600">{c.kind === "vendor" ? "Not set" : "—"}</span>}</td> : null}
                      {vendors ? null : <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">{c.location ?? "—"}</td>}
                      <td className={cn(wide, "text-right text-slate-600")}>{c.recruiter_count}</td>
                      <td className={cn(wide, "text-right text-slate-600")}>{c.submission_count}</td>
                      <td className={cn(wide, "text-slate-600")}>{formatDate(c.last_activity_at, false, timeZone)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : archived ? (
            <AllArchived total={archived.total} href={href({ filters: archived.filters, page: 1 })} />
          ) : (
            <EmptyState title={chips.length || show.length ? "No matches" : "No companies yet"}>
              {chips.length ? (
                <>
                  Remove a filter above, or clear all. <ListLink href={clear} className="text-indigo-700 underline">Clear all filters</ListLink>
                </>
              ) : show.length ? (
                "Nothing here is archived."
              ) : (
                "Add the staffing vendors you work with to get started."
              )}
            </EmptyState>
          )}
        </ListRows>
        <ListPages page={state.page} size={PAGE_SIZE} total={list.total} previous={href({ page: state.page - 1 })} next={href({ page: state.page + 1 })} />
      </div>
    </ListFrame>
  );
}

function RelationshipBadge({ of }: { of: CompanyRow["relationship"] }) {
  return of ? <Badge tone={RELATIONSHIP_TONE[of]}>{RELATIONSHIP_LABEL[of]}</Badge> : null;
}
