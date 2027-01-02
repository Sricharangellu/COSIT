import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listHref, parseList } from "@/lib/filters";
import type { InterviewKind } from "@/lib/interviews";
import { JOB_LIST_PLAIN, OVER, SUBMISSION_LIST } from "@/lib/list-defs";
import { startOfDay } from "@/lib/filter-query";
import { must } from "@/lib/query";
import { dayKey } from "@/lib/timezone";
import { STAGES, type Stage } from "@/lib/stages";
import type { SubmissionListRow } from "@/lib/types";
import { READY_VIEWS } from "@/lib/views";
import { countList } from "./list-data";

const SUBMISSIONS = "/app/submissions";
export type Figure = { label: string; value: number; href: string };

/** The table with one status. */
export const stageHref = (stage: Stage) => listHref(SUBMISSIONS, SUBMISSION_LIST, { filters: [{ key: "stage", op: "in", value: stage }] });

/**
 * The numbers of the dashboard, each with the list that shows the same records. The list counts them with the same filters, so that the two
 * cannot differ. `stages`: the stage of every submission.
 */
export async function loadFigures(supabase: SupabaseClient, stages: Stage[], now: Date, timeZone: string): Promise<Record<"jobs" | "active" | "pending" | "expiring" | "overdue" | "tasks", Figure>> {
  const view = (id: string) => {
    const found = READY_VIEWS.submissions.find((v) => v.id === id)!;
    return { href: `${SUBMISSIONS}?view=${id}`, state: parseList(SUBMISSION_LIST, new URLSearchParams(found.query)) };
  };
  const late = parseList(SUBMISSION_LIST, new URLSearchParams("follow_up=overdue"));
  const expiring = view("rtr-expiring");
  const [jobs, soon, overdue, tasks] = await Promise.all([countList(supabase, JOB_LIST_PLAIN), countList(supabase, SUBMISSION_LIST, expiring.state), countList(supabase, SUBMISSION_LIST, late), countOverdueTasks(supabase, now, timeZone)]);
  return {
    jobs: { label: "Total jobs", value: jobs, href: "/app/jobs?view=all" },
    active: { label: "Active submissions", value: stages.filter((s) => !OVER.includes(s)).length, href: view("active").href },
    pending: { label: "RTR pending", value: stages.filter((s) => s === "rtr_pending").length, href: view("rtr-pending").href },
    expiring: { label: "RTR expiring in 30 days", value: soon, href: expiring.href },
    overdue: { label: "Submission follow-ups overdue", value: overdue, href: listHref(SUBMISSIONS, SUBMISSION_LIST, late) },
    tasks: { label: "Tasks overdue", value: tasks, href: "/app/tasks#overdue" },
  };
}

/** The same tasks as under "Overdue" on the page Tasks: taskState() calls one overdue from the day after. */
async function countOverdueTasks(supabase: SupabaseClient, now: Date, timeZone: string): Promise<number> {
  const result = await supabase.from("tasks").select("id", { count: "exact", head: true }).is("completed_at", null).lt("due_at", startOfDay(dayKey(now, timeZone), timeZone));
  must({ ...result, data: true });
  return result.count ?? 0;
}

export const byStage = (stages: Stage[]) => STAGES.map((stage) => ({ stage, value: stages.filter((s) => s === stage).length }));

export type NextInterview = {
  id: string;
  starts_at: string;
  kind: InterviewKind;
  submission: Pick<SubmissionListRow, "id" | "job_id"> & { job: { title: string } | null; vendor: { name: string } | null };
};
export const SHOWN_INTERVIEWS = 5;

/** What is scheduled from now on, for submissions that are not over. */
export async function loadInterviews(supabase: SupabaseClient, now: Date): Promise<{ next: NextInterview[]; total: number }> {
  const result = await supabase
    .from("interviews")
    .select("id, starts_at, kind, submission:submissions!inner(id, job_id, job:jobs(title), vendor:companies(name))", { count: "exact" })
    .eq("status", "scheduled")
    .gte("starts_at", now.toISOString())
    .not("submission.pipeline_stage", "in", `(${OVER.join()})`)
    .order("starts_at")
    .order("id")
    .limit(SHOWN_INTERVIEWS);
  return { next: must<NextInterview[]>(result), total: result.count ?? 0 };
}
