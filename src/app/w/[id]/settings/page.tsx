import type { Metadata } from "next";
import { renameWorkspace } from "@/app/workspace-actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Field, Input, PageHeader, formatDate } from "@/components/ui";
import { SUBMISSION_STATUS_LABEL, type SubmissionStatus } from "@/lib/domain";
import { invoiceNo } from "@/lib/finance";
import { CHECKS } from "@/lib/recruiting";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Settings" };

type Entry = { id: number; actor_id: string | null; action: string; details: Record<string, string>; at: string };

const stage = (s?: string) => SUBMISSION_STATUS_LABEL[s as SubmissionStatus] ?? s;

const describe: Record<string, (d: Record<string, string>) => string> = {
  "workspace.created": () => "created the workspace",
  "workspace.renamed": (d) => `renamed the workspace from ${d.from} to ${d.to}`,
  "member.invited": (d) => `invited ${d.email} as ${d.role}`,
  "invitation.cancelled": (d) => `cancelled the invitation for ${d.email}`,
  "member.joined": (d) => `joined as ${d.role}`,
  "member.role_changed": (d) => `changed ${d.email} from ${d.from} to ${d.to}`,
  "member.removed": (d) => `removed ${d.email}`,
  "member.left": () => "left the workspace",
  "contact.merged": (d) => `merged the contact ${d.from} into ${d.to}`,
  "contact.deleted": (d) => `deleted the contact ${d.name}`,
  "company.deleted": (d) => `deleted the company ${d.name}`,
  "candidate.checked": (d) =>
    `${d.result === "verified" ? "verified" : d.result === "needed" ? "reopened" : "marked as not required"}: ${CHECKS.find((c) => c.kind === d.check)?.label ?? d.check}, for ${d.name}`,
  "candidate.approved": (d) => `approved the candidate ${d.name}`,
  "candidate.approval_withdrawn": (d) => `withdrew the approval of ${d.name}`,
  "candidate.deleted": (d) => `deleted the candidate ${d.name}`,
  "submission.checked": (d) => `updated the checks of ${d.name} for ${d.job}`,
  "submission.moved": (d) => `moved ${d.name} for ${d.job} from ${stage(d.from)} to ${stage(d.to)}`,
  "submission.rate_changed": (d) => `changed the rate of ${d.name} for ${d.job} from ${d.from ?? "none"} to ${d.to ?? "none"}`,
  "offer.open": (d) => `added an offer of ${d.rate} (${d.unit}) for ${d.name}, ${d.job}`,
  "offer.accepted": (d) => `marked the offer to ${d.name} for ${d.job} as accepted`,
  "offer.declined": (d) => `marked the offer to ${d.name} for ${d.job} as declined`,
  "offer.withdrawn": (d) => `marked the offer to ${d.name} for ${d.job} as withdrawn`,
  "finance.rates_set": (d) => `set the rates of ${d.name}, ${d.job} from ${d.from}: bill ${d.bill}, pay ${d.pay}`,
  "finance.entry_approved": (d) => `approved ${d.amount} for ${d.name}, ${d.job} until ${d.until}`,
  "finance.entry_cancelled": (d) => `cancelled hours or a fee of ${d.name}, ${d.job} until ${d.until}: ${d.reason}`,
  "finance.invoice_created": (d) => `created invoice ${invoiceNo(Number(d.number))} to ${d.company} for ${d.amount}`,
  "finance.invoice_cancelled": (d) => `cancelled invoice ${invoiceNo(Number(d.number))}: ${d.reason}`,
  "finance.payment": (d) => `recorded a payment of ${d.amount} on ${invoiceNo(Number(d.number))}`,
  "finance.refund": (d) => `recorded a refund of ${d.amount} on ${invoiceNo(Number(d.number))}`,
  "finance.commission_paid": (d) => `marked the commission of ${d.amount} for ${d.name}, ${d.job} as paid`,
  "finance.commission_reopened": (d) => `marked the commission of ${d.amount} for ${d.name}, ${d.job} as not paid`,
  "finance.expense_added": (d) => `added an expense of ${d.amount} (${d.category})`,
  "finance.expense_cancelled": (d) => `cancelled an expense of ${d.amount} (${d.category}): ${d.reason}`,
  "finance.split_approve": (d) => `approved the split agreement ${d.name}`,
  "finance.split_discard": (d) => `discarded the split agreement ${d.name}`,
  "finance.split_end": (d) => `ended the split agreement ${d.name}`,
  "finance.allocation_approved": (d) => `approved sharing ${d.amount} under ${d.name}`,
  "finance.allocation_cancelled": (d) => `cancelled sharing ${d.amount} under ${d.name}: ${d.reason}`,
  "placement.created": (d) => `placed ${d.name} in ${d.job}, starting ${d.start}`,
  "placement.ended": (d) => `ended the placement of ${d.name} in ${d.job}: ${d.reason}`,
  "placement.cancelled": (d) => `cancelled the placement of ${d.name} in ${d.job}: ${d.reason}`,
};

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, workspace, can } = await requireWorkspace((await params).id);
  const audit = can("audit.read");
  const [log, team] = await Promise.all([
    audit
      ? supabase.from("audit_logs").select("id, actor_id, action, details, at").eq("workspace_id", workspace.id).order("id", { ascending: false }).limit(50)
      : { data: [], error: null },
    supabase.rpc("workspace_team", { ws: workspace.id }),
  ]);
  const failed = log.error ?? team.error;
  if (failed) throw new Error(`Could not load settings: ${failed.message}`);
  const names = new Map((team.data as { user_id: string; full_name: string | null; email: string }[]).map((m) => [m.user_id, m.full_name || m.email]));
  const entries = log.data as Entry[];

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description={workspace.name} />
      <Card>
        <CardTitle>Workspace name</CardTitle>
        {can("workspace.manage") ? (
          <ActionForm action={renameWorkspace} className="space-y-4" resetOnSuccess={false}>
            <input type="hidden" name="$workspace" value={workspace.id} />
            <Field label="Name" htmlFor="name">
              <Input key={workspace.name} id="name" name="name" defaultValue={workspace.name} maxLength={120} required />
            </Field>
            <SubmitButton>Save name</SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-600">{workspace.name}. An owner or admin can change it.</p>
        )}
      </Card>
      {audit ? (
        <Card>
          <CardTitle>Recent changes</CardTitle>
          <ul className="space-y-2 text-sm">
            {entries.map((e) => (
              <li key={e.id}>
                <span className="font-medium">{names.get(e.actor_id ?? "") ?? "Former member"}</span>{" "}
                {describe[e.action]?.(e.details) ?? e.action}{" "}
                <span className="text-slate-500">· {formatDate(e.at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
