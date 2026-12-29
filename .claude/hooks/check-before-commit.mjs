// Before Claude runs `git commit`: lint and types must pass. Exit code 2 stops the commit and shows Claude the errors.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const command = input.tool_input?.command ?? "";
const stop = (message) => {
  console.error(message);
  process.exit(2);
};
const cannotTell = () => stop("Cannot tell which folder this commit is for, so lint and types were not checked. Write the folder out: git -C /full/path commit");

// Quoted text may contain anything, so a mark stands in for it. Comments go. This is not a shell parser: when in doubt it stops the commit.
const quoted = [];
const marked = command
  .replace(/"(?:\\[^]|[^"\\])*"|'[^']*'/g, (text) => `\ue000${quoted.push(text.slice(1, -1)) - 1}\ue000`)
  .replace(/(^|\s)#[^\n]*/g, "$1");
const written = (word) => word.replace(/\ue000(\d+)\ue000/g, (_, i) => quoted[i]).replace(/^~(?=\/|$)/, homedir());

// "git commit", also with settings and options before it: X=1 git --no-pager -C <folder> commit
const COMMIT = /(?:^|[;&|(\n])\s*(?:env\s+)?(?:\w+=\S*\s+)*git((?:\s+-[cC]\s+\S+|\s+-[^\scC]\S*)*)\s+commit\b/g;
const folders = new Set();
for (const commit of marked.matchAll(COMMIT)) {
  if (/GIT_DIR|GIT_WORK_TREE|--git-dir|--work-tree/.test(commit[0])) cannotTell();
  const path = [...commit[1].matchAll(/\s-C\s+(\S+)/g)].map((m) => written(m[1]));
  if (!path.some(isAbsolute)) {
    // The commit is for the folder that every "cd" before it leads to.
    let before = marked.slice(0, commit.index + 1);
    const CD = /(?:^|[;&|(\n])\s*(cd|pushd|popd)(?:[^\S\n]+([^\s;&|()]+))?(?=[\s;&|()]|$)/g;
    // A "cd" in brackets that are closed again, or in a text for another program (<<), does not count for this commit.
    for (let inner; (inner = /\([^()]*\)/.exec(before)); before = before.replace(inner[0], "")) if (inner[0].match(CD)) cannotTell();
    if (before.includes("<<") && before.slice(before.indexOf("<<")).match(CD)) cannotTell();
    for (const [, word, to] of [...before.matchAll(CD)].reverse()) {
      if (word !== "cd") cannotTell();
      path.unshift(to ? written(to) : homedir());
    }
  }
  folders.add(resolve(input.cwd, ...path));
}
// A commit inside quotes, as in bash -c "...": check at least the folder of this session.
const plain = (text) => text.match(/(^|[;&|\n]\s*)git\s+commit\b/g)?.length ?? 0;
if (plain(command) > plain(marked)) folders.add(input.cwd);

const roots = new Set();
for (const folder of folders) {
  try {
    roots.add(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
  } catch {
    cannotTell();
  }
}

const run = (script, cwd) =>
  new Promise((resolve) => {
    const child = spawn("npm", ["run", "-s", script], { cwd });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ script, code: 1, output: e.message }));
    child.on("close", (code) => resolve({ script, code, output }));
  });

for (const cwd of roots) {
  if (!existsSync(join(cwd, "node_modules"))) stop(`Run npm install in ${cwd} first, so that lint and types can be checked before the commit.`);
  const failed = (await Promise.all(["lint", "typecheck"].map((script) => run(script, cwd)))).filter((r) => r.code !== 0);
  if (failed.length) stop(failed.map((r) => `npm run ${r.script} failed in ${cwd}:\n${r.output.slice(-4000)}`).join("\n\n"));
}
