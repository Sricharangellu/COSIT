import Link from "next/link";
import type { Metadata } from "next";
import { Card, PageHeader, cn } from "@/components/ui";
import { SUBMISSION_STATUSES, SUBMISSION_STATUS_LABEL } from "@/lib/domain";
import type { OrgSubmission } from "@/lib/recruiting";
import { must, recruitingPage } from "../_crm/context";
import { Pages } from "../_crm/parts";
import { SUBMISSION_COLUMNS, SubmissionList } from "../_recruiting/parts";

export const metadata: Metadata = { title: "Submissions" };

const SIZE = 50;
const IN_PROGRESS = ["prospect", "submitted", "screening", "interviewing", "offer"] as const;

export default async function SubmissionsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stage?: string; page?: string }> }) {
  const { supabase, ctx } = await recruitingPage((await params).id);
  const search = await searchParams;
  const base = `/w/${ctx.ws}/submissions`;
  const page = Math.min(Math.max(1, Math.trunc(Number(search.page)) || 1), 10_000);
  const stage = SUBMISSION_STATUSES.find((s) => s === search.stage);
  const [res, ...counts] = await Promise.all([
    supabase
      .from("submissions")
      .select(SUBMISSION_COLUMNS, { count: "exact" })
      .eq("workspace_id", ctx.ws)
      .in("status", stage ? [stage] : IN_PROGRESS)
      .order("updated_at", { ascending: false })
      .order("id")
      .range((page - 1) * SIZE, page * SIZE - 1),
    ...SUBMISSION_STATUSES.map((s) => supabase.from("submissions").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.ws).eq("status", s)),
  ]);
  if (counts.some((c) => c.error)) throw new Error("Could not load the stages");
  const past = res.error?.code === "PGRST103"; // a page after the last one
  const submissions = (past ? [] : must(res)) as unknown as OrgSubmission[];
  const tabs = [{ label: "In progress", href: base, active: !stage }, ...SUBMISSION_STATUSES.map((s, i) => ({ label: `${SUBMISSION_STATUS_LABEL[s]} ${counts[i]?.count ?? 0}`, href: `${base}?stage=${s}`, active: stage === s }))];

  return (
    <div className="space-y-6">
      <PageHeader title="Submissions" description="Everyone you put forward, from first idea to accepted." />
      <nav aria-label="Stages" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={cn("rounded-full px-3 py-1 text-sm ring-1 ring-inset", t.active ? "bg-indigo-50 text-indigo-700 ring-indigo-200" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <Card>
        <SubmissionList ws={ctx.ws} submissions={submissions} show="both" empty="Nothing here. Open a job or a candidate to start a submission." />
      </Card>
      <Pages page={page} size={SIZE} total={res.count ?? 0} href={(n) => `${base}?${new URLSearchParams({ ...(stage ? { stage } : {}), page: String(n) })}`} />
    </div>
  );
}
