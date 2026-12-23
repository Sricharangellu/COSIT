import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { BulkBar } from "@/components/bulk-bar";
import { Badge, Details, EmptyState, Field, Input, PageHeader, buttonClass, formatDate } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { requireUser } from "@/lib/auth";
import { needsFollowUp } from "@/lib/domain";
import type { Company, Contact } from "@/lib/types";
import { bulkDeleteContacts, createContact } from "../actions";
import { importContacts } from "../import-actions";
import { ContactFields } from "../_components/fields";

export const metadata: Metadata = { title: "Contacts" };

type Row = Contact & { company: { id: string; name: string } | null };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { supabase } = await requireUser();
  const timeZone = await getTimeZone();
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  let query = supabase.from("contacts").select("*, company:companies(id, name)").order("full_name");
  if (q) {
    const safe = q.replace(/[%_\\,()"]/g, " ");
    query = query.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%,title.ilike.%${safe}%`);
  }
  const [{ data }, companiesRes] = await Promise.all([
    query,
    supabase.from("companies").select("id, name, kind").order("name"),
  ]);
  const contacts = (data ?? []) as Row[];
  const now = new Date();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        description="Recruiters, account managers and hiring managers."
        action={
          <div className="flex flex-wrap gap-2">
            {/* A file download, not a page navigation. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/app/contacts/export" className={buttonClass.secondary}>Export CSV</a>
            <Link href="/app/contacts/suggestions" className={buttonClass.secondary}>
              Suggested from Gmail
            </Link>
          </div>
        }
      />

      <Details summary="Add a contact" open={contacts.length === 0 && !q}>
        <ActionForm action={createContact} className="space-y-4">
          <input type="hidden" name="$redirect" value="detail" />
          <ContactFields companies={(companiesRes.data ?? []) as Company[]} />
          <SubmitButton>Save contact</SubmitButton>
        </ActionForm>
      </Details>

      <Details summary="Import contacts from CSV">
        <ActionForm action={importContacts} className="space-y-3">
          <Field label="CSV file" htmlFor="contacts-csv" hint="Columns: name, title, email, phone, linkedin, notes. Up to 500 rows. Existing emails are skipped.">
            <Input id="contacts-csv" name="file" type="file" accept=".csv,text/csv" required />
          </Field>
          <SubmitButton pendingText="Importing…">Import</SubmitButton>
        </ActionForm>
      </Details>

      {contacts.length > 0 ? <BulkBar id="bulk-contacts" action={bulkDeleteContacts} /> : null}

      <SearchBox id="contact-search" label="Search contacts" placeholder="Name, email or title" q={q} clearHref="/app/contacts" />

      {contacts.length === 0 ? (
        <EmptyState title={q ? "No matches" : "No contacts yet"}>
          {q ? (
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
                <th className="hidden px-4 py-3 md:table-cell">Email</th>
                <th className="hidden px-4 py-3 md:table-cell">Phone</th>
                <th className="px-4 py-3">Last contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <input type="checkbox" name="ids" value={c.id} form="bulk-contacts" aria-label={`Select ${c.full_name}`} className="mr-2" />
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
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">
                    {c.email ? <a href={`mailto:${c.email}`} className="hover:text-indigo-700">{c.email}</a> : "—"}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">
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
