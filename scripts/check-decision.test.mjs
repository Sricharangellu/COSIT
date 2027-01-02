import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { check, checkRecord, lowestMode, PATHS } from "./check-decision.mjs";

const root = new URL("../", import.meta.url);
const file = (path) => readFileSync(new URL(path, root), "utf8");
const NAME = "docs/engineering/decisions/2027-01-05-example.md";
const record = (mode = "Standard") => `# Example

| | |
| --- | --- |
| **Date, commit read** | Jan 5, 2027, \`abc1234\` |
| **Mode** | ${mode}: a reason |
| **Decision** | A |
| **Owner's approval** | Pending |
| **Status** | Pending |

${["Problem", "Options and independent votes"].map((name) => `## ${name}\nText\n`).join("\n")}
## Who took part
| Agent | Role | Date | Commit read | Own vote or verdict |
| --- | --- | --- | --- | --- |
| \`qa-engineer\` | Voter | 2027-01-05 | \`abc1234\` | A |

${["Debate", "Evaluator", "Red team", "Scores", "Consensus and dissent", "Decision and reason", "Evidence"].map((name) => `## ${name}\nText\n`).join("\n")}`;
const run = (pr, records = { [NAME]: record() }) =>
  check({ base: "dev", head: "feat/x", sameRepo: true, author: "someone", body: "", files: ["src/app/page.tsx"], ...pr }, (path) => records[path] ?? null);

test("the lowest mode comes from the paths", () => {
  assert.equal(lowestMode(["src/components/field.tsx"]).mode, "Fast");
  assert.equal(lowestMode(["src/lib/gmail-sync.ts"]).mode, "Standard");
  assert.equal(lowestMode(["docs/CLAUDE.md"]).mode, "Fast");
  assert.equal(lowestMode(["supabase/migrations/1.sql", "src/app/(auth)/actions.ts"]).mode, "Critical");
});

