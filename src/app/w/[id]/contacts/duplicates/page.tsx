import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { mergeContacts } from "../../_crm/actions";
import { crmPage, must } from "../../_crm/context";
import { CrmForm } from "../../_crm/form";

export const metadata: Metadata = { title: "Duplicates" };

type Pair = Record<`${"a" | "b"}_${"id" | "name"}`, string> & Record<`${"a" | "b"}_${"email" | "phone"}`, string | null> & { reason: string };

export default async function DuplicatesPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, ctx } = await crmPage((await params).id);
  const pairs = must(await supabase.rpc("duplicate_contacts", { ws: ctx.ws })) as Pair[];
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/w/${ctx.ws}/contacts`, label: "Contacts" }}
        title="Possible duplicates"
        description="Merging moves calls, notes and tasks to the contact you keep. Details that differ are added to its notes."
      />
      {pairs.length === 100 ? <p className="text-sm text-slate-600">Showing the first 100. More appear as you merge these.</p> : null}
      {pairs.length === 0 ? <EmptyState title="No duplicates found">No two contacts share an email, phone number or name.</EmptyState> : null}
      {pairs.map((p) => (
        <Card key={p.a_id + p.b_id}>
          <Badge tone="amber">{p.reason}</Badge>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {(["a", "b"] as const).map((side) => {
              const other = side === "a" ? "b" : "a";
              return (
                <div key={side} className="space-y-3 rounded-md p-3 ring-1 ring-slate-200">
                  <div className="text-sm">
                    <Link href={`/w/${ctx.ws}/contacts/${p[`${side}_id`]}`} className="font-medium hover:text-indigo-700">
                      {p[`${side}_name`]}
                    </Link>
                    <p className="break-words text-slate-600">{[p[`${side}_email`], p[`${side}_phone`]].filter(Boolean).join(" · ") || "No email or phone"}</p>
                  </div>
                  {ctx.write ? (
                    <CrmForm
                      action={mergeContacts}
                      workspace={ctx.ws}
                      submit="Keep this one"
                      variant="secondary"
                      pendingText="Merging…"
                      label={`Keep ${p[`${side}_name`]} and merge ${p[`${other}_name`]} into it`}
                      confirmText={`Merge ${p[`${other}_name`]} into ${p[`${side}_name`]}? This cannot be undone.`}
                    >
                      <input type="hidden" name="$keep" value={p[`${side}_id`]} />
                      <input type="hidden" name="$remove" value={p[`${other}_id`]} />
                    </CrmForm>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}
