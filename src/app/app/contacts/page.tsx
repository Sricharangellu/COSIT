import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, buttonClass, formatDate } from "@/components/ui";
import { parsePeriod, periodInstants } from "@/lib/activity-period";
import { requireUser } from "@/lib/auth";
import { needsFollowUp } from "@/lib/domain";
import { chipsOf, cleared, ignoredText, listHref, sortOptions, without, writeList, type Filter, type ListState } from "@/lib/filters";
import { CONTACT_LIST, CONTACT_READ, LISTS, type ContactRow, type ListName } from "@/lib/list-defs";
import { getTimeZone } from "@/lib/request-timezone";
import { dayKey } from "@/lib/timezone";
import { count } from "@/lib/vendors";
import { openPage, viewQuery } from "@/lib/views";
import { createContact } from "../contact-actions";
import { loadCompanyChoices } from "../_components/company-data";
import { ContactFields } from "../_components/contact-fields";
import { FilterChips } from "../_components/filter-chips";
import { FilterButton, FilterPanel } from "../_components/filter-panel";
import { countList, loadArchived, loadChoices, loadList, openList, PAGE_SIZE, toParams, type SearchParams } from "../_components/list-data";
import { ListCount, ListFrame, ListLink, ListPages, ListRows, ListSearch, SortSelect } from "../_components/list-nav";
import { AllArchived, LeftOut, ShowSelect, tabClass, withOnly } from "../_components/list-parts";
import { defaultFilter, loadPageFilter, type PageFilter } from "../_components/page-filter";
import { ViewBar } from "../_components/view-bar";
import { ContactsFilter } from "./contacts-filter";

/** From the address alone, as on the page of companies. "Contacts" when only a view knows. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = toParams(await searchParams);
  const { state } = openPage(CONTACT_LIST, params, []);
  if (state.filters.some((f) => f.key === "who")) return { title: "Recruiters" };
  return { title: params.get("view") === "all" ? "All contacts" : "Contacts" };
}

const PATH = "/app/contacts";
const number = (n: number) => n.toLocaleString("en-US");

/** The calendar filter, which COSIT remembers for this page: the list it needs, with its order, and the condition. */
function calendar(filter: PageFilter, now: Date, timeZone: string): { list: ListName; always?: string[] } {
  const period = periodInstants(parsePeriod(filter.period)!, now, timeZone);
  const at = (time: number | string | Date) => `"${new Date(time).toISOString()}"`;
  if (filter.field === "not_contacted") {
    // Of all time: never. Those who waited longest come first.
    return { list: "contacts_waiting", always: [`last_contacted_at.is.null${period ? `,last_contacted_at.lt.${at(period.start)}` : ""}`] };
  }
  if (!period) return { list: "contacts" };
  const [list, column] = filter.field === "created" ? (["contacts_added", "created_at"] as const) : (["contacts_contacted", "last_contacted_at"] as const);
  return { list, always: [`and(${column}.gte.${at(period.start)},${column}.lt.${at(period.end)})`] };
}