test("the paths exist, and are the ones in the table people read", () => {
  const table = file("docs/engineering/DECISION_ENGINE.md");
  for (const [mode, paths] of Object.entries(PATHS)) {
    const inTable = table.match(new RegExp(`^\\| \\*\\*${mode}\\*\\* \\|.*$`, "m"))[0].split("|")[3].match(/`[^`]+`/g).map((path) => path.slice(1, -1));
    assert.deepEqual([...inTable].sort(), [...paths].sort());
    for (const path of paths.filter((path) => !path.endsWith("*"))) assert.ok(existsSync(new URL(path, root)), path);
  }
});

test("a mode is needed, and the empty template does not count", () => {
  assert.equal(run({}).errors.length, 1);
  assert.equal(run({ body: file(".github/PULL_REQUEST_TEMPLATE.md") }).errors.length, 1);
  assert.deepEqual(run({ body: "Mode: Fast" }).errors, []);
  assert.deepEqual(run({ body: "Text\r\n\r\n**Mode:** Fast\r\n" }).errors, []);
});

test("the mode may be written in the usual ways, but only one", () => {
  for (const body of ["- Mode: Fast", "`Mode: Fast`", "> Mode: Fast", "1. Mode: Fast", "Mode: `Fast`", "mode: fast", "## What\nText\nMode: Fast\nmore"]) assert.deepEqual(run({ body }).errors, [], body);
  for (const body of ["Mode: Fast, Standard or Critical", "Mode: Fast\n\nMode: Standard", "Mode: Fast\nMode: Critical", "Mode: Fast, because it is small\n`Mode: Critical`", "Mode: Fast\n> Mode: Critical", "Mode: Fast or Standard"]) assert.equal(run({ body }).errors.length, 1, body);
  for (const body of ["Mode: Fast. Because one number changed", "Mode: Fast,\nbecause one number changed", "Mode: Fast, because one\nnumber changed"]) assert.deepEqual(run({ body, files: ["CLAUDE.md"] }).errors, [], body);
});

test("a mode below the paths needs a reason, and the reason is never printed", () => {
  const files = ["CLAUDE.md"];
  assert.equal(run({ files, body: "Mode: Fast" }).errors.length, 1);
  assert.equal(run({ files, body: "Mode: Fast, because" }).errors.length, 1);
  const result = run({ files, body: "Mode: Fast, because ::error::one version number changed" });
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
  assert.doesNotMatch(result.warnings[0], /version number/);
});

test("file names that could be commands are not printed", () => {
  const result = run({ files: [".github/x\n::error::y"], body: "Mode: Fast" });
  assert.doesNotMatch(result.errors.join(), /::error::/);
});

test("Standard and Critical need a complete record of at least that mode", () => {
  const body = `Mode: Standard\nRecord: ${NAME}`;
  assert.deepEqual(run({ body }).errors, []);
  assert.deepEqual(run({ body: `Mode: Standard. Record: ${NAME}` }).errors, []);
  assert.equal(run({ body: "Mode: Standard" }).errors.length, 1);
  assert.equal(run({ body: `Mode: Standard\n\nSee ${NAME}` }).errors.length, 1);
  assert.equal(run({ body }, {}).errors.length, 1);
  assert.equal(run({ body: `Mode: Critical\n\nRecord: ${NAME}` }).errors.length, 1);
  assert.deepEqual(run({ body: `Mode: Critical\n\nRecord: ${NAME}` }, { [NAME]: record("Critical") }).errors, []);
  assert.equal(run({ body }, { [NAME]: record("Critical") }).warnings.length, 1);
});

test("a record with gaps is refused", () => {
  assert.deepEqual(checkRecord(NAME, record()).problems, []);
  assert.ok(checkRecord(NAME, file("docs/engineering/decisions/TEMPLATE.md")).problems.length > 10);
  assert.equal(checkRecord(NAME, record().replace("## Red team\nText", "## Red team\n<!-- later -->")).problems.length, 1);
  assert.equal(checkRecord(NAME, record().replace("| `abc1234` | A |", "| | A |")).problems.length, 1);
  assert.equal(checkRecord(NAME, record("Standard or Critical")).mode, undefined);
});

test("every record in the repository is complete", () => {
  const folder = "docs/engineering/decisions/";
  for (const name of readdirSync(new URL(folder, root)).filter((name) => /^\d.*\.md$/.test(name) && name !== "0002-assessment.md")) {
    assert.deepEqual(checkRecord(folder + name, file(folder + name)).problems, [], name);
  }
});

test("the exceptions are narrow", () => {
  assert.deepEqual(run({ author: "dependabot[bot]", files: ["package.json"] }).errors, []);
  assert.deepEqual(run({ base: "test", head: "dev" }).errors, []);
  assert.equal(run({ base: "test", head: "dev", sameRepo: false }).errors.length, 1);
  const page = "docs/releases/draft-x.md";
  assert.equal(run({ base: "main", head: "test", body: "Mode: Critical" }).errors.length, 1);
  assert.deepEqual(run({ base: "main", head: "test", body: page }, { [page]: "x" }).errors, []);
  assert.equal(run({ base: "main", head: "hotfix/x", body: "Mode: Fast" }).errors.length, 1);
  assert.deepEqual(run({ head: "main", files: ["vercel.json"] }).errors, []);
  assert.equal(run({ head: "main", sameRepo: false }).errors.length, 1);
  const body = "Mode: Incident. Record follows: card 50";
  assert.deepEqual(run({ base: "main", head: "hotfix/x", body }).errors, []);
  assert.equal(run({ body }).errors.length, 1);
  assert.equal(run({ base: "main", head: "hotfix/x", sameRepo: false, body }).errors.length, 1);
});

test("the skills that the roles name exist", () => {
  for (const role of readdirSync(new URL(".claude/agents/", root))) {
    for (const path of file(`.claude/agents/${role}`).match(/\.claude\/skills\/[\w-]+\/SKILL\.md/g) ?? []) assert.ok(existsSync(new URL(path, root)), `${role}: ${path}`);
  }
});
