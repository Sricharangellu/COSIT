// Runs every browser suite in this folder, one at a time, because they share their ports. Goes on after a failure and ends with a summary.
// Some suites only: npm run test:e2e -- launch crm
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL(".", import.meta.url));
const NOT_SUITES = ["fake-gmail", "fake-postings", "fake-supabase", "harness", "run"];
const all = readdirSync(folder).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4)).filter((f) => !NOT_SUITES.includes(f)).sort();
const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !all.includes(name));
if (unknown.length || !all.length) {
  console.error(`No such suite: ${unknown.join(", ")}. There are: ${all.join(", ")}`);
  process.exit(1);
}

try {
  await (await createRequire(import.meta.url)("playwright").chromium.launch()).close();
} catch (e) {
  console.error(/Executable doesn't exist/.test(e.message) ? "The browser for the tests is missing. Install it with: npx playwright install chromium" : `The browser does not start: ${e.message}`);
  process.exit(1);
}

// A suite that is interrupted cleans up by itself. Wait for it, and start no other.
let child;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    interrupted = true;
    child?.kill(signal);
  });
}

const results = [];
for (const name of asked.length ? asked : all) {
  if (interrupted) break;
  console.log(`\n== ${name}`);
  const started = Date.now();
  child = spawn(process.execPath, [`${folder}${name}.mjs`], { stdio: "inherit" });
  const passed = await new Promise((resolve) => child.on("exit", (code) => resolve(code === 0)).on("error", () => resolve(false)));
  results.push({ name, passed, seconds: Math.round((Date.now() - started) / 1000) });
}

console.log("\nSummary");
for (const { name, passed, seconds } of results) console.log(`${passed ? "passed" : "FAILED"}  ${name} (${seconds} s)`);
if (interrupted) console.log("Stopped before the end.");
process.exitCode = interrupted || results.some((r) => !r.passed) ? 1 : 0;
