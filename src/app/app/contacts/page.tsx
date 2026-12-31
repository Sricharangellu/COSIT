import { must } from "@/lib/query";
import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, buttonClass, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { containsText, needsFollowUp } from "@/lib/domain";
import type { Company, Contact } from "@/lib/types";
import { createContact } from "../contact-actions";
import { ContactFields } from "../_components/contact-fields";
import { defaultFilter, loadPageFilter } from "../_components/page-filter";
import { parsePeriod, periodInstants } from "@/lib/activity-period";
import { dayKey } from "@/lib/timezone";
import { ContactsFilter } from "./contacts-filter";

export const metadata: Metadata = { title: "Contacts" };

type Row = Contact & { company: { id: string; name: string } | null };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { supabase } = await requireUser();
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const [filter, timeZone] = await Promise.all([loadPageFilter(supabase, "contacts"), getTimeZone()]);
  const now = new Date();
  const period = periodInstants(parsePeriod(filter.period)!, now, timeZone);
  let query = supabase.from("contacts").select("*, company:companies(id, name)");
  if (filter.field === "not_contacted") {
    // Of all time: never. Those who waited longest come first.
    query = period ? query.or(`last_contacted_at.is.null,last_contacted_at.lt.${new Date(period.start).toISOString()}`) : query.is("last_contacted_at", null);
    query = query.order("last_contacted_at", { nullsFirst: true });
  } else if (period) {
    const column = filter.field === "created" ? "created_at" : "last_contacted_at";
    query = query.gte(column, new Date(period.start).toISOString()).lt(column, new Date(period.end).toISOString()).order(column, { ascending: false });
  }
  const filtered = period !== null || filter.field === "not_contacted";
  query = query.order("full_name");
  if (q) query = query.or(containsText(["full_name", "email", "title"], q));
  const [contactsRes, companiesRes] = await Promise.all([
    query,
    supabase.from("companies").select("id, name, kind").order("name"),
  ]);
  const contacts = must(contactsRes) as Row[];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Contacts (${contacts.length})`}
        description="Recruiters, account managers and hiring managers."
        action={
          <div className="flex flex-wrap gap-2">
            {contacts.length > 0 || filtered ? (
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

      <Details summary="Add a contact" open={contacts.length === 0 && !q && !filtered}>
        <ActionForm action={createContact} className="space-y-4">
          <input type="hidden" name="$redirect" value="detail" />
          <ContactFields companies={must(companiesRes) as Company[]} />
          <SubmitButton>Save contact</SubmitButton>
        </ActionForm>
      </Details>

      <form className="flex max-w-md items-center gap-2">
        <label htmlFor="contact-search" className="sr-only">Search contacts</label>
        <input
          key={q}
          id="contact-search"
          name="q"
          defaultValue={q}
          placeholder="Search name, email or title"
          className="block w-full min-w-0 rounded-md border-0 px-3 py-1.5 text-sm ring-1 ring-slate-300 ring-inset"
        />
        <button type="submit" className={buttonClass.secondary}>Search</button>
        {q ? <Link href="/app/contacts" className={buttonClass.ghost}>Clear</Link> : null}
      </form>

      <ContactsFilter current={filter} initial={defaultFilter("contacts")} today={dayKey(now, timeZone)} timeZone={timeZone} />

      {contacts.length === 0 ? (
        <EmptyState title={q || filtered ? "No matches" : "No contacts yet"}>
          {filtered ? (
            "No contact fits this filter. Choose another period or press Clear filter to see all contacts."
          ) : q ? (
            "Try a different search."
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
                <th className="px-4 py-3">Company</th>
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
                    </Link>
                    {c.title ? <p className="text-xs text-slate-500">{c.title}</p> : null}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {c.company ? (
                      <Link href={`/app/companies/${c.company.id}`} className="hover:text-indigo-700">
                        {c.company.name}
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
