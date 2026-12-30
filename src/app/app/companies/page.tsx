import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, buttonClass, cn, formatDate } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, containsText, type CompanyKind } from "@/lib/domain";
import { getTimeZone } from "@/lib/request-timezone";
import type { CompanyListRow } from "@/lib/types";
import { COMPANY_KIND_PLURAL, RELATIONSHIP_LABEL, RELATIONSHIP_TONE, count } from "@/lib/vendors";
import { createCompany } from "../company-actions";
import { CompanyFields } from "../_components/company-fields";
import { all } from "../_components/search-data";
import { ShowSelect, listHref, readShow } from "../_components/show-select";

export const metadata: Metadata = { title: "Vendors & companies" };

const COLUMNS = "id, name, kind, location, relationship, archived_at, recruiter_count, submission_count, last_activity_at";
type Row = Pick<CompanyListRow, "id" | "name" | "kind" | "location" | "relationship" | "archived_at" | "recruiter_count" | "submission_count" | "last_activity_at">;

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string; show?: string }> }) {
  const { supabase } = await requireUser();
  const [sp, timeZone] = await Promise.all([searchParams, getTimeZone()]);
  const kind = COMPANY_KINDS.includes(sp.kind as CompanyKind) ? (sp.kind as CompanyKind) : null;
  const q = String(sp.q ?? "").trim().slice(0, 100);
  const show = readShow(sp.show);

  const companies = await all<Row>((from, to) => {
    let query = supabase.from("company_list").select(COLUMNS);
    if (kind) query = query.eq("kind", kind);
    if (show === "in-use") query = query.is("archived_at", null);
    if (show === "archived") query = query.not("archived_at", "is", null);
    if (q) query = query.or(containsText(["name"], q));
    return query.order("name").order("id").range(from, to);
  });
  const vendors = kind === "vendor";
  const what = vendors ? "vendor" : "company";
  const people = vendors ? "recruiter" : "contact";
  const narrowed = Boolean(q || kind || show !== "in-use");
  const wide = "hidden px-4 py-3 sm:table-cell";

  return (
    <div className="space-y-6">
      <PageHeader title={`${kind ? COMPANY_KIND_PLURAL[kind] : "All companies"} (${companies.length.toLocaleString("en-US")})`} description={vendors ? "The staffing vendors you work with." : "Staffing vendors, end clients and direct employers."} />

      <Details summary={`Add a ${what}`} open={companies.length === 0 && !q && show === "in-use" && (!kind || vendors)}>
        <ActionForm key={what} action={createCompany} className="space-y-4">
          <input type="hidden" name="$redirect" value="detail" />
          <CompanyFields defaultKind={kind ?? "vendor"} />
          <SubmitButton>{vendors ? "Save vendor" : "Save company"}</SubmitButton>
        </ActionForm>
      </Details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Types of companies" className="flex flex-wrap gap-1">
          {["vendor" as const, "client" as const, "employer" as const, null].map((k) => (
            <Link
              key={k ?? "all"}
              href={listHref("/app/companies", { kind: k, q, show })}
              aria-current={kind === k ? "page" : undefined}
              className={cn("rounded-md px-3 py-1.5 text-sm", kind === k ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200")}
            >
              {k ? COMPANY_KIND_PLURAL[k] : "All companies"}
            </Link>
          ))}
        </nav>
        <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {kind ? <input type="hidden" name="kind" value={kind} /> : null}
          <ShowSelect value={show} />
          <label htmlFor="company-search" className="sr-only">Search companies</label>
          <input
            key={q}
            id="company-search"
            name="q"
            defaultValue={q}
            placeholder="Search by name"
            className="block min-w-0 flex-1 basis-40 rounded-md border-0 px-3 py-1.5 text-sm ring-1 ring-slate-300 ring-inset sm:w-56"
          />
          <button type="submit" className={buttonClass.secondary}>Search</button>
          {q || show !== "in-use" ? <Link href={listHref("/app/companies", { kind })} className={buttonClass.ghost}>Clear</Link> : null}
        </form>
      </div>

      {companies.length === 0 ? (
        <EmptyState title={narrowed ? "No matches" : "No companies yet"}>
          {show === "archived" && !q ? "Nothing here is archived." : narrowed ? "Try a different filter." : "Add the staffing vendors you work with to get started."}
        </EmptyState>
      ) : (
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
              {companies.map((c) => (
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
      )}
    </div>
  );
}

function RelationshipBadge({ of }: { of: Row["relationship"] }) {
  return of ? <Badge tone={RELATIONSHIP_TONE[of]}>{RELATIONSHIP_LABEL[of]}</Badge> : null;
}
