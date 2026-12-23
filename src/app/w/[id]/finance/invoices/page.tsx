import Link from "next/link";
import type { Metadata } from "next";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { formatCents, invoiceNo, invoiceState, type Invoice } from "@/lib/finance";
import { financePage, must } from "../../_crm/context";
import { Pages } from "../../_crm/parts";

export const metadata: Metadata = { title: "Invoices" };

const SIZE = 50;

export default async function InvoicesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { supabase, ctx, today } = await financePage((await params).id);
  const page = Math.min(Math.max(1, Math.trunc(Number((await searchParams).page)) || 1), 10_000);
  const base = `/w/${ctx.ws}/finance/invoices`;
  const res = await supabase
    .from("invoices")
    .select("*, paid_cents", { count: "exact" })
    .eq("workspace_id", ctx.ws)
    .order("number", { ascending: false })
    .range((page - 1) * SIZE, page * SIZE - 1)
    .returns<Invoice[]>();
  const invoices = res.error?.code === "PGRST103" ? [] : must(res); // a page after the last one
  return (
    <div className="space-y-6">
      <PageHeader title="Invoices" description="Create invoices from approved hours." />
      {invoices.length ? (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {invoices.map((i) => {
            const state = invoiceState(i, today);
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <Link href={`${base}/${i.id}`} className="font-medium hover:text-indigo-700">
                    {invoiceNo(i.number)}, {i.bill_to_name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {formatDay(i.issued_on)}, due {formatDay(i.due_on)}
                  </p>
                </div>
                <span className="tabular-nums">{formatCents(i.total_cents)}</span>
                <Badge tone={state.tone}>{state.label}</Badge>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No invoices yet">Approve hours or a fee, then create the invoice under Hours and rates.</EmptyState>
      )}
      <Pages page={page} size={SIZE} total={res.count ?? 0} href={(n) => `${base}?page=${n}`} />
    </div>
  );
}
