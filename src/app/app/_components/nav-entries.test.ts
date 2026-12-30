import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { isCurrent, navEntries } from "./nav-entries";

const all = navEntries({ jobSearch: true, workspaces: true });

it("no entry leads to a page that does not exist", () => {
  for (const { href } of all) expect(existsSync(`src/app${href.split("?")[0]}/page.tsx`), href).toBe(true);
});

// Fails on the day that page arrives, so that its entry is not forgotten: take `waiting` off in nav-entries.ts.
it("Submissions is in the menu as soon as its page exists", () => {
  expect(all.some((e) => e.href === "/app/submissions")).toBe(existsSync("src/app/app/submissions/page.tsx"));
});

it("keeps the order, and hides what is switched off", () => {
  const names = (options: { jobSearch: boolean; workspaces: boolean }) => navEntries(options).map((e) => e.label).filter((l) => l !== "Submissions");
  expect(names({ jobSearch: true, workspaces: true })).toEqual(["Dashboard", "Today", "Jobs", "Pipeline", "Vendors", "Recruiters", "Resumes", "Tasks", "Settings", "Workspaces"]);
  expect(names({ jobSearch: false, workspaces: false })).toEqual(["Dashboard", "Jobs", "Pipeline", "Vendors", "Recruiters", "Tasks", "Settings"]);
});

it("marks the page and what is below it", () => {
  const current = (path: string) => all.filter((e) => isCurrent(e.href, path)).map((e) => e.label);
  expect(current("/app")).toEqual(["Dashboard"]);
  expect(current("/app/jobs/1")).toEqual(["Jobs"]);
  expect(current("/app/companies")).toEqual(["Vendors"]);
  expect(current("/app/contacts/1")).toEqual(["Recruiters"]);
  expect(current("/app/search")).toEqual([]);
  expect(current("/app/jobsearch")).toEqual([]);
});
