// Before Claude runs `git commit`: lint and types must pass. Exit code 2 stops the commit and shows Claude the errors.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const command = input.tool_input?.command ?? "";
if (!/(^|[;&|\n]\s*)git\s+commit\b/.test(command)) process.exit(0);

const cwd = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: input.cwd, encoding: "utf8" }).trim();
if (!existsSync(join(cwd, "node_modules"))) {
  console.error("Run npm install first, so that lint and types can be checked before the commit.");
  process.exit(2);
}

const run = (script) =>
  new Promise((resolve) => {
    const child = spawn("npm", ["run", "-s", script], { cwd });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ script, code: 1, output: e.message }));
    child.on("close", (code) => resolve({ script, code, output }));
  });

const failed = (await Promise.all(["lint", "typecheck"].map(run))).filter((r) => r.code !== 0);
if (failed.length) {
  console.error(failed.map((r) => `npm run ${r.script} failed:\n${r.output.slice(-4000)}`).join("\n\n"));
  process.exit(2);
}
