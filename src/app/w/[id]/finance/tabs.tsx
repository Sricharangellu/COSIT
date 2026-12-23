"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const TABS = [["", "Overview"], ["/hours", "Hours and rates"], ["/invoices", "Invoices"], ["/commissions", "Commissions"], ["/splits", "Splits"], ["/expenses", "Expenses"]] as const;

export function Tabs({ base }: { base: string }) {
  const path = usePathname().slice(base.length);
  return (
    <nav aria-label="Finance" className="mb-6 flex flex-wrap gap-2 print:hidden">
      {TABS.map(([href, label]) => {
        const active = href ? path.startsWith(href) || (href === "/hours" && path.startsWith("/placements")) : !path;
        return (
          <Link
            key={href}
            href={base + href}
            aria-current={active ? "page" : undefined}
            className={cn("rounded-full px-3 py-1 text-sm ring-1 ring-inset", active ? "bg-indigo-50 text-indigo-700 ring-indigo-200" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
