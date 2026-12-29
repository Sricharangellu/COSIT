import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardTitle, Field, Input, PageHeader, Select } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { centsInput, formatCents, formatShare, type Terms, type WorkEntry } from "@/lib/finance";
import { ARRANGEMENT_LABEL, type Arrangement } from "@/lib/recruiting";
import { financePage, must } from "../../../_crm/context";
import { CrmForm } from "../../../_crm/form";
import { TeamOptions, personName } from "../../../_crm/parts";
import { addFee, addHours, setTerms } from "../../../_finance/actions";
import { EntryList } from "../../../_finance/parts";

export const metadata: Metadata = { title: "Placement finance" };

export default async function PlacementFinancePage({ params }: { params: Promise<{ id: string; placementId: string }> }) {
  const { id, placementId } = await params;
  const { supabase, ctx, placements } = await financePage(id);
  const placement = placements.find((p) => p.id === placementId);
  if (!placement) notFound();
  const [termsRes, entriesRes] = await Promise.all([
    supabase.from("placement_terms").select("*").eq("placement_id", placementId).order("effective_from", { ascending: false }).returns<Terms[]>(),
    supabase.from("work_entries").select("*").eq("placement_id", placementId).order("period_end", { ascending: false }).order("created_at", { ascending: false }).limit(200).returns<WorkEntry[]>(),
  ]);
  const terms = must(termsRes);
  const latest = terms[0];
  const fee = placement.arrangement === "direct_hire";
  const hidden = <input type="hidden" name="$id" value={placementId} />;
  const money = (name: string, label: string, value?: number | null, hint?: string) => (
    <Field label={label} htmlFor={name} hint={hint}>
      <Input id={name} name={name} inputMode="decimal" defaultValue={centsInput(value)} />
    </Field>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${id}/finance/hours`, label: "Hours and rates" }}
        title={`${placement.person}, ${placement.job}`}
        description={[placement.bill_to_name ? `Bill to ${placement.bill_to_name}` : "No company to bill yet", ARRANGEMENT_LABEL[placement.arrangement as Arrangement], `${formatDay(placement.start_date)} to ${placement.end_date ? formatDay(placement.end_date) : "open"}`].join(" · ")}
      />
      {fee ? null : (
        <Card>
          <CardTitle>Rates per hour</CardTitle>
          {terms.length ? (
            <ul className="mb-4 divide-y divide-slate-100 text-sm">
              {terms.map((t) => (
                <li key={t.id} className="py-2">
                  <p className="font-medium">
                    From {formatDay(t.effective_from)}: {formatCents(t.bill_cents)} bill, {formatCents(t.pay_cents)} pay
                  </p>
                  <p className="text-xs text-slate-500">
                    {[
                      t.ot_bill_cents === null ? "No overtime" : `Overtime ${formatCents(t.ot_bill_cents)} bill, ${formatCents(t.ot_pay_cents ?? 0)} pay`,
                      `Vendor fee ${formatCents(t.vendor_cents)}`,
                      `Burden ${formatShare(t.burden_bp)} of pay`,
                      t.commission_bp ? `Commission ${formatShare(t.commission_bp)} of bill minus pay, to ${personName(ctx.team, t.commission_to) ?? "a former member"}` : "No commission",
                    ].join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-4 text-sm text-slate-500">No rates yet. Hours cannot be approved without them.</p>
          )}
          {ctx.write ? (
            <CrmForm key={latest?.id} action={setTerms} workspace={id} submit="Save rates" className="space-y-3 border-t border-slate-100 pt-4">
              {hidden}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="From" htmlFor="effective_from" hint="Approved hours keep their old rates.">
                  <Input id="effective_from" name="effective_from" type="date" defaultValue={latest ? "" : placement.start_date} />
                </Field>
                {money("bill", "Bill rate", latest?.bill_cents, "What the company pays you.")}
                {money("pay", "Pay rate", latest?.pay_cents, "What the worker gets.")}
                {money("ot_bill", "Overtime bill rate", latest?.ot_bill_cents, "Leave both empty if there is none.")}
                {money("ot_pay", "Overtime pay rate", latest?.ot_pay_cents)}
                {money("vendor", "Vendor fee", latest?.vendor_cents || null)}
                <Field label="Payroll burden, % of pay" htmlFor="burden">
                  <Input id="burden" name="burden" inputMode="decimal" defaultValue={latest?.burden_bp ? centsInput(latest.burden_bp) : ""} />
                </Field>
                <Field label="Commission, % of bill minus pay" htmlFor="commission">
                  <Input id="commission" name="commission" inputMode="decimal" defaultValue={latest?.commission_bp ? centsInput(latest.commission_bp) : ""} />
                </Field>
                <Field label="Commission goes to" htmlFor="commission_to">
                  <Select id="commission_to" name="commission_to" defaultValue={latest?.commission_to ?? ""}>
                    <TeamOptions team={ctx.team} none="Nobody" />
                  </Select>
                </Field>
              </div>
            </CrmForm>
          ) : null}
        </Card>
      )}
      <Card>
        <CardTitle>{fee ? "Placement fee" : "Hours"}</CardTitle>
        <EntryList ctx={ctx} entries={must(entriesRes)} empty={fee ? "No fee yet." : "No hours yet."} />
        {ctx.write && placement.status !== "cancelled" ? (
          fee ? (
            <CrmForm action={addFee} workspace={id} submit="Add fee" pendingText="Adding…" reset className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              {hidden}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Day" htmlFor="day">
                  <Input id="day" name="day" type="date" defaultValue={placement.start_date} />
                </Field>
                {money("amount", "Amount")}
                <Field label="Note" htmlFor="fee-note">
                  <Input id="fee-note" name="note" maxLength={500} placeholder="15% of salary" />
                </Field>
              </div>
            </CrmForm>
          ) : (
            <CrmForm action={addHours} workspace={id} submit="Add hours" pendingText="Adding…" reset className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              {hidden}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="First day" htmlFor="period_start">
                  <Input id="period_start" name="period_start" type="date" />
                </Field>
                <Field label="Last day" htmlFor="period_end">
                  <Input id="period_end" name="period_end" type="date" />
                </Field>
                <Field label="Regular hours" htmlFor="hours">
                  <Input id="hours" name="hours" inputMode="decimal" placeholder="40" />
                </Field>
                <Field label="Overtime hours" htmlFor="ot_hours">
                  <Input id="ot_hours" name="ot_hours" inputMode="decimal" />
                </Field>
                <Field label="Note" htmlFor="hours-note" className="sm:col-span-2">
                  <Input id="hours-note" name="note" maxLength={500} placeholder="Signed timesheet received by email" />
                </Field>
              </div>
            </CrmForm>
          )
        ) : null}
      </Card>
    </div>
  );
}
