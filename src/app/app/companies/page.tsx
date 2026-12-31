import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Details, EmptyState, PageHeader, buttonClass, cn } from "@/components/ui";
import { must } from "@/lib/query";
import { requireUser } from "@/lib/auth";
import { COMPANY_KINDS, COMPANY_KIND_LABEL, type CompanyKind } from "@/lib/domain";
import type { Company } from "@/lib/types";
import { createCompany } from "../company-actions";
import { CompanyFields } from "../_components/company-fields";

export const metadata: Metadata = { title: "Vendors & companies" };

type Row = Company & { contacts: { count: number }[]; submissions: { count: number }[] };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string }> }) {
  const { supabase } = await requireUser();
  const sp = await searchParams;
  const kind = COMPANY_KINDS.includes(sp.kind as CompanyKind) ? (sp.kind as CompanyKind) : null;
  const q = (sp.q ?? "").trim().slice(0, 100);

  let query = supabase
    .from("companies")
    .select("*, contacts(count), submissions(count)")
    .order("name");
  if (kind) query = query.eq("kind", kind);
  if (q) query = query.ilike("name", `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
  const companies = must(await query) as Row[];

  return (
    <div className="space-y-6">
      <PageHeader title={`Vendors & companies (${companies.length})`} description="Staffing vendors, end clients and direct employers." />

      <Details summary="Add a company" open={companies.length === 0 && !kind && !q}>
        <ActionForm action={createCompany} className="space-y-4">
          <input type="hidden" name="$redirect" value="detail" />
          <CompanyFields defaultKind={kind ?? "vendor"} />
          <SubmitButton>Save company</SubmitButton>
        </ActionForm>
      </Details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1">
          {[null, ...COMPANY_KINDS].map((k) => (
            <Link
              key={k ?? "all"}
              href={k ? `/app/companies?kind=${k}` : "/app/companies"}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                kind === k ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200",
              )}
            >
              {k ? `${COMPANY_KIND_LABEL[k]}s` : "All"}
            </Link>
          ))}
        </div>
        <form className="flex w-full items-center gap-2 sm:w-96">
          {kind ? <input type="hidden" name="kind" value={kind} /> : null}
          <label htmlFor="company-search" className="sr-only">Search companies</label>
          <input
            key={q}
            id="company-search"
            name="q"
            defaultValue={q}
            placeholder="Search by name"
            className="block w-full min-w-0 rounded-md border-0 px-3 py-1.5 text-sm ring-1 ring-slate-300 ring-inset"
          />
          <button type="submit" className={buttonClass.secondary}>Search</button>
          {q ? <Link href={kind ? `/app/companies?kind=${kind}` : "/app/companies"} className={buttonClass.ghost}>Clear</Link> : null}
        </form>
      </div>

      {companies.length === 0 ? (
        <EmptyState title={q || kind ? "No matches" : "No companies yet"}>
          {q || kind ? "Try a different filter." : "Add the staffing vendors you work with to get started."}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="hidden px-4 py-3 lg:table-cell">Location</th>
                <th className="px-4 py-3 text-right">Contacts</th>
                <th className="hidden px-4 py-3 text-right lg:table-cell">Submissions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium">
                    <Link href={`/app/companies/${c.id}`} className="hover:text-indigo-700">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={c.kind === "vendor" ? "indigo" : c.kind === "client" ? "blue" : "green"}>
                      {COMPANY_KIND_LABEL[c.kind]}
                    </Badge>
                  </td>
                  <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">{c.location ?? "—"}</td>
                  <td className="px-4 py-3 text-right text-slate-600">{c.contacts[0]?.count ?? 0}</td>
                  <td className="hidden px-4 py-3 text-right text-slate-600 lg:table-cell">{c.submissions[0]?.count ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
