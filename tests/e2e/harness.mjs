// Starts the built app with a throwaway database and runs one browser test. Used by the other files in this folder.
// Run: npm run build:test && npm run test:e2e
// Needs a local Postgres (PG* variables, superuser), PostgREST (see fake-supabase.mjs) and Playwright's Chromium.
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

/** `companies: false` runs the app as job seekers get it at launch, without workspaces. `jobSearch` adds stages and the Today page. */
export async function runInBrowser(name, test, { companies = true, jobSearch = false } = {}) {
  execFileSync("createdb", [db]);
  let app, api, browser;
  try {
    sql(["-d", db, "-f", "supabase/tests/stub_auth.sql"]);
    const migrations = execFileSync("bash", ["-c", "ls supabase/migrations/*.sql"], { cwd: root, encoding: "utf8" }).trim().split("\n")
      .filter((f) => jobSearch || f < "supabase/migrations/20261227"); // the live database does not have the job search yet
    sql(["-d", db, ...migrations.flatMap((f) => ["-f", f])]);
    api = await startFakeSupabase(54999, db);
    app = spawn("node_modules/.bin/next", ["start", "-p", "3111"], {
      cwd: root,
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, COSIT_COMPANIES: companies ? "on" : "", COSIT_JOB_SEARCH: jobSearch ? "on" : "" },
    });
    for (let i = 0; ; i++) {
      if (await fetch(base).then((r) => r.ok, () => false)) break;
      assert(i < 60, "the app did not start");
      await new Promise((r) => setTimeout(r, 500));
    }
    browser = await chromium.launch();

    const errors = [];
    const mayViolate = new Set(); // pages of a test that tries to break the content security policy
    const step = (name) => console.log("ok  ", name);
    const person = async () => {
      const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })).newPage();
      page.setDefaultTimeout(10_000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => /Content.Security.Policy/i.test(m.text()) && !mayViolate.has(page) && errors.push(m.text()));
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

    await test({ api, base, mayViolate, create, invite, person, shot, signUp, step });
    assert.deepEqual(errors, [], "no page errors");
    console.log(`\n${name} passed.`);
  } finally {
    await browser?.close();
    app?.kill();
    await api?.stop();
    execFileSync("dropdb", ["--force", db]);
  }
}
