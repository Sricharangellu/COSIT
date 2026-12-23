// Browser run-through of workspaces: two companies, invitations, roles, switching and removal.
// Run: npm run build:test && npm run test:e2e   Needs a local Postgres (PG* variables, superuser) and Playwright's Chromium.
// Set SHOTS=<folder> to save screenshots.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { startFakeSupabase } from "./fake-supabase.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../..", import.meta.url));
const db = `cosit_e2e_${process.pid}`;
const base = "http://localhost:3111";
const sql = (args) => execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], { cwd: root, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PGOPTIONS: "-c client_min_messages=error" } });

execFileSync("createdb", [db]);
let app, api, browser;
try {
  sql(["-d", db, "-f", "supabase/tests/stub_auth.sql"]);
  const migrations = execFileSync("bash", ["-c", "ls supabase/migrations/*.sql"], { cwd: root, encoding: "utf8" }).trim().split("\n");
  sql(["-d", db, ...migrations.flatMap((f) => ["-f", f])]);
  api = await startFakeSupabase(54999, db);
  app = spawn("node_modules/.bin/next", ["start", "-p", "3111"], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; ; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    assert(i < 60, "the app did not start");
    await new Promise((r) => setTimeout(r, 500));
  }
  browser = await chromium.launch();

  const errors = [];
  const step = (name) => console.log("ok  ", name);
  const person = async () => {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })).newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (e) => errors.push(e.message));
    return page;
  };
  const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  const signUp = async (page, name) => {
    await page.getByLabel("Full name").fill(name);
    await page.getByLabel("Email").fill(`${name.toLowerCase()}@test.invalid`);
    await page.getByLabel("Password").fill("correct horse 1");
    await page.getByRole("button", { name: "Create free account" }).click();
  };
  const create = async (page, kind, name) => {
    await page.getByLabel(kind).check();
    await page.getByLabel("Workspace name").fill(name);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/w\//);
    await page.getByRole("heading", { name, exact: true }).waitFor();
    return page.url();
  };
  const invite = async (page, email, role) => {
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Role", { exact: true }).selectOption({ label: role });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    await page.getByRole("listitem").filter({ hasText: `${email} · ${role}` }).waitFor();
    return page.getByLabel("Invitation link").inputValue();
  };

  const ann = await person();
  await ann.goto(`${base}/w/not-signed-in`);
  await ann.waitForURL(/\/login$/);
  step("signed-out visitors go to the login page");
  await ann.goto(`${base}/signup`);
  await signUp(ann, "Ann");
  await ann.getByRole("heading", { name: /^Welcome/ }).waitFor();
  assert.match(ann.url(), /\/app$/);
  step("a new account still opens the job search dashboard");
  await ann.getByRole("link", { name: "Workspaces" }).click();
  await ann.waitForURL(/onboarding/);
  await shot(ann, "1-create-workspace");
  const personal = await create(ann, "Just me", "Ann's job search");
  assert.equal(await ann.getByRole("link", { name: "Team" }).count(), 0);
  step("sign up and create a personal workspace, without a Team page");
  await ann.getByRole("link", { name: "New workspace" }).click();
  await ann.waitForURL(/onboarding/);
  assert.equal(await ann.getByLabel("Just me").count(), 0);
  const acme = await create(ann, "My company", "Acme Staffing");
  await ann.getByLabel("Workspace", { exact: true }).selectOption({ label: "Ann's job search (personal)" });
  await ann.waitForURL(personal);
  await ann.goto(`${base}/workspaces`);
  await ann.waitForURL(personal);
  await ann.getByLabel("Workspace", { exact: true }).selectOption({ label: "Acme Staffing" });
  await ann.waitForURL(acme);
  step("create an organization, switch both ways, and reopen the last one used");

  await ann.getByRole("link", { name: "Team" }).click();
  await ann.waitForURL(`${acme}/team`);
  const link = await invite(ann, "rita@test.invalid", "Recruiter");
  assert.match(link, /\/invite\/[0-9a-f]{64}$/);
  await shot(ann, "2-team-invitation");
  const rita = await person();
  await rita.goto(link);
  await rita.waitForURL(/login\?next=/);
  await rita.getByRole("link", { name: "Create a free account" }).click();
  await rita.waitForURL(/signup/);
  await signUp(rita, "Rita");
  await rita.getByRole("heading", { name: "Join Acme Staffing" }).waitFor();
  await shot(rita, "3-join");
  await rita.getByRole("button", { name: "Join workspace" }).click();
  await rita.waitForURL(acme);
  await rita.getByRole("link", { name: "Team" }).click();
  await rita.getByText("ann@test.invalid").waitFor();
  assert.equal(await rita.getByRole("button", { name: /Create invitation|Save role/ }).count(), 0);
  step("invite someone new: they sign up from the link, join as recruiter and cannot manage people");

  const omar = await person();
  await omar.goto(`${base}/signup`);
  await signUp(omar, "Omar");
  await omar.waitForURL(/\/app$/);
  await omar.goto(`${base}/workspaces`);
  await omar.waitForURL(/onboarding/);
  await create(omar, "My company", "Other Co");
  for (const url of [acme, `${acme}/team`, `${acme}/settings`, personal]) {
    await omar.goto(url);
    await omar.getByRole("heading", { name: "Page not found" }).waitFor();
    assert(!/Acme|Ann/.test(await omar.content()), "nothing leaks into the page");
  }
  await rita.goto(personal);
  await rita.getByRole("heading", { name: "Page not found" }).waitFor();
  await omar.goto(link);
  await omar.getByRole("heading", { name: "This invitation is no longer valid" }).waitFor();
  step("another company cannot open the workspace, a colleague cannot open the personal one, a used link is refused");

  await ann.goto(`${acme}/team`);
  const finLink = await invite(ann, "fred@test.invalid", "Finance");
  await omar.goto(finLink);
  await omar.getByText("You are signed in as omar@test.invalid").waitFor();
  assert.equal(await omar.getByRole("button", { name: "Join workspace" }).count(), 0);
  await ann.getByRole("button", { name: "Cancel invitation" }).click();
  await ann.getByText("fred@test.invalid · Finance").waitFor({ state: "detached" });
  await omar.reload();
  await omar.getByRole("heading", { name: "This invitation is no longer valid" }).waitFor();
  step("a link for someone else is refused, and stops working when cancelled");

  await ann.getByLabel("Leave workspace").click();
  await ann.getByRole("button", { name: "Leave workspace" }).click();
  await ann.getByText("A workspace needs at least one owner").waitFor();
  await ann.getByLabel("Role for rita@test.invalid").selectOption({ label: "Admin" });
  await ann.getByRole("listitem").filter({ hasText: "rita@test.invalid" }).getByRole("button", { name: "Save role" }).click();
  await ann.getByText("Role saved.").waitFor();
  await rita.goto(`${acme}/team`);
  await rita.getByRole("button", { name: "Create invitation link" }).waitFor();
  assert.deepEqual(await rita.getByLabel("Role", { exact: true }).locator("option").allTextContents(), ["Recruiter", "Finance", "Member"]);
  step("the last owner cannot leave; a new admin can invite, but not add admins");

  await ann.goto(`${acme}/settings`);
  await ann.getByLabel("Name", { exact: true }).fill("Acme <b>Group</b>");
  await ann.getByRole("button", { name: "Save name" }).click();
  await ann.getByText("renamed the workspace from Acme Staffing to Acme <b>Group</b>").waitFor();
  await ann.getByText("changed rita@test.invalid from recruiter to admin").waitFor();
  await shot(ann, "4-settings");
  step("rename a workspace and see the change log");
  await ann.goto(`${acme}/team`);
  await ann.getByLabel("Remove rita@test.invalid").click();
  await ann.getByRole("button", { name: "Remove person" }).click();
  await ann.getByText("rita@test.invalid").waitFor({ state: "detached" });
  await rita.goto(`${acme}/team`);
  await rita.getByRole("heading", { name: "Page not found" }).waitFor();
  await rita.goto(`${base}/workspaces`);
  await rita.waitForURL(/onboarding/);
  step("a removed person loses access at once");

  await ann.setViewportSize({ width: 390, height: 800 });
  await ann.reload();
  assert(await ann.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await shot(ann, "5-phone");
  await ann.getByRole("button", { name: "Log out" }).click();
  await ann.waitForURL(/\/login$/);
  await ann.getByLabel("Email").fill("ann@test.invalid");
  await ann.getByLabel("Password").fill("wrong password");
  await ann.getByRole("button", { name: "Log in" }).click();
  await ann.getByText("Email or password is incorrect.").waitFor();
  await ann.getByLabel("Email").fill("ann@test.invalid");
  await ann.getByLabel("Password").fill("correct horse 1");
  await ann.getByRole("button", { name: "Log in" }).click();
  await ann.waitForURL(/\/app$/);
  step("phone width, log out, wrong password, log in");
  assert.deepEqual(errors, [], "no page errors");
  console.log("\nBrowser test passed.");
} finally {
  await browser?.close();
  app?.kill();
  await api?.stop();
  execFileSync("dropdb", ["--force", db]);
}
