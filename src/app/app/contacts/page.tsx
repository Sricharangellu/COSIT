import { must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, buttonClass, cn, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { containsText, needsFollowUp } from "@/lib/domain";
import type { ContactListRow } from "@/lib/types";
import { count } from "@/lib/vendors";
import { createContact } from "../contact-actions";
import { loadCompanyChoices } from "../_components/company-data";
import { ContactFields } from "../_components/contact-fields";
import { defaultFilter, loadPageFilter } from "../_components/page-filter";
import { all } from "../_components/search-data";
import { ShowSelect, listHref, readShow } from "../_components/show-select";
import { parsePeriod, periodInstants } from "@/lib/activity-period";
import { dayKey } from "@/lib/timezone";
import { ContactsFilter } from "./contacts-filter";

export const metadata: Metadata = { title: "Contacts" };

const COLUMNS = "id, full_name, title, email, phone, company_id, company_name, last_contacted_at, archived_at";
type Row = Pick<ContactListRow, "id" | "full_name" | "title" | "email" | "phone" | "company_id" | "company_name" | "last_contacted_at" | "archived_at">;
/** A contact at a vendor, or one who handles a submission. */
const RECRUITER = "company_kind.eq.vendor,submission_count.gt.0";

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; who?: string; show?: string }> }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim().slice(0, 100);
  const recruiters = sp.who === "recruiters";
  const show = readShow(sp.show);
  const [filter, timeZone] = await Promise.all([loadPageFilter(supabase, "contacts"), getTimeZone()]);
  const now = new Date();
  const period = periodInstants(parsePeriod(filter.period)!, now, timeZone);
  /** One tab, without the search and the dates. */
  const tab = (onlyRecruiters: boolean, columns: string, options?: { count: "exact"; head: true }) => {
    let query = supabase.from("contact_list").select(columns, options);
    if (onlyRecruiters) query = query.or(RECRUITER);
    if (show === "in-use") query = query.is("archived_at", null);
    if (show === "archived") query = query.not("archived_at", "is", null);
    return query;
  };
  const total = async (onlyRecruiters: boolean) => {
    const result = await tab(onlyRecruiters, "id", { count: "exact", head: true });
    must({ ...result, data: true });
    return result.count ?? 0;
  };
  const rows = (from: number, to: number) => {
    let query = tab(recruiters, COLUMNS);
    if (filter.field === "not_contacted") {
      // Of all time: never. Those who waited longest come first.
      query = period ? query.or(`last_contacted_at.is.null,last_contacted_at.lt.${new Date(period.start).toISOString()}`) : query.is("last_contacted_at", null);
      query = query.order("last_contacted_at", { nullsFirst: true });
    } else if (period) {
      const column = filter.field === "created" ? "created_at" : "last_contacted_at";
      query = query.gte(column, new Date(period.start).toISOString()).lt(column, new Date(period.end).toISOString()).order(column, { ascending: false });
    }
    if (q) query = query.or(containsText(["full_name", "email", "title"], q));
    return query.order("full_name").order("id").range(from, to);
  };
  const filtered = period !== null || filter.field === "not_contacted";
  const [contacts, companies, inRecruiters, inAll] = await Promise.all([all<Row>(rows), loadCompanyChoices(supabase), total(true), total(false)]);
  const what = recruiters ? "recruiter" : "contact";
  const others = inAll - inRecruiters;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${recruiters ? "Recruiters" : "All contacts"} (${contacts.length.toLocaleString("en-US")})`}
        description={recruiters ? "People at your vendors, and everyone who handles a submission." : "Recruiters, account managers and hiring managers."}
        action={
          <div className="flex flex-wrap gap-2">
            {contacts.length > 0 || inAll > 0 || filtered ? (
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

      <Details summary={`Add a ${what}`} open={inAll === 0 && show === "in-use"}>
        <ActionForm action={createContact} className="space-y-4">
          <input type="hidden" name="$redirect" value="detail" />
          <ContactFields companies={companies} />
          <SubmitButton>Save contact</SubmitButton>
        </ActionForm>
      </Details>

      <div className="space-y-2">
        <nav aria-label="Kinds of contacts" className="flex flex-wrap gap-1">
          <Tab href={listHref("/app/contacts", { who: "recruiters", q, show })} current={recruiters}>Recruiters ({inRecruiters})</Tab>
          <Tab href={listHref("/app/contacts", { q, show })} current={!recruiters}>All contacts ({inAll})</Tab>
        </nav>
        {recruiters && others > 0 ? (
          <p className="text-sm text-slate-600">
            {count(others, "contact")} {others === 1 ? "is" : "are"} not at a vendor.{" "}
            <Link href={listHref("/app/contacts", { q, show })} className="text-indigo-600 hover:underline">Show all contacts</Link>
          </p>
        ) : null}
      </div>

      <form className="flex max-w-xl flex-wrap items-center gap-2">
        {recruiters ? <input type="hidden" name="who" value="recruiters" /> : null}
        <ShowSelect value={show} />
        <label htmlFor="contact-search" className="sr-only">Search contacts</label>
        <input
          key={q}
          id="contact-search"
          name="q"
          defaultValue={q}
          placeholder="Search name, email or title"
          className="block min-w-0 flex-1 basis-40 rounded-md border-0 px-3 py-1.5 text-sm ring-1 ring-slate-300 ring-inset"
        />
        <button type="submit" className={buttonClass.secondary}>Search</button>
        {q || show !== "in-use" ? <Link href={listHref("/app/contacts", { who: recruiters ? "recruiters" : null })} className={buttonClass.ghost}>Clear</Link> : null}
      </form>

      <ContactsFilter current={filter} initial={defaultFilter("contacts")} today={dayKey(now, timeZone)} timeZone={timeZone} />

      {contacts.length === 0 ? (
        <EmptyState title={q || filtered || inAll > 0 || show !== "in-use" ? "No matches" : "No contacts yet"}>
          {filtered ? (
            "No contact fits this filter. Choose another period or press Clear filter to see all contacts."
          ) : q ? (
            "Try a different search."
          ) : show === "archived" ? (
            "Nobody here is archived."
          ) : inAll > 0 ? (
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
      ) : (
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
              {contacts.map((c) => (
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
      )}
    </div>
  );
}

function Tab({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm", current ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200")}>
      {children}
    </Link>
  );
}
