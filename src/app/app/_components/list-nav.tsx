"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { Select, buttonClass, cn } from "@/components/ui";
import type { ListPage } from "@/lib/filters";

// What the parts of a list share: they change the address, and until the new rows are there the old ones stay.

export const COUNT_ID = "list-count";
export const FILTER_BUTTON_ID = "filter-button";

type Go = (href: string, options?: { replace?: boolean; focus?: string }) => void;
const ListContext = createContext<{ pending: boolean; go: Go; open: boolean; setOpen: (open: boolean) => void }>({ pending: false, go: () => {}, open: false, setOpen: () => {} });
export const useList = () => useContext(ListContext);

const lastKey = (page: ListPage) => `cosit:last-list:${page}`;
/** Where the person last was in a list, in this tab, for the way back from a record. Null when it was never open. */
export function lastList(page: ListPage): string | null {
  try {
    return sessionStorage.getItem(lastKey(page));
  } catch {
    return null; // storage is switched off
  }
}

/** Around everything on the page. `page` and `address` (the part after "?") are remembered for the way back. */
export function ListFrame({ page, address, children }: { page: ListPage; address: string; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const next = useRef<string | null>(null);
  const go: Go = (href, { replace, focus } = {}) => {
    next.current = focus ?? null;
    start(() => router[replace ? "replace" : "push"](href, { scroll: false }));
  };
  // Once the new rows are there: what had the focus may be gone.
  useEffect(() => {
    if (pending || !next.current) return;
    document.getElementById(next.current)?.focus();
    next.current = null;
  }, [pending]);
  useEffect(() => {
    try {
      sessionStorage.setItem(lastKey(page), `${path}?${address}`);
    } catch {
      // Without storage the way back opens the list as usual.
    }
  }, [page, path, address]);
  return <ListContext value={{ pending, go, open, setOpen }}>{children}</ListContext>;
}

/** A link within the list. Keeps the rows until the new ones are there. */
export function ListLink({ focus = COUNT_ID, href, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string; focus?: string }) {
  const { go } = useList();
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onNavigate={(e) => {
        e.preventDefault();
        go(href, { focus });
      }}
    />
  );
}

/** How many there are. Announced when it changes, and where the focus goes after filtering. */
export function ListCount({ children }: { children: ReactNode }) {
  const { pending } = useList();
  return (
    <p id={COUNT_ID} tabIndex={-1} role="status" className="rounded-sm text-sm text-slate-600 focus:outline-2 focus:outline-offset-4 focus:outline-indigo-600">
      {children}
      {pending ? " · Loading…" : null}
    </p>
  );
}

export function ListRows({ children }: { children: ReactNode }) {
  const { pending } = useList();
  return (
    <div aria-busy={pending} className={cn("transition-opacity", pending && "opacity-60")}>
      {children}
    </div>
  );
}

/** Sorting without headings, for phones and for lists of cards. `hrefs`: where each choice leads. */
export function SortSelect({ options, value, hrefs, className }: { options: { value: string; label: string }[]; value: string; hrefs: Record<string, string>; className?: string }) {
  const { go } = useList();
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <label htmlFor="sort-by" className="shrink-0 text-sm text-slate-600">
        Sort by
      </label>
      <Select id="sort-by" value={value} onChange={(e) => go(hrefs[e.target.value]!)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** "1 to 50 of 214", and the pages before and after. */
export function ListPages({ page, size, total, previous, next }: { page: number; size: number; total: number; previous: string; next: string }) {
  if (total <= size) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-slate-600">
      {page > 1 ? <ListLink href={previous} className={buttonClass.secondary}>Previous</ListLink> : <span />}
      <span>
        {from.toLocaleString("en-US")} to {to.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
      </span>
      {to < total ? <ListLink href={next} className={buttonClass.secondary}>Next</ListLink> : <span />}
    </nav>
  );
}

/** The two ways to look at submissions, with the same filters, sorting and view. */
export function LayoutSwitch({ at, address }: { at: "table" | "board"; address: string }) {
  const link = (to: "table" | "board", path: string, label: ReactNode) => (
    <Link
      href={`${path}?${address}`}
      prefetch={false}
      aria-current={at === to ? "page" : undefined}
      className={cn("rounded px-3 py-1.5 text-sm font-medium", at === to ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100")}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Layout" className="flex shrink-0 gap-0.5 rounded-md bg-white p-0.5 ring-1 ring-slate-300 ring-inset">
      {link("table", "/app/submissions", <><span className="md:hidden">List</span><span className="hidden md:inline">Table</span></>)}
      {link("board", "/app/pipeline", "Board")}
    </nav>
  );
}

/** Downloads a file and says when that did not work. Without scripts it is an ordinary link. */
export function ExportLink({ href, label = "Export CSV", className }: { href: string; label?: string; className?: string }) {
  const [state, setState] = useState<"ready" | "busy" | string>("ready");
  const busy = state === "busy";
  const download = async () => {
    setState("busy");
    const failed = "The export did not work. No file was saved. Try again.";
    try {
      const answer = await fetch(href, { cache: "no-store" });
      // Signed out: the answer is the login page.
      if (!answer.ok || !answer.headers.get("content-type")?.startsWith("text/csv")) {
        setState(answer.headers.get("content-type")?.startsWith("text/plain") ? await answer.text() : failed);
        return;
      }
      const name = /filename="([^"]+)"/.exec(answer.headers.get("content-disposition") ?? "")?.[1] ?? "cosit.csv";
      const url = URL.createObjectURL(await answer.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState("ready");
    } catch {
      setState(failed);
    }
  };
  return (
    <>
      <a
        href={href}
        aria-disabled={busy || undefined}
        onClick={(e) => {
          e.preventDefault();
          if (!busy) void download();
        }}
        className={cn(buttonClass.secondary, busy && "opacity-60", className)}
      >
        {busy ? "Preparing…" : label}
      </a>
      {state !== "ready" && !busy ? (
        <span role="alert" className="text-sm text-red-700">
          {state}
        </span>
      ) : null}
    </>
  );
}
