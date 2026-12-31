import type { ReactNode } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Card, CardTitle, formatDate } from "@/components/ui";
import { formatPercent } from "@/lib/domain";
import { reachedStats, weeklyTrend, type Rate, type Week } from "@/lib/job-search";
import { loadProgress, loadWork, type Search } from "./search-data";

/** The numbers and weekly trend of the whole search, from discovery to offer. */
export async function SearchOverview({ supabase, search, now, timeZone }: { supabase: SupabaseClient; search: Search; now: Date; timeZone: string }) {
  const [events, work] = await Promise.all([loadProgress(supabase), loadWork(supabase, search, now, timeZone)]);
  const s = reachedStats(search.jobs, search.apps, events);
  const followUps = work.filter((w) => w.kind === "follow_up").length;
  const stats: { label: string; value: ReactNode; href?: string }[] = [
    { label: "Jobs discovered", value: s.discovered, href: "/app/jobs?status=all" },
    { label: "Qualified", value: s.qualified },
    { label: "Applications sent", value: s.sent, href: "/app/submissions?view=all&submitted=filled" },
    { label: "Waiting for you", value: s.waiting, href: "/app/today" },
    { label: "Replies", value: s.replies },
    { label: "Interviewing", value: s.interviewing, href: "/app/submissions?view=all&stage=in:interview" },
    { label: "Follow-ups due", value: followUps, href: "/app/today" },
    { label: "Sent → interview → offer", value: <><RateLine label="Interviews" rate={s.interviewRate} /><RateLine label="Offers" rate={s.offerRate} /></> },
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map((x) => (
          <div key={x.label} className="relative rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 has-[a:hover]:ring-indigo-300">
            <dt className="text-xs font-medium text-slate-500">
              {x.href ? (
                <Link href={x.href} className="after:absolute after:inset-0">
                  {x.label}
                </Link>
              ) : (
                x.label
              )}
            </dt>
            <dd className="mt-1 text-2xl font-semibold">{x.value}</dd>
          </div>
        ))}
      </dl>
      <Trend weeks={weeklyTrend(search.apps, events, now, timeZone)} />
    </>
  );
}

/** A share of the applications with a known result, and how many were left out. Missing answers are not failures. */
function RateLine({ label, rate }: { label: string; rate: Rate }) {
  const leftOut = [rate.waiting ? `${rate.waiting} waiting` : null, rate.unknown ? `${rate.unknown} without a known result` : null].filter(Boolean);
  return (
    <span className="mt-1 block text-xs font-normal text-slate-600">
      {label}: <span className="text-sm font-semibold text-slate-900">{rate.value === null ? "Not enough data" : formatPercent(rate.value)}</span>
      {leftOut.length ? <span className="block">{leftOut.join(", ")}, not counted</span> : null}
    </span>
  );
}

function Trend({ weeks }: { weeks: Week[] }) {
  const max = Math.max(1, ...weeks.flatMap((w) => [w.sent, w.interviews]));
  const bar = (n: number, color: string) => (
    <div className="flex items-center gap-2">
      {n > 0 ? <div aria-hidden className={`h-2.5 rounded-sm ${color}`} style={{ width: `${(n / max) * 80}%` }} /> : null}
      <span className="text-xs tabular-nums text-slate-700">{n}</span>
    </div>
  );
  return (
    <Card>
      <CardTitle>Last 8 weeks</CardTitle>
      <table className="w-full table-fixed text-left text-sm">
        <thead className="text-xs text-slate-500">
          <tr>
            <th scope="col" className="w-20 pb-2 font-medium">Week of</th>
            <th scope="col" className="pb-2 font-medium">Applications sent</th>
            <th scope="col" className="pb-2 font-medium">Interviews reached</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.start}>
              <th scope="row" className="py-1 text-xs font-normal text-slate-500">{formatDate(`${w.start}T00:00:00Z`, false, "UTC")}</th>
              <td className="py-1">{bar(w.sent, "bg-indigo-500")}</td>
              <td className="py-1">{bar(w.interviews, "bg-emerald-500")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-slate-500">Weeks start on Monday. Interviews count from when COSIT began recording stage changes, so earlier ones may be missing.</p>
    </Card>
  );
}
