// Starts the built app with a throwaway database and runs one browser test. Used by the other files in this folder.
// Run: npm run build:test && npm run test:e2e. Some suites only: npm run test:e2e -- launch crm
// Needs a local Postgres (PG* variables, superuser), PostgREST (see fake-supabase.mjs) and Playwright's Chromium.
// Set SHOTS=<folder> to save screenshots.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { end, startFakeSupabase } from "./fake-supabase.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = fileURLToPath(new URL("../..", import.meta.url));
const db = `cosit_e2e_${process.pid}`;
// Both addresses are written into the build, so they come from the command that makes it. Their ports are below 32768: systems lend the
// higher ones to any program for a moment.
const address = (name) => new RegExp(`${name}=(\\S+)`).exec(require("../../package.json").scripts["build:test"])[1];
const base = address("NEXT_PUBLIC_SITE_URL");
const supabaseUrl = address("NEXT_PUBLIC_SUPABASE_URL");
const port = (url) => Number(new URL(url).port);
const sql = (args) => execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], { cwd: root, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PGOPTIONS: "-c client_min_messages=error" } });

/** Stops unless the build talks to the stand-in: a test must never reach a real Supabase project. */
function checkBuild() {
  const found = new Set();
  let files = [];
  try {
    files = readdirSync(`${root}.next/server`, { recursive: true }).filter((f) => f.endsWith(".js"));
  } catch {
    // No build: found stays empty.
  }
  // The build writes the address next to its name, from src/lib/env.ts.
  for (const f of files) for (const m of readFileSync(`${root}.next/server/${f}`, "utf8").matchAll(/"NEXT_PUBLIC_SUPABASE_URL",\s*"([^"]*)"/g)) found.add(m[1]);
  if (found.size !== 1 || !found.has(supabaseUrl)) {
    console.error(`The build in .next was not made for tests with ${supabaseUrl}. Run first: npm run build:test`);
    process.exit(1);
  }
}

/** Waits until this very program says that it is ready. An answer on its port could come from an app that was left running. */
async function ready(app) {
  let output = "";
  app.stdout.on("data", (d) => (output += d));
  for (let i = 0; !output.includes("Ready in"); i++) {
    assert(app.exitCode === null && app.signalCode === null, `the app stopped. Is something else using ${base}?`);
    assert(i < 300, "the app did not start in 30 seconds");
    await new Promise((r) => setTimeout(r, 100));
  }
  assert((await fetch(base)).ok, "the app does not answer");
}

/** The menu "Move to" of one submission: chooses the status and presses Move. `asks`: an important move, so its question is answered too. */
export async function moveTo(within, status, { asks = false } = {}) {
  await within.getByRole("combobox", { name: /^Move to/ }).selectOption(status);
  const move = (at) => at.getByRole("button", { name: "Move", exact: true }).click();
  await move(within);
  if (asks) await move(within.getByRole("group", { name: /^Move to .+\?$/ }));
}

/**
 * `companies: false` runs the app as job seekers get it at launch, without workspaces. `jobSearch` adds stages and the Today page.
 * `settings`: more environment variables for the app.
 * The database always has every migration: a release changes it first, and this version of the app needs it.
 */
export async function runInBrowser(name, test, { companies = true, jobSearch = false, settings = {} } = {}) {
  checkBuild();
  let app, api, browser, cleaning, starting, stopped;
  // Each step runs even if the one before fails, so that nothing is left for the next suite to meet.
  const cleanUp = () =>
    (cleaning ??= (async () => {
      await starting?.catch(() => {}); // stopped while it was starting: first let it finish
      for (const step of [() => browser?.close(), () => end(app), () => api?.stop(), () => execFileSync("dropdb", ["--if-exists", "--force", db], { stdio: ["ignore", "ignore", "inherit"] })]) {
        try {
          await step();
        } catch (e) {
          console.error("Cleaning up failed:", e);
          process.exitCode = 1;
        }
      }
    })());
  // Also when the test is stopped from outside, or an error happens outside the test itself. Node would end at once and leave the app running.
  const interrupted = (reason) => {
    if (stopped) return;
    stopped = true;
    console.error("Stopped:", reason);
    cleanUp().finally(() => process.exit(1));
  };
  const endings = ["SIGINT", "SIGTERM", "SIGHUP", "uncaughtException"];
  for (const event of endings) process.on(event, interrupted);
  try {
    execFileSync("createdb", [db]);
    // UTC here and for the app, as on Supabase and Vercel: a mistake with time zones must not hide on a computer in the browser's zone.
    sql(["-d", db, "-c", `alter database ${db} set timezone to 'UTC'`]);
    sql(["-d", db, "-f", "supabase/tests/stub_auth.sql"]);
    const files = execFileSync("bash", ["-c", "ls supabase/migrations/*.sql"], { cwd: root, encoding: "utf8" }).trim().split("\n");
    sql(["-d", db, ...files.flatMap((f) => ["-f", f])]);
    starting = startFakeSupabase(port(supabaseUrl), db);
    api = await starting;
    app = spawn("node_modules/.bin/next", ["start", "-p", String(port(base))], {
      cwd: root,
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, TZ: "UTC", COSIT_COMPANIES: companies ? "on" : "", COSIT_JOB_SEARCH: jobSearch ? "on" : "", ...settings },
    });
    await ready(app);
    // By default Playwright ends the whole program at Ctrl-C, before cleanUp() is done.
    browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });

    const errors = [];
    const mayViolate = new Set(); // pages of a test that tries to break the content security policy
    const step = (name) => console.log("ok  ", name);
    /** A browser of its own. `options` as in Playwright's newContext, such as `timezoneId`. */
    const person = async (options = {}) => {
      const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2, ...options })).newPage();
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

    await test({ api, base, supabaseUrl, mayViolate, create, invite, person, shot, signUp, step });
    assert.deepEqual(errors, [], "no page errors");
    console.log(`\n${name} passed.`);
  } finally {
    await cleanUp();
    for (const event of endings) process.off(event, interrupted);
  }
}
