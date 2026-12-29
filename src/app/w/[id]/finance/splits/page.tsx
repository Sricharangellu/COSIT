import type { Metadata } from "next";
import { Badge, Card, CardTitle, Details, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { BASIS_LABEL, COUNTED_LABEL, formatCents, formatShare, type Split } from "@/lib/finance";
import { financePage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";
import { approveAllocation, createAllocation, createSplit, decideSplit, endSplit } from "../../_finance/actions";
import { CancelForm } from "../../_finance/parts";

export const metadata: Metadata = { title: "Revenue splits" };

const STATUS = { draft: ["Draft", "amber"], approved: ["Approved", "green"], ended: ["Ended", "slate"], discarded: ["Discarded", "red"] } as const;

export default async function SplitsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx, placements, today, label } = await financePage((await params).id);
  const splits = must(
    await supabase
      .from("split_agreements")
      .select("*, split_shares(position, name, share_bp), allocations(id, through, base_cents, status, void_reason, created_at, allocation_lines(position, name, share_bp, amount_cents))")
      .eq("workspace_id", ctx.ws)
      .neq("status", "discarded")
      .order("created_at", { ascending: false })
      .order("position", { referencedTable: "split_shares" })
      .order("created_at", { referencedTable: "allocations", ascending: false })
      .limit(100)
      .returns<Split[]>(),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Revenue splits" description="Share revenue or margin under a signed agreement, such as 90/10. A split never replaces wages or payroll." />
      {ctx.write ? (
        <Details summary="Add an agreement" open={!splits.length}>
          <CrmForm action={createSplit} workspace={ctx.ws} submit="Save draft" reset className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="name">
                <Input id="name" name="name" maxLength={160} placeholder="Partner agreement 2026" />
              </Field>
              <Field label="Placements" htmlFor="placement_id">
                <Select id="placement_id" name="placement_id" defaultValue="">
                  <option value="">All placements</option>
                  {placements
                    .filter((p) => p.status !== "cancelled")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {label(p.id)}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="What is shared" htmlFor="basis">
                <Select id="basis" name="basis" defaultValue="margin">
                  {(["margin", "revenue"] as const).map((b) => (
                    <option key={b} value={b}>
                      {BASIS_LABEL[b]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="When it counts" htmlFor="counted_on">
                <Select id="counted_on" name="counted_on" defaultValue="collected">
                  {(["collected", "invoiced"] as const).map((c) => (
                    <option key={c} value={c}>
                      {COUNTED_LABEL[c]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="First day" htmlFor="effective_from">
                <Input id="effective_from" name="effective_from" type="date" defaultValue={today} />
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">Who gets what (must add up to 100%)</legend>
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="grid grid-cols-[1fr_6rem] gap-2">
                  <Input name="$party" aria-label={`Party ${n}`} placeholder={n === 1 ? "Your company" : n === 2 ? "Partner" : "Optional"} maxLength={160} />
                  <Input name="$share" aria-label={`Share ${n}, in percent`} placeholder={n === 1 ? "90" : n === 2 ? "10" : "%"} inputMode="decimal" />
                </div>
              ))}
            </fieldset>
            <Field label="Notes" htmlFor="notes" hint="Refund, termination and replacement terms.">
              <Textarea id="notes" name="notes" maxLength={2000} />
            </Field>
          </CrmForm>
        </Details>
      ) : null}
      {splits.map((s) => {
        const [text, tone] = STATUS[s.status];
        const hidden = <input type="hidden" name="$id" value={s.id} />;
        return (
          <Card key={s.id} className="space-y-4">
            <CardTitle action={<Badge tone={tone}>{text}</Badge>}>{s.name}</CardTitle>
            <div className="text-sm">
              <p>{s.split_shares.map((x) => `${x.name} ${formatShare(x.share_bp)}`).join(" · ")}</p>
              <p className="text-slate-500">
                {[s.placement_id ? label(s.placement_id) : "All placements", BASIS_LABEL[s.basis], COUNTED_LABEL[s.counted_on].toLowerCase(), `from ${formatDay(s.effective_from)}${s.effective_to ? ` to ${formatDay(s.effective_to)}` : ""}`].join(" · ")}
              </p>
              {s.notes ? <p className="mt-2 break-words whitespace-pre-wrap text-slate-700">{s.notes}</p> : null}
            </div>
            {ctx.write && s.status === "draft" ? (
              <div className="flex flex-wrap gap-2">
                {(["approve", "discard"] as const).map((a) => (
                  <CrmForm key={a} action={decideSplit} workspace={ctx.ws} submit={a === "approve" ? "Approve agreement" : "Discard"} variant={a === "approve" ? "primary" : "secondary"} confirmText={a === "approve" ? "Approve this agreement? It cannot be changed afterwards, only ended." : "Discard this draft?"}>
                    {hidden}
                    <input type="hidden" name="$action" value={a} />
                  </CrmForm>
                ))}
              </div>
            ) : null}
            {s.allocations.map((a) => (
              <div key={a.id} className="space-y-2 rounded-md bg-slate-50 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">
                    {formatCents(a.base_cents)} shared up to {formatDay(a.through)}
                  </p>
                  <Badge tone={a.status === "approved" ? "green" : a.status === "draft" ? "amber" : "red"}>{a.status === "approved" ? "Approved" : a.status === "draft" ? "Draft" : "Cancelled"}</Badge>
                </div>
                <ul>
                  {[...a.allocation_lines]
                    .sort((x, y) => x.position - y.position)
                    .map((l) => (
                      <li key={l.position} className="flex justify-between gap-3">
                        <span>
                          {l.name}, {formatShare(l.share_bp)}
                        </span>
                        <span className="tabular-nums">{formatCents(l.amount_cents)}</span>
                      </li>
                    ))}
                </ul>
                {a.void_reason ? <p className="text-slate-500">{a.void_reason}</p> : null}
                {ctx.write && a.status === "draft" ? (
                  <CrmForm action={approveAllocation} workspace={ctx.ws} submit="Approve amounts" variant="secondary">
                    <input type="hidden" name="$id" value={a.id} />
                  </CrmForm>
                ) : null}
                {ctx.write && a.status !== "void" ? <CancelForm ws={ctx.ws} what="allocation" id={a.id} name={`the split up to ${formatDay(a.through)}`} /> : null}
              </div>
            ))}
            {ctx.write && (s.status === "approved" || s.status === "ended") ? (
              <CrmForm action={createAllocation} workspace={ctx.ws} submit="Work out shares" variant="secondary" className="flex flex-wrap items-end gap-2">
                {hidden}
                <Field label="Share everything new up to" htmlFor={`through-${s.id}`}>
                  <Input id={`through-${s.id}`} name="through" type="date" defaultValue={today} />
                </Field>
              </CrmForm>
            ) : null}
            {ctx.write && s.status === "approved" ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-indigo-700">End this agreement</summary>
                <CrmForm action={endSplit} workspace={ctx.ws} submit="End agreement" variant="danger" className="mt-2 flex flex-wrap items-end gap-2">
                  {hidden}
                  <Field label="Last day" htmlFor={`last-${s.id}`}>
                    <Input id={`last-${s.id}`} name="last_day" type="date" defaultValue={today} />
                  </Field>
                </CrmForm>
              </details>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}
