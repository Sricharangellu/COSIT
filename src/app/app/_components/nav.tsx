"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

/** `short` is shown on a phone, so that the whole menu fits in few rows. */
type Item = { href: string; label: string; short?: string };
const items: Item[] = [
  { href: "/app", label: "Dashboard" },
  { href: "/app/today", label: "Today" },
  { href: "/app/pipeline", label: "Pipeline" },
  { href: "/app/jobs", label: "Jobs" },
  { href: "/app/resumes", label: "Resumes" },
  { href: "/app/companies", label: "Vendors & companies", short: "Companies" },
  { href: "/app/contacts", label: "Contacts" },
  { href: "/app/tasks", label: "Tasks" },
  { href: "/app/settings", label: "Profile" },
];
const workspaces: Item = { href: "/workspaces", label: "Workspaces" };

export function Nav({ showWorkspaces, showJobSearch }: { showWorkspaces: boolean; showJobSearch: boolean }) {
  const pathname = usePathname();
  const shown = items.filter((i) => showJobSearch || (i.href !== "/app/today" && i.href !== "/app/resumes"));
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-1 md:flex-col md:flex-nowrap">
      {(showWorkspaces ? [...shown, workspaces] : shown).map((item) => {
        const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap md:px-3",
              active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            {item.short ? (
              <>
                <span className="md:hidden">{item.short}</span>
                <span className="hidden md:inline">{item.label}</span>
              </>
            ) : (
              item.label
            )}
          </Link>
        );
      })}
    </nav>
  );
}
