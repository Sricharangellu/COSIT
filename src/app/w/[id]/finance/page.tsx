import Link from "next/link";
import type { Metadata } from "next";
import { z } from "zod";
import { Card, CardTitle, Field, Input, PageHeader, buttonClass, cn } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { formatCents, type Summary } from "@/lib/finance";
import { financePage, must } from "../_crm/context";

export const metadata: Metadata = { title: "Finance" };

export default async function FinancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { supabase, ctx, today } = await financePage((await params).id);
  const search = await searchParams;
  const day = (v: string | undefined, otherwise: string) => z.iso.date().safeParse(v).data ?? otherwise;
  const from = day(search.from, `${today.slice(0, 4)}-01-01`);
  const to = day(search.to, today);
  const base = `/w/${ctx.ws}/finance`;
  const [s] = must(await supabase.rpc("finance_summary", { ws: ctx.ws, p_from: from, p_to: to })) as [Summary];
  const margin = s.revenue - s.pay - s.burden - s.vendor - s.commission;
  const rows: [string, number, boolean?][] = [
    ["Billed for approved work", s.revenue],
    ["Worker pay", -s.pay],
    ["Payroll burden", -s.burden],
    ["Vendor fees", -s.vendor],
    ["Commissions", -s.commission],
    ["Margin", margin, true],
    ["Expenses", -s.expenses],
    ["Result before revenue splits", margin - s.expenses, true],
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Finance" description={`${formatDay(from)} to ${formatDay(to)}`} />
      <form className="flex flex-wrap items-end gap-2">
        <Field label="From" htmlFor="from">
          <Input id="from" name="from" type="date" defaultValue={from} />
        </Field>
        <Field label="To" htmlFor="to">
          <Input id="to" name="to" type="date" defaultValue={to} />
        </Field>
        <button className={buttonClass.secondary}>Show</button>
      </form>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Invoiced", s.invoiced, "in this period"],
          ["Collected", s.collected, "in this period"],
          ["Still open", s.outstanding, "all invoices, today"],
          ["Overdue", s.overdue, "all invoices, today"],
        ].map(([label, value, hint]) => (
          <Link key={label} href={`${base}/invoices`} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-semibold">{formatCents(value as number)}</p>
            <p className="text-xs text-slate-500">{hint}</p>
          </Link>
        ))}
      </div>
      <Card>
        <CardTitle>Result</CardTitle>
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([label, value, total]) => (
              <tr key={label} className={cn("border-t border-slate-100", total && "font-semibold")}>
                <th scope="row" className={cn("py-2 text-left", total ? "font-semibold" : "font-normal")}>
                  {label}
                </th>
                <td className="py-2 text-right tabular-nums">{formatCents(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-slate-500">Hours count on the last day of their period. This is a management view, not tax or payroll advice.</p>
      </Card>
    </div>
  );
}
