import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CreatedNotice } from "@/components/created-notice";
import { TimeZoneSync } from "@/components/timezone-sync";
import { Logo } from "@/components/logo";
import { requireUser } from "@/lib/auth";
import { companiesEnabled, jobSearchEnabled } from "@/lib/env";
import { PhoneMenu, PhoneRow, SideNav } from "./_components/nav";
import { navEntries } from "./_components/nav-entries";
import { SearchBox } from "./_components/search-box";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireUser();
  const timeZone = await getTimeZone();
  const entries = navEntries({ jobSearch: jobSearchEnabled(), workspaces: companiesEnabled() });
  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-medium focus:text-indigo-700 focus:shadow-lg"
      >
        Skip to content
      </a>
      <TimeZoneSync current={timeZone} />
      <Suspense>
        <CreatedNotice />
      </Suspense>

      {/* A phone: this row stays in view. src/app/globals.css keeps what has the focus below it. */}
      <header data-sticky-top className="sticky top-0 z-30 flex min-h-14 items-center gap-1 border-b border-slate-200 bg-white px-2 md:hidden">
        <Link href="/app" className="mr-auto flex min-h-11 items-center rounded-md px-2">
          <Logo />
        </Link>
        <Link href="/app/search" className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
          <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4">
            <circle cx="9" cy="9" r="6" />
            <path d="m14 14 4 4" />
          </svg>
          Search
        </Link>
        <PhoneMenu entries={entries}>
          <div className="mt-2 border-t border-slate-200 px-3 pt-2">
            <p className="truncate text-sm text-slate-600">{user.email}</p>
            <form action="/auth/signout" method="post">
              <button className="min-h-11 text-sm font-medium text-slate-700 hover:text-slate-900">Log out</button>
            </form>
          </div>
        </PhoneMenu>
      </header>
      <PhoneRow entries={entries} />

      <aside className="hidden border-r border-slate-200 bg-white px-3 py-4 md:sticky md:top-0 md:block md:h-screen md:overflow-y-auto">
        <div className="mb-6 flex px-2">
          <Link href="/app">
            <Logo />
          </Link>
        </div>
        <SideNav entries={entries} />
        <div className="px-3 pt-8">
          <p className="truncate text-xs text-slate-500" title={user.email ?? ""}>
            {user.email}
          </p>
          <form action="/auth/signout" method="post" className="mt-2">
            <button className="text-sm text-slate-600 hover:text-slate-900">Log out</button>
          </form>
        </div>
      </aside>

      <div className="min-w-0">
        <SearchBox />
        <main id="content" tabIndex={-1} className="px-4 py-6 outline-none sm:px-8 sm:py-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
