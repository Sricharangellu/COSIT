import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { TimeZoneSync } from "@/components/timezone-sync";
import { getTimeZone } from "@/lib/request-timezone";
import { listWorkspaces, requireWorkspace } from "@/lib/workspace";
import { Nav } from "./nav";
import { WorkspaceSwitcher } from "./switcher";

export default async function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { workspace, user, can } = await requireWorkspace((await params).id);
  const [workspaces, timeZone] = await Promise.all([listWorkspaces(), getTimeZone()]);
  const base = `/w/${workspace.id}`;
  const items = [
    { href: base, label: "Home" },
    { href: `${base}/contacts`, label: "Contacts" },
    { href: `${base}/companies`, label: "Companies" },
    ...(workspace.type === "organization" && can("recruiting.read")
      ? [
          { href: `${base}/candidates`, label: "Candidates" },
          { href: `${base}/jobs`, label: "Jobs" },
          { href: `${base}/submissions`, label: "Submissions" },
          { href: `${base}/interviews`, label: "Interviews" },
          { href: `${base}/placements`, label: "Placements" },
        ]
      : []),
    ...(workspace.type === "organization" && can("finance.read") ? [{ href: `${base}/finance`, label: "Finance" }] : []),
    { href: `${base}/tasks`, label: "Tasks" },
    ...(workspace.type === "organization" ? [{ href: `${base}/team`, label: "Team" }] : []),
    { href: `${base}/settings`, label: "Settings" },
    { href: "/app", label: "My job search" },
  ];
  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr] print:block">
      <TimeZoneSync current={timeZone} />
      <aside className="border-b border-slate-200 bg-white px-3 py-4 md:sticky md:top-0 md:h-screen md:border-r md:border-b-0 print:hidden">
        <div className="mb-4 px-2">
          <Link href={base}>
            <Logo />
          </Link>
        </div>
        <WorkspaceSwitcher current={workspace.id} workspaces={workspaces} />
        <Nav items={items} />
        <div className="mt-4 flex items-center justify-between gap-3 px-3 md:mt-8 md:block">
          <p className="truncate text-xs text-slate-500" title={user.email}>
            {user.email}
          </p>
          <form action="/auth/signout" method="post" className="md:mt-2">
            <button className="text-sm whitespace-nowrap text-slate-600 hover:text-slate-900">Log out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
