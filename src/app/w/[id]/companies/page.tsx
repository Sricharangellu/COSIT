import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Details, EmptyState, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { searchTerm } from "@/lib/crm";
import { COMPANY_KINDS, COMPANY_KIND_LABEL } from "@/lib/domain";
import type { Company } from "@/lib/types";
import { createCompany } from "../_crm/actions";
import { crmPage, must } from "../_crm/context";
import { CrmForm } from "../_crm/form";
import { CompanyFields, Pages } from "../_crm/parts";

export const metadata: Metadata = { title: "Companies" };

const SIZE = 50;

export default async function CompaniesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; kind?: string; page?: string }> }) {
  const { supabase, ctx } = await crmPage((await params).id);
  const search = await searchParams;
  const base = `/w/${ctx.ws}/companies`;
  const page = Math.min(Math.max(1, Math.trunc(Number(search.page)) || 1), 10_000);
  const q = searchTerm(String(search.q ?? ""));
  const kind = COMPANY_KINDS.find((k) => k === search.kind);
  let query = supabase
    .from("companies")
    .select("*, contacts(count)", { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .order("name")
    .order("id")
    .range((page - 1) * SIZE, page * SIZE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,location.ilike.%${q}%`);
  if (kind) query = query.eq("kind", kind);
  const res = await query;
  const past = res.error?.code === "PGRST103"; // a page after the last one
  const companies = (past ? [] : must(res)) as (Company & { contacts: { count: number }[] })[];
  const total = res.count ?? 0;
  const filtered = Boolean(q || kind);

  return (
    <div className="space-y-6">
      <PageHeader title="Companies" description={filtered ? `${total} found` : `${total} in this workspace`} />
      {ctx.write ? (
        <Details summary="Add a company" open={total === 0 && !filtered && !past}>
          <CrmForm action={createCompany} workspace={ctx.ws} submit="Save company" className="space-y-4">
            <CompanyFields />
          </CrmForm>
        </Details>
      ) : null}
      <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        <Input name="q" defaultValue={q} aria-label="Search companies" placeholder="Search name or location" />
        <Select name="kind" defaultValue={kind ?? ""} aria-label="Type">
          <option value="">All types</option>
          {COMPANY_KINDS.map((k) => (
            <option key={k} value={k}>
              {COMPANY_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        <button className={buttonClass.secondary}>Search</button>
      </form>
      {filtered ? (
        <Link href={base} className="text-sm text-indigo-600 hover:underline">
          Clear filters
        </Link>
      ) : null}
      {companies.length === 0 ? (
        <EmptyState title={filtered || past ? "No matches" : "No companies yet"}>
          {filtered || past ? "Try a different search or clear the filters." : "Add a vendor, client or employer. Companies are also added when you save a contact."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {companies.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`${base}/${c.id}`} className="font-medium hover:text-indigo-700">
                  {c.name}
                </Link>
                {c.location ? <p className="text-xs text-slate-500">{c.location}</p> : null}
              </div>
              <Badge tone="indigo">{COMPANY_KIND_LABEL[c.kind]}</Badge>
              <p className="text-xs text-slate-500 sm:w-24 sm:text-right">
                {c.contacts[0]?.count ?? 0} {c.contacts[0]?.count === 1 ? "contact" : "contacts"}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pages page={page} size={SIZE} total={total} href={(n) => `${base}?${new URLSearchParams({ q, kind: kind ?? "", page: String(n) })}`} />
    </div>
  );
}
