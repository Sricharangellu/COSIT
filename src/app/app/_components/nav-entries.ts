// The menu of the personal pages, in its order. An entry shows only when its page exists: nav-entries.test.ts compares them.

export type NavEntry = {
  href: string;
  label: string;
  /** On a phone this entry is always visible, under this name. The others are in "Menu". */
  phone?: string;
  /** Only while COSIT_JOB_SEARCH is on. */
  jobSearch?: true;
  /** The page is not there yet. Take this off together with adding the page. */
  waiting?: true;
};

const ENTRIES: NavEntry[] = [
  { href: "/app", label: "Dashboard", phone: "Home" },
  { href: "/app/today", label: "Today", jobSearch: true },
  { href: "/app/jobs", label: "Jobs", phone: "Jobs" },
  { href: "/app/submissions", label: "Submissions", phone: "Submissions", waiting: true },
  { href: "/app/pipeline", label: "Pipeline", phone: "Pipeline" },
  { href: "/app/companies?kind=vendor", label: "Vendors" },
  { href: "/app/contacts?who=recruiters", label: "Recruiters" },
  { href: "/app/resumes", label: "Resumes", jobSearch: true },
  { href: "/app/tasks", label: "Tasks" },
  { href: "/app/settings", label: "Settings" },
];

export function navEntries({ jobSearch, workspaces }: { jobSearch: boolean; workspaces: boolean }): NavEntry[] {
  const shown = ENTRIES.filter((e) => !e.waiting && (jobSearch || !e.jobSearch));
  return workspaces ? [...shown, { href: "/workspaces", label: "Workspaces" }] : shown;
}

/** Also for the pages below an entry: a job marks Jobs. */
export function isCurrent(href: string, path: string): boolean {
  const page = href.split("?")[0]!;
  return path === page || (page !== "/app" && path.startsWith(`${page}/`));
}
