import { Badge, Field, Input } from "@/components/ui";
import { formatDay } from "@/lib/crm";
import { formatCents, type WorkEntry } from "@/lib/finance";
import { CrmForm } from "../_crm/form";
import type { PageContext } from "../_crm/parts";
import { approveEntry, cancelRecord } from "./actions";

/** Cancels a record with a reason. The record stays visible. */
export function CancelForm({ ws, what, id, name }: { ws: string; what: "entry" | "invoice" | "expense" | "allocation"; id: string; name: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-red-700">
        Cancel<span className="sr-only"> {name}</span>
      </summary>
      <CrmForm action={cancelRecord} workspace={ws} submit="Confirm" pendingText="Cancelling…" variant="danger" label={`Confirm cancelling ${name}`} className="mt-2 flex flex-wrap items-end gap-2">
        <input type="hidden" name="$what" value={what} />
        <input type="hidden" name="$id" value={id} />
        <Field label="Reason" htmlFor={`reason-${id}`}>
          <Input id={`reason-${id}`} name="reason" maxLength={500} />
        </Field>
      </CrmForm>
    </details>
  );
}

export const entryPeriod = (e: WorkEntry) => (e.kind === "fee" ? `Fee on ${formatDay(e.period_end)}` : `${formatDay(e.period_start)} to ${formatDay(e.period_end)}`);
export const entryAmount = (e: WorkEntry) => (e.kind === "fee" ? formatCents(e.fee_cents ?? 0) : `${e.hours} h${e.ot_hours > 0 ? ` + ${e.ot_hours} h overtime` : ""}`);

export function EntryList({ ctx, entries, label, empty }: { ctx: PageContext; entries: WorkEntry[]; label?: (placementId: string) => string; empty: string }) {
  if (!entries.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-medium">{label ? label(e.placement_id) : entryPeriod(e)}</p>
            <p className="text-xs break-words text-slate-500">
              {[label ? entryPeriod(e) : null, entryAmount(e), e.status === "approved" ? `billed ${formatCents(e.bill_cents ?? 0)}, pay ${formatCents(e.pay_cents ?? 0)}` : null, e.note, e.void_reason].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Badge tone={e.status === "void" ? "red" : e.invoice_id ? "green" : e.status === "approved" ? "blue" : "amber"}>
            {e.status === "void" ? "Cancelled" : e.invoice_id ? "Invoiced" : e.status === "approved" ? "Approved" : "Needs approval"}
          </Badge>
          {ctx.write && e.status === "entered" ? (
            <CrmForm action={approveEntry} workspace={ctx.ws} submit="Approve" pendingText="Approving…" variant="secondary" label={`Approve ${entryPeriod(e)}`}>
              <input type="hidden" name="$id" value={e.id} />
            </CrmForm>
          ) : null}
          {ctx.write && e.status !== "void" && !e.invoice_id ? <CancelForm ws={ctx.ws} what="entry" id={e.id} name={entryPeriod(e)} /> : null}
        </li>
      ))}
    </ul>
  );
}
