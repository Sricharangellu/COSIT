import type { Metadata } from "next";
import { Badge, Card, CardTitle, Field, Input, PageHeader } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { formatCents, type WorkEntry } from "@/lib/finance";
import { financePage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { personName } from "../../_crm/parts";
import { markCommission } from "../../_finance/actions";
import { entryPeriod } from "../../_finance/parts";

export const metadata: Metadata = { title: "Commissions" };

type Row = WorkEntry & { invoice: { total_cents: number; paid_cents: number } | null };

export default async function CommissionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx, today, label } = await financePage((await params).id);
  const rows = must(
    await supabase
      .from("work_entries")
      .select("*, invoice:invoices(total_cents, paid_cents)")
      .eq("workspace_id", ctx.ws)
      .eq("status", "approved")
      .gt("commission_cents", 0)
      .order("commission_paid_on", { ascending: false, nullsFirst: true }) // unpaid ones are never cut off by the limit
      .order("period_end", { ascending: false })
      .limit(500)
      .returns<Row[]>(),
  );
  const due = (r: Row) => !r.commission_paid_on && r.invoice !== null && r.invoice.paid_cents >= r.invoice.total_cents;
  const people = [...new Set(rows.map((r) => r.commission_to))];
  const sum = (list: Row[]) => formatCents(list.reduce((s, r) => s + (r.commission_cents ?? 0), 0));

  return (
    <div className="space-y-6">
      <PageHeader title="Commissions" description="A commission is due once the client has paid the whole invoice. You pay it outside the app and mark it here." />
      {people.length ? (
        people.map((p) => {
          const own = rows.filter((r) => r.commission_to === p);
          const name = personName(ctx.team, p) ?? "Former member";
          return (
            <Card key={p}>
              <CardTitle action={<span className="text-sm text-slate-600">Due now: {sum(own.filter(due))}</span>}>{name}</CardTitle>
              <ul className="divide-y divide-slate-100 text-sm">
                {own.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                    <div className="min-w-0 flex-1 basis-56">
                      <p>{label(r.placement_id)}</p>
                      <p className="text-xs text-slate-500">{entryPeriod(r)}</p>
                    </div>
                    <span className="tabular-nums">{formatCents(r.commission_cents ?? 0)}</span>
                    <Badge tone={r.commission_paid_on ? "green" : due(r) ? "amber" : "slate"}>{r.commission_paid_on ? `Paid ${formatDay(r.commission_paid_on)}` : due(r) ? "Due" : "Client has not paid"}</Badge>
                    {ctx.write && r.commission_paid_on ? (
                      <CrmForm action={markCommission} workspace={ctx.ws} submit="Undo" variant="ghost" confirmText="Mark this commission as not paid?">
                        <input type="hidden" name="$id" value={r.id} />
                      </CrmForm>
                    ) : null}
                    {ctx.write && due(r) ? (
                      <CrmForm action={markCommission} workspace={ctx.ws} submit="Mark as paid" variant="secondary" className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="$id" value={r.id} />
                        <Field label="Paid on" htmlFor={`paid-${r.id}`}>
                          <Input id={`paid-${r.id}`} name="paid_on" type="date" defaultValue={today} required />
                        </Field>
                      </CrmForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      ) : (
        <Card>
          <p className="text-sm text-slate-500">None yet. Set a commission in the rates of a placement; it is worked out when hours are approved.</p>
        </Card>
      )}
    </div>
  );
}
