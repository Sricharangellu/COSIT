import { getTimeZone } from "@/lib/request-timezone";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CreatedNotice } from "@/components/created-notice";
import { TimeZoneSync } from "@/components/timezone-sync";
import { Logo } from "@/components/logo";
import { requireUser } from "@/lib/auth";
import { companiesEnabled, jobSearchEnabled } from "@/lib/env";
import { Nav } from "./_components/nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireUser();
  const timeZone = await getTimeZone();
  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <TimeZoneSync current={timeZone} />
      <Suspense>
        <CreatedNotice />
      </Suspense>
      <aside className="border-b border-slate-200 bg-white px-3 py-4 md:sticky md:top-0 md:h-screen md:border-r md:border-b-0">
        <div className="mb-2 flex items-center justify-between px-2 md:mb-6">
          <Link href="/app">
            <Logo />
          </Link>
          <form action="/auth/signout" method="post" className="md:hidden">
            <button className="text-sm text-slate-500 hover:text-slate-900">Log out</button>
          </form>
        </div>
        <Nav showWorkspaces={companiesEnabled()} showJobSearch={jobSearchEnabled()} />
        <div className="mt-auto hidden px-3 pt-8 md:block">
          <p className="truncate text-xs text-slate-500" title={user.email ?? ""}>
            {user.email}
          </p>
          <form action="/auth/signout" method="post" className="mt-2">
            <button className="text-sm text-slate-600 hover:text-slate-900">Log out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
