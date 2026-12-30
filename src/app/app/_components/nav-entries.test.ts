import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { MENU_ADDRESS } from "@/lib/views";
import { isCurrent, navEntries } from "./nav-entries";

const all = navEntries({ jobSearch: true, workspaces: true });

it("no entry leads to a page that does not exist", () => {
  for (const { href } of all) expect(existsSync(`src/app${href.split("?")[0]}/page.tsx`), href).toBe(true);
});

it("keeps the order, and hides what is switched off", () => {
  const names = (options: { jobSearch: boolean; workspaces: boolean }) => navEntries(options).map((e) => e.label);
  expect(names({ jobSearch: true, workspaces: true })).toEqual(["Dashboard", "Today", "Jobs", "Submissions", "Pipeline", "Vendors", "Recruiters", "Resumes", "Tasks", "Settings", "Workspaces"]);
  expect(names({ jobSearch: false, workspaces: false })).toEqual(["Dashboard", "Jobs", "Submissions", "Pipeline", "Vendors", "Recruiters", "Tasks", "Settings"]);
});

it("writes the addresses by which the lists know the menu", () => {
  const hrefs = all.map((e) => e.href);
  expect(hrefs).toContain(`/app/companies?${MENU_ADDRESS.companies}`);
  expect(hrefs).toContain(`/app/contacts?${MENU_ADDRESS.contacts}`);
});

it("marks the page and what is below it", () => {
  const current = (path: string) => all.filter((e) => isCurrent(e.href, path)).map((e) => e.label);
  expect(current("/app")).toEqual(["Dashboard"]);
  expect(current("/app/jobs/1")).toEqual(["Jobs"]);
  expect(current("/app/companies")).toEqual(["Vendors"]);
  expect(current("/app/contacts/1")).toEqual(["Recruiters"]);
  expect(current("/app/submissions/1")).toEqual(["Submissions"]);
  expect(current("/app/search")).toEqual([]);
  expect(current("/app/jobsearch")).toEqual([]);
});
