import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelInvitation, inviteMember, removeMember, setMemberRole } from "@/app/workspace-actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardTitle, Field, Input, PageHeader, Select, formatDate } from "@/components/ui";
import { requireWorkspace } from "@/lib/workspace";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Team" };

type Member = { user_id: string; full_name: string | null; email: string; role: string; joined_at: string };
type Role = { key: string; name: string; description: string };
type Invitation = { id: string; email: string; role: string; expires_at: string };

export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, user, workspace, can } = await requireWorkspace((await params).id);
  if (workspace.type !== "organization") notFound();
  const manage = can("members.manage");
  const [team, roleList, open] = await Promise.all([
    supabase.rpc("workspace_team", { ws: workspace.id }),
    supabase.from("roles").select("key, name, description").order("sort"),
    supabase
      .from("invitations")
      .select("id, email, role, expires_at")
      .eq("workspace_id", workspace.id)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  ]);
  const failed = team.error ?? roleList.error ?? open.error;
  if (failed) throw new Error(`Could not load the team: ${failed.message}`);
  const members = team.data as Member[];
  const roles = roleList.data as Role[];
  const invitations = open.data as Invitation[];

  // What the database allows: only owners choose admins and owners. This just hides choices it would refuse.
  const owner = workspace.role === "owner";
  const elevated = (role: string) => role === "owner" || role === "admin";
  const assignable = roles.filter((r) => owner || !elevated(r.key));
  const roleName = (key: string) => roles.find((r) => r.key === key)?.name ?? key;

  return (
    <div className="space-y-6">
      <PageHeader title="Team" description={`People in ${workspace.name}`} />
      <Card>
        <CardTitle>Members</CardTitle>
        <ul className="divide-y divide-slate-100">
          {members.map((m) => {
            const me = m.user_id === user.id;
            const editable = manage && (owner || !elevated(m.role));
            const ids = (
              <>
                <input type="hidden" name="$workspace" value={workspace.id} />
                <input type="hidden" name="$user" value={m.user_id} />
              </>
            );
            return (
              <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {m.full_name || m.email}
                    {me ? " (you)" : ""}
                  </p>
                  <p className="truncate text-sm text-slate-500">{m.email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {editable ? (
                    <ActionForm action={setMemberRole} className="flex flex-wrap items-center gap-2" resetOnSuccess={false}>
                      {ids}
                      <div className="w-32">
                        <Select key={m.role} name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`}>
                          {assignable.map((r) => (
                            <option key={r.key} value={r.key}>
                              {r.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <SubmitButton variant="secondary">Save role</SubmitButton>
                    </ActionForm>
                  ) : (
                    <span className="text-sm text-slate-600">{roleName(m.role)}</span>
                  )}
                  {me || editable ? (
                    <details className="relative">
                      <summary className="cursor-pointer list-none text-sm text-red-700" aria-label={me ? "Leave workspace" : `Remove ${m.email}`}>
                        {me ? "Leave" : "Remove"}
                      </summary>
                      <ActionForm action={removeMember} className="mt-2 max-w-64">
                        {ids}
                        <p className="mb-2 text-sm text-slate-600">
                          {me ? "You will lose access to this workspace." : "They lose access right away. Their work stays here."}
                        </p>
                        <SubmitButton variant="danger" pendingText="Working…">
                          {me ? "Leave workspace" : "Remove person"}
                        </SubmitButton>
                      </ActionForm>
                    </details>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {manage ? (
        <Card>
          <CardTitle>Invite someone</CardTitle>
          <InviteForm action={inviteMember}>
            <input type="hidden" name="$workspace" value={workspace.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" htmlFor="email">
                <Input id="email" name="email" type="email" required />
              </Field>
              <Field label="Role" htmlFor="role">
                <Select id="role" name="role" defaultValue="member">
                  {assignable
                    .filter((r) => r.key !== "owner")
                    .map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.name}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
          </InviteForm>
        </Card>
      ) : null}

      {invitations.length ? (
        <Card>
          <CardTitle>Open invitations</CardTitle>
          <ul className="divide-y divide-slate-100">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>
                  {i.email} · {roleName(i.role)} · expires {formatDate(i.expires_at)}
                </span>
                {owner || i.role !== "admin" ? (
                  <ActionForm action={cancelInvitation}>
                    <input type="hidden" name="$invitation" value={i.id} />
                    <SubmitButton variant="danger" pendingText="Cancelling…">
                      Cancel invitation
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardTitle>What each role can do</CardTitle>
        <dl className="space-y-2 text-sm">
          {roles.map((r) => (
            <div key={r.key}>
              <dt className="inline font-medium">{r.name}: </dt>
              <dd className="inline text-slate-600">{r.description}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