export default async function ContactsPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase } = await requireUser();
  const [params, filter, timeZone] = await Promise.all([searchParams, loadPageFilter(supabase, "contacts"), getTimeZone()]);
  const now = new Date();
  const dates = calendar(filter, now, timeZone);
  const def = LISTS[dates.list];
  const { state: asked, view, changed, own } = await openList(supabase, def, toParams(params), CONTACT_LIST);
  const recruiters = asked.filters.some((f) => f.key === "who");
  const show = asked.filters.filter((f) => f.key === "show");
  const total = (filters: Filter[]) => countList(supabase, CONTACT_LIST, { q: "", filters });
  const [list, companies, inRecruiters, inAll, { choices, names }] = await Promise.all([
    loadList<ContactRow>(supabase, { ...def, always: dates.always }, asked, CONTACT_READ.join()),
    loadCompanyChoices(supabase),
    total(withOnly(show, "who", "recruiters")),
    total(show),
    loadChoices(supabase, def, asked),
  ]);
  const state: ListState = { ...asked, page: list.page };
  const href = (change: Partial<ListState>) => listHref(PATH, def, { ...state, ...change });
  const tab = (who: string | null) => href({ filters: withOnly(state.filters, "who", who), page: 1 });
  const chips = chipsOf(def, state, names).map((c) => ({ ...c, href: listHref(PATH, def, without(def, state, c.key)) }));
  const clear = listHref(PATH, def, cleared(state, def));
  const sorts = sortOptions(def);
  const everything = recruiters ? inRecruiters : inAll;
  // The date filter stays on in the archive, so with it the list says that instead.
  const archived = list.rows.length || chips.length || show.length || dates.always ? null : await loadArchived(supabase, CONTACT_LIST, recruiters ? withOnly([], "who", "recruiters") : [], inAll > 0);
  const others = inAll - inRecruiters;

  return (
    <ListFrame>
      <PageHeader
        title={`${recruiters ? "Recruiters" : "All contacts"} (${number(list.total)})`}
        description={recruiters ? "People at your vendors, everyone who handles a submission, and recruiters without a company." : "Recruiters, account managers and hiring managers."}
        action={
          <div className="flex flex-wrap gap-2">
            {inAll > 0 || archived || show.length ? (
              <a href="/app/contacts/export" download className={buttonClass.secondary}>
                Export all (CSV)
              </a>
            ) : null}
            <Link href="/app/contacts/suggestions" className={buttonClass.secondary}>
              Suggested from Gmail
            </Link>
          </div>
        }
      />
      <div className="space-y-4">
        <Details summary={`Add a ${recruiters ? "recruiter" : "contact"}`} open={!inAll && !archived && !show.length}>
          <ActionForm action={createContact} className="space-y-4">
            <input type="hidden" name="$redirect" value="detail" />
            <ContactFields companies={companies} />
            <SubmitButton>Save contact</SubmitButton>
          </ActionForm>
        </Details>

        {inAll || archived || show.length || own.length ? (
          <ViewBar
            page={def.page}
            path={PATH}
            view={{ id: view.id, name: view.name, query: view.query }}
            changed={changed}
            own={own}
            query={viewQuery(CONTACT_LIST, state)}
            note={dates.always ? "The date filter below is on. It is not part of a view: it stays on, whichever view you open, until you clear it. To keep dates in a view, use \"Added\" or \"Last contact\" under \"Filters\"." : undefined}
          />
        ) : null}
        <nav aria-label="Kinds of contacts" className="flex flex-wrap gap-1">
          <ListLink href={tab("recruiters")} aria-current={recruiters ? "page" : undefined} className={tabClass(recruiters)}>Recruiters ({number(inRecruiters)})</ListLink>
          <ListLink href={tab(null)} aria-current={recruiters ? undefined : "page"} className={tabClass(!recruiters)}>All contacts ({number(inAll)})</ListLink>
        </nav>
        {recruiters && others > 0 ? (
          <p className="text-sm text-slate-600">
            {count(others, "contact")} {others === 1 ? "is" : "are"} not at a vendor.{" "}
            <ListLink href={tab(null)} className="text-indigo-600 hover:underline">Show all contacts</ListLink>
          </p>
        ) : null}
        <LeftOut>{ignoredText(state.ignored)}</LeftOut>
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch path={PATH} label="Search contacts" placeholder="Search" q={state.q} kept={writeList(def, { ...state, q: "", page: 1 })} />
          <FilterButton count={chips.length} />
          <ShowSelect path={PATH} def={def} state={state} />
          <SortSelect options={sorts} value={state.sort} hrefs={Object.fromEntries(sorts.map((o) => [o.value, href({ sort: o.value, page: 1 })]))} />
        </div>
        <FilterPanel list={dates.list} path={PATH} state={state} choices={choices} />
        <ContactsFilter current={filter} initial={defaultFilter("contacts")} today={dayKey(now, timeZone)} timeZone={timeZone} />
        <FilterChips chips={chips} clear={clear} />
        <ListCount>
          {chips.length || dates.always ? `${number(list.total)} of ` : ""}{count(everything, recruiters ? "recruiter" : "contact")}
        </ListCount>
        <ListRows>
          {list.rows.length ? (
            <div className="overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">{recruiters ? "Vendor" : "Company"}</th>
                    <th className="hidden px-4 py-3 lg:table-cell">Email</th>
                    <th className="hidden px-4 py-3 lg:table-cell">Phone</th>
                    <th className="px-4 py-3">Last contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.rows.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link href={`/app/contacts/${c.id}`} className="font-medium hover:text-indigo-700">
                          {c.full_name}
                        </Link>{" "}
                        {c.archived_at ? <Badge>Archived</Badge> : null}
                        {c.title ? <p className="text-xs text-slate-500">{c.title}</p> : null}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {c.company_id ? (
                          <Link href={`/app/companies/${c.company_id}`} className="line-clamp-2 wrap-anywhere hover:text-indigo-700">
                            {c.company_name}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">
                        {c.email ? <a href={`mailto:${c.email}`} className="hover:text-indigo-700">{c.email}</a> : "—"}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">
                        {c.phone ? <a href={`tel:${c.phone}`} className="hover:text-indigo-700">{c.phone}</a> : "—"}
                      </td>
                      <td className="px-4 py-3">
                        {needsFollowUp(c.last_contacted_at, now) ? (
                          <Badge tone="amber">{c.last_contacted_at ? formatDate(c.last_contacted_at, false, timeZone) : "Never"}</Badge>
                        ) : (
                          <span className="text-slate-600">{formatDate(c.last_contacted_at, false, timeZone)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : archived ? (
            <AllArchived total={archived.total} href={href({ filters: archived.filters, page: 1 })} />
          ) : (
            <EmptyState title={chips.length || dates.always || show.length || inAll ? "No matches" : "No contacts yet"}>
              {dates.always ? (
                "No contact fits this filter. Choose another period or press Clear filter to see all contacts."
              ) : chips.length ? (
                <>
                  Remove a filter above, or clear all. <ListLink href={clear} className="text-indigo-700 underline">Clear all filters</ListLink>
                </>
              ) : show.length ? (
                "Nobody here is archived."
              ) : inAll ? (
                "None of your contacts is at a vendor or handles a submission yet."
              ) : (
                <>
                  Add the recruiters you work with, or{" "}
                  <Link href="/app/contacts/suggestions" className="text-indigo-600 hover:underline">
                    pick them from your Gmail
                  </Link>
                  .
                </>
              )}
            </EmptyState>
          )}
        </ListRows>
        <ListPages page={state.page} size={PAGE_SIZE} total={list.total} previous={href({ page: state.page - 1 })} next={href({ page: state.page + 1 })} />
      </div>
    </ListFrame>
  );
}
