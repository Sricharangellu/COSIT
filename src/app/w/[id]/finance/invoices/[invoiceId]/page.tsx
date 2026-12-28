import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { centsInput, formatCents, invoiceNo, invoiceState, type Invoice, type Payment } from "@/lib/finance";
import { financePage, must } from "../../../_crm/context";
import { CrmForm } from "../../../_crm/form";
import { recordPayment } from "../../../_finance/actions";
import { CancelForm } from "../../../_finance/parts";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Invoice" };

type Line = { id: number; description: string; hours: number | null; rate_cents: number | null; amount_cents: number };

export default async function InvoicePage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  const { supabase, workspace, ctx, today } = await financePage(id);
  if (!z.uuid().safeParse(invoiceId).success) notFound();
  const invoice = must(await supabase.from("invoices").select("*, paid_cents").eq("workspace_id", id).eq("id", invoiceId).maybeSingle<Invoice>());
  if (!invoice) notFound();
  const [lines, payments] = await Promise.all([
    supabase.from("invoice_lines").select("*").eq("invoice_id", invoiceId).order("id").returns<Line[]>(),
    supabase.from("payments").select("*").eq("invoice_id", invoiceId).order("seq").returns<Payment[]>(),
  ]);
  const state = invoiceState(invoice, today);
  const open = invoice.total_cents - invoice.paid_cents;
  const no = invoiceNo(invoice.number);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/finance/invoices`, label: "Invoices" }}
        title={`Invoice ${no}`}
        description={workspace.name}
        action={
          <div className="flex items-center gap-3 print:hidden">
            <Badge tone={state.tone}>{state.label}</Badge>
            <PrintButton />
          </div>
        }
      />
      <Card>
        <dl className="mb-6 grid gap-3 text-sm sm:grid-cols-3">
          {[
            ["Bill to", invoice.bill_to_name],
            ["Date", formatDay(invoice.issued_on)],
            ["Due", formatDay(invoice.due_on)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {invoice.status === "void" ? <p className="mb-4 text-sm text-red-700">Cancelled: {invoice.void_reason}</p> : null}
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-2 font-normal">Work</th>
              <th className="py-2 pl-3 text-right font-normal">Amount</th>
            </tr>
          </thead>
          <tbody>
            {must(lines).map((l) => (
              <tr key={l.id} className="border-t border-slate-100 align-top">
                <td className="py-2 break-words">
                  {l.description}
                  {l.hours !== null ? (
                    <span className="block text-xs text-slate-500">
                      {l.hours} h at {formatCents(l.rate_cents ?? 0)}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pl-3 text-right tabular-nums">{formatCents(l.amount_cents)}</td>
              </tr>
            ))}
            {[
              ["Total", invoice.total_cents],
              ...(invoice.paid_cents ? [["Paid", -invoice.paid_cents], ["Still open", open]] : []),
            ].map(([k, v]) => (
              <tr key={k} className="border-t border-slate-200 font-semibold">
                <th scope="row" className="py-2 text-left">
                  {k}
                </th>
                <td className="py-2 pl-3 text-right tabular-nums">{formatCents(v as number)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card className="print:hidden">
        <CardTitle>Payments</CardTitle>
        {must(payments).length ? (
          <ul className="divide-y divide-slate-100 text-sm">
            {must(payments).map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {p.amount_cents < 0 ? "Refund" : "Payment"}, {formatDay(p.received_on)}
                  {p.note ? <span className="text-slate-500"> · {p.note}</span> : null}
                </span>
                <span className="tabular-nums">{formatCents(p.amount_cents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">None yet.</p>
        )}
        {ctx.write && invoice.status === "open" ? (
          <CrmForm key={must(payments).length} action={recordPayment} workspace={id} submit="Save payment" className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <input type="hidden" name="$id" value={invoiceId} />
            <input type="hidden" name="$key" value={crypto.randomUUID()} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="What happened" htmlFor="type">
                <Select id="type" name="type" defaultValue={open > 0 ? "payment" : "refund"}>
                  <option value="payment">The client paid</option>
                  <option value="refund">You paid money back, or a payment was wrong</option>
                </Select>
              </Field>
              <Field label="Amount" htmlFor="amount">
                <Input id="amount" name="amount" inputMode="decimal" defaultValue={open > 0 ? centsInput(open) : ""} />
              </Field>
              <Field label="Day" htmlFor="received_on">
                <Input id="received_on" name="received_on" type="date" defaultValue={today} />
              </Field>
              <Field label="Note" htmlFor="note" hint="A refund needs a reason. Do not write bank details here.">
                <Input id="note" name="note" maxLength={500} />
              </Field>
            </div>
          </CrmForm>
        ) : null}
      </Card>
      {ctx.write && invoice.status === "open" ? (
        <div className="print:hidden">
          <CancelForm ws={id} what="invoice" id={invoiceId} name={`invoice ${no}`} />
        </div>
      ) : null}
    </div>
  );
}
