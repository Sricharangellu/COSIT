"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { isCurrent, type NavEntry } from "./nav-entries";

function Entry({ entry, name, onClick, className }: { entry: NavEntry; name?: string; onClick?: () => void; className?: string }) {
  const current = isCurrent(entry.href, usePathname());
  return (
    <Link
      href={entry.href}
      onClick={onClick}
      aria-current={current ? "page" : undefined}
      className={cn(
        "rounded-md text-sm whitespace-nowrap",
        current ? "bg-indigo-50 font-semibold text-indigo-700" : "font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        className,
      )}
    >
      {name ?? entry.label}
    </Link>
  );
}

/** The list at the side, from 768 px. */
export function SideNav({ entries }: { entries: NavEntry[] }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {entries.map((e) => <Entry key={e.href} entry={e} className="px-3 py-2" />)}
    </nav>
  );
}

/** The entries that a phone always shows. */
export function PhoneRow({ entries }: { entries: NavEntry[] }) {
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-x-1 border-b border-slate-200 bg-white px-2 py-1 md:hidden">
      {entries.map((e) => e.phone && <Entry key={e.href} entry={e} name={e.phone} className="flex min-h-11 items-center px-2" />)}
    </nav>
  );
}

/** Everything else on a phone. A plain <details>, so that it opens before the scripts are there. `children` come below the entries. */
export function PhoneMenu({ entries, children }: { entries: NavEntry[]; children: ReactNode }) {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const others = entries.filter((e) => !e.phone);
  const here = others.find((e) => isCurrent(e.href, path));

  const close = (focus: boolean) => {
    if (!menu.current?.open) return;
    menu.current.open = false;
    if (focus) menu.current.querySelector("summary")?.focus();
  };
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  return (
    <details
      ref={menu}
      onKeyDown={(e) => e.key === "Escape" && close(true)}
      // Nobody may move on below the open menu, where they cannot see what they are at.
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && close(false)}
      className="group max-w-fit min-w-0 flex-[1_1_4rem]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md px-2 text-sm font-medium text-slate-700 select-none group-open:bg-slate-100 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
        <span className="truncate">{here ? `Menu: ${here.label}` : "Menu"}</span>
      </summary>
      <div className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white p-2 shadow-lg">
        <nav aria-label="More pages" className="flex flex-col">
          {others.map((e) => <Entry key={e.href} entry={e} onClick={() => close(true)} className="flex min-h-11 items-center px-3" />)}
        </nav>
        {children}
      </div>
    </details>
  );
}
