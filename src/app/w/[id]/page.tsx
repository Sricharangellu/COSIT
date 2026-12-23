import Link from "next/link";
import { Badge, Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { formatDay, formatWhen, type CrmTask } from "@/lib/crm";
import { ACTIVITY_KIND_LABEL } from "@/lib/domain";
import { CHECKS } from "@/lib/recruiting";
import { dayKey, localToIso } from "@/lib/timezone";
import type { Activity } from "@/lib/types";
import { requireWorkspace } from "@/lib/workspace";
import { crmPage, must } from "./_crm/context";
import { TASK_COLUMNS, TaskList } from "./_crm/parts";

type Recent = Pick<Activity, "id" | "kind" | "summary" | "occurred_at"> & { contact: { id: string; full_name: string } | null; company: { id: string; name: string } | null };

type Expiring = { kind: string; expires_on: string; candidate: { id: string; contact: { full_name: string } } };
const none = { count: 0, error: null };

export default async function WorkspaceHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, workspace, ctx } = await crmPage(id);
  const { can } = await requireWorkspace(id);
  const now = new Date();
  const today = dayKey(now, ctx.timeZone);
  const endOfToday = localToIso(`${today}T23:59:59`, ctx.timeZone);
  const count = (table: string) => supabase.from(table).select("id", { count: "exact", head: true }).eq("workspace_id", id);

  const [contacts, companies, openTasks, due, dueContacts, recent] = await Promise.all([
    count("contacts"),
    count("companies"),
    count("tasks").is("completed_at", null),
    supabase
      .from("tasks")
      .select(TASK_COLUMNS)
      .eq("workspace_id", id)
      .is("completed_at", null)
      .lte("due_at", endOfToday)
      .or(`assignee_id.eq.${ctx.userId},assignee_id.is.null`)
      .order("due_at")
      .limit(10)
      .returns<CrmTask[]>(),
    supabase
      .from("contacts")
      .select("id, full_name, next_follow_up")
      .eq("workspace_id", id)
      .lte("next_follow_up", today)
      .or(`owner_id.eq.${ctx.userId},owner_id.is.null`)
      .order("next_follow_up")
      .limit(10),
    supabase
      .from("activities")
      .select("id, kind, summary, occurred_at, contact:contacts(id, full_name), company:companies(id, name)")
      .eq("workspace_id", id)
      .order("occurred_at", { ascending: false })
      .limit(8)
      .returns<Recent[]>(),
  ]);
  const recruiting = workspace.type === "organization" && can("recruiting.read");
  const soon = dayKey(new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), ctx.timeZone);
  const [candidates, jobs, interviews, expiring] = await Promise.all(
    recruiting
      ? ([
          count("candidates").eq("status", "active"),
          count("jobs").eq("status", "open"),
          count("interviews").eq("status", "scheduled").gte("starts_at", now.toISOString()),
          supabase
            .from("candidate_checks")
            .select("kind, expires_on, candidate:candidates!inner(id, status, contact:contacts!inner(full_name))")
            .eq("workspace_id", id)
            .eq("candidate.status", "active")
            .lte("expires_on", soon)
            .order("expires_on")
            .limit(10)
            .returns<Expiring[]>(),
        ] as const)
      : ([none, none, none, { data: [] as Expiring[], error: null }] as const),
  );
  for (const c of [contacts, companies, openTasks, candidates, jobs, interviews]) if (c.error) throw new Error("Could not load the workspace numbers");
  const base = `/w/${id}`;
  const followUps = must(dueContacts);

  return (
    <div className="space-y-6">
      <PageHeader
        title={workspace.name}
        description={workspace.type === "personal" ? "Only you can see this workspace." : "Shared with your team."}
        action={
          workspace.type === "organization" && can("members.manage") ? (
            <Link href={`${base}/team`} className={buttonClass.secondary}>
              Invite people
            </Link>
          ) : null
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Contacts", href: `${base}/contacts`, value: contacts.count },
          { label: "Companies", href: `${base}/companies`, value: companies.count },
          { label: "Open tasks", href: `${base}/tasks?show=all`, value: openTasks.count },
          ...(recruiting
            ? [
                { label: "Active candidates", href: `${base}/candidates`, value: candidates.count },
                { label: "Open jobs", href: `${base}/jobs`, value: jobs.count },
                { label: "Upcoming interviews", href: `${base}/interviews`, value: interviews.count },
              ]
            : []),
        ].map((s) => (
          <Link key={s.label} href={s.href} className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300">
            <p className="text-sm text-slate-500">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold">{s.value ?? 0}</p>
          </Link>
        ))}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle action={<Link href={`${base}/tasks`} className="text-sm text-indigo-600">All tasks</Link>}>Your tasks due</CardTitle>
          <TaskList ctx={ctx} tasks={must(due)} now={now} empty="Nothing is due today." />
        </Card>
        <Card>
          <CardTitle action={<Link href={`${base}/contacts?show=due`} className="text-sm text-indigo-600">All due</Link>}>People to follow up with</CardTitle>
          {followUps.length ? (
            <ul className="space-y-2 text-sm">
              {followUps.map((c) => (
                <li key={c.id} className="flex justify-between gap-3">
                  <Link href={`${base}/contacts/${c.id}`} className="truncate font-medium hover:text-indigo-700">
                    {c.full_name}
                  </Link>
                  <span className="shrink-0 text-slate-500">{formatDay(c.next_follow_up)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nobody is waiting. Set a follow-up date on a contact to be reminded here.</p>
          )}
        </Card>
      </div>
      {must(expiring).length ? (
        <Card>
          <CardTitle>Candidate checks to renew</CardTitle>
          <ul className="space-y-2 text-sm">
            {must(expiring).map((e) => (
              <li key={e.candidate.id + e.kind} className="flex justify-between gap-3">
                <Link href={`${base}/candidates/${e.candidate.id}`} className="truncate font-medium hover:text-indigo-700">
                  {e.candidate.contact.full_name}: {CHECKS.find((c) => c.kind === e.kind)?.label}
                </Link>
                <span className={`shrink-0 ${e.expires_on < today ? "text-red-700" : "text-slate-500"}`}>
                  {e.expires_on < today ? "Expired" : "Until"} {formatDay(e.expires_on)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <CardTitle>Recent activity</CardTitle>
        {must(recent).length ? (
          <ul className="space-y-3 text-sm">
            {must(recent).map((a) => (
              <li key={a.id} className="flex items-start gap-3">
                <Badge tone={a.kind === "note" ? "slate" : "blue"}>{ACTIVITY_KIND_LABEL[a.kind]}</Badge>
                <div className="min-w-0">
                  <p className="truncate">{a.summary}</p>
                  <p className="text-xs text-slate-500">
                    {a.contact ? (
                      <Link href={`${base}/contacts/${a.contact.id}`} className="hover:text-indigo-700">
                        {a.contact.full_name} ·{" "}
                      </Link>
                    ) : a.company ? (
                      <Link href={`${base}/companies/${a.company.id}`} className="hover:text-indigo-700">
                        {a.company.name} ·{" "}
                      </Link>
                    ) : null}
                    {formatWhen(a.occurred_at, ctx.timeZone)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Calls, emails and notes you log appear here.</p>
        )}
      </Card>
    </div>
  );
}
