import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { taskState } from "@/lib/domain";
import { DEFAULT_WEIGHTS, bandOf, scoreJob, type Me, type Posting } from "@/lib/job-score";
import { addDays, dayStart, followUpDay, openJobs, type ApplicationLike, type JobEvent, type JobLike, type ProfileFact, type SearchPreferences, type WorkItem } from "@/lib/job-search";
import { dayKey } from "@/lib/timezone";

// Reads what the dashboard and the Today page need. Only called when jobSearchEnabled().

type Named = { name: string } | null;
export type SearchJob = JobLike & Posting & { title: string; created_at: string; end_client: Named };
export type SearchApplication = ApplicationLike & { follow_up_on: string | null; next_step: string | null; confirmed_on: string | null; vendor: Named };

/** A missing number must not look like a zero. */
export function must<T>(result: { data: unknown; error: { message: string } | null }): T {
  if (result.error) throw new Error(`Could not load your job search: ${result.error.message}`);
  return result.data as T;
}

const PAGE = 1000;
/** Supabase returns at most 1000 rows at a time, and a count from a part would be wrong. The query needs a fixed order. */
export async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = must<T[]>(await query(rows.length, rows.length + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

const NO_PREFERENCES: SearchPreferences = {
  roles: [], locations: [], work_modes: [], employment_types: [], min_pay: null, pay_unit: "annual", minutes_per_day: null, follow_up_days: 7, weights: {}, years_experience: null, levels: [],
};
export async function loadPreferences(supabase: SupabaseClient): Promise<SearchPreferences> {
  return must<SearchPreferences | null>(await supabase.from("search_preferences").select("*").maybeSingle()) ?? NO_PREFERENCES;
}

/** What a score may use: preferences and confirmed facts, nothing else. */
export async function loadMe(supabase: SupabaseClient): Promise<Me> {
  const [prefs, facts] = await Promise.all([
    loadPreferences(supabase),
    all<Pick<ProfileFact, "kind" | "title" | "skills">>((from, to) =>
      supabase.from("profile_facts").select("kind, title, skills").not("confirmed_at", "is", null).order("created_at").order("id").range(from, to),
    ),
  ]);
  return {
    roles: prefs.roles,
    levels: prefs.levels,
    years: prefs.years_experience,
    work_modes: prefs.work_modes,
    min_pay: prefs.min_pay,
    pay_unit: prefs.pay_unit,
    weights: { ...DEFAULT_WEIGHTS, ...prefs.weights },
    skills: [...new Set(facts.flatMap((f) => (f.kind === "skill" ? [f.title, ...f.skills] : f.skills)))],
    projects: facts.filter((f) => f.kind === "project" && f.skills.length).map((f) => ({ name: f.title, skills: f.skills })),
  };
}

/** The columns a score needs. Without the description, which only adds warnings on the job's own page. */
export const POSTING = "title, skills, preferred_skills, min_years, work_mode, salary_max, salary_unit";

export async function loadSearch(supabase: SupabaseClient) {
  const [jobs, apps, prefs] = await Promise.all([
    all<SearchJob>((from, to) => supabase.from("jobs").select(`id, stage, status, created_at, ${POSTING}, end_client:companies(name)`).order("created_at").order("id").range(from, to)),
    all<SearchApplication>((from, to) =>
      supabase.from("submissions").select("id, job_id, status, submitted_at, follow_up_on, next_step, confirmed_on, vendor:companies(name)").order("created_at").order("id").range(from, to),
    ),
    loadPreferences(supabase),
  ]);
  return { jobs, apps, prefs };
}
export type Search = Awaited<ReturnType<typeof loadSearch>>;

/** The changes that decide the rates and the weekly trend, newest first. */
export async function loadProgress(supabase: SupabaseClient): Promise<JobEvent[]> {
  return all((from, to) =>
    supabase
      .from("job_events")
      .select("*")
      .or("and(kind.eq.status,new_value.in.(interviewing,offer,accepted,rejected,withdrawn)),and(kind.eq.stage,new_value.eq.skipped)")
      .order("id", { ascending: false })
      .range(from, to),
  );
}

export async function loadWork(supabase: SupabaseClient, { jobs, apps, prefs }: Search, now: Date, timeZone: string): Promise<WorkItem[]> {
  const today = dayKey(now, timeZone);
  const [me, tasksRes, activityRes] = await Promise.all([
    loadMe(supabase),
    supabase.from("tasks").select("id, title, due_at, completed_at, job_id, contact_id").is("completed_at", null).lt("due_at", dayStart(addDays(today, 1), timeZone)).order("due_at"),
    supabase
      .from("activities")
      .select("id, kind, summary, external_id, contact_id, occurred_at, contact:contacts(full_name)")
      .gte("occurred_at", dayStart(addDays(today, -1), timeZone))
      .not("contact_id", "is", null)
      .neq("kind", "note")
      .order("occurred_at", { ascending: false }),
  ]);
  type TaskRow = { id: string; title: string; due_at: string; completed_at: null; job_id: string | null; contact_id: string | null };
  type ActivityRow = { id: string; summary: string; external_id: string | null; contact_id: string; contact: { full_name: string } | null };

  const items: WorkItem[] = [];
  // Someone wrote last and was not called or answered since. Only the newest entry per contact decides.
  const seen = new Set<string>();
  for (const a of must<ActivityRow[]>(activityRes)) {
    if (seen.has(a.contact_id)) continue;
    seen.add(a.contact_id);
    if (a.external_id && a.summary.startsWith("Email from "))
      items.push({ key: `email-${a.id}`, kind: "reply", title: `Reply to ${a.contact?.full_name ?? "a contact"}`, detail: a.summary, href: `/app/contacts/${a.contact_id}`, overdue: false, recordId: a.id, source: "email" });
  }
  for (const t of must<TaskRow[]>(tasksRes))
    items.push({ key: `task-${t.id}`, kind: "follow_up", title: t.title, detail: null, href: t.job_id ? `/app/jobs/${t.job_id}` : t.contact_id ? `/app/contacts/${t.contact_id}` : "/app/tasks", overdue: taskState(t, now, timeZone) === "overdue", recordId: t.id, source: "task" });

  const jobOf = new Map(jobs.map((j) => [j.id, j]));
  const named = (j: SearchJob | undefined) => [j?.title ?? "A job", j?.end_client?.name].filter(Boolean).join(" at ");
  for (const a of apps) {
    const base = { href: `/app/jobs/${a.job_id}`, recordId: a.id, source: "application" as const };
    if (a.status === "interviewing")
      items.push({ ...base, key: `interview-${a.id}`, kind: "interview", title: `Prepare: ${named(jobOf.get(a.job_id))}`, detail: a.next_step, overdue: false });
    const day = followUpDay(a, prefs.follow_up_days, timeZone);
    if (day && day <= today)
      items.push({ ...base, key: `follow-${a.id}`, kind: "follow_up", title: `Follow up: ${named(jobOf.get(a.job_id))}`, detail: `Via ${a.vendor?.name ?? "direct application"}${a.status === "submitted" && !a.confirmed_on ? ", no confirmation yet" : ""}`, overdue: day < today });
  }
  // The best matches first, so they are the ones that fit into the day.
  const open = openJobs(jobs, apps).map((j) => ({ j, score: scoreJob(j, me).score }));
  for (const { j, score } of open.sort((a, b) => (b.score ?? -1) - (a.score ?? -1))) {
    const kind = j.stage === "qualified" ? "approve" : j.stage === "approved" ? "apply" : j.stage === "skipped" ? null : "review";
    if (!kind) continue;
    const verb = { approve: "Decide on", apply: "Apply to", review: "Review" }[kind];
    items.push({ key: `job-${j.id}`, kind, title: `${verb} ${named(j)}`, detail: score === null ? null : `Match ${score}, ${bandOf(score).toLowerCase()}`, href: `/app/jobs/${j.id}`, overdue: false, recordId: j.id, source: "job" });
  }
  return items;
}

export async function loadDone(supabase: SupabaseClient, now: Date, timeZone: string) {
  const start = dayStart(dayKey(now, timeZone), timeZone);
  const [events, tasks, logged] = await Promise.all([
    supabase.from("job_events").select("*").gte("created_at", start),
    supabase.from("tasks").select("id").gte("completed_at", start),
    supabase.from("activities").select("id").gte("occurred_at", start).neq("kind", "note"),
  ]);
  return { events: must<JobEvent[]>(events), tasks: must<unknown[]>(tasks).length, logged: must<unknown[]>(logged).length };
}
