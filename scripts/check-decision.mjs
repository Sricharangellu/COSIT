// Checks the form of a pull request's decision: is a mode named, and does a Standard or Critical one link a filled-in record?
// It cannot tell whether the votes took place or whether the mode is right: a reviewer does. Rules: docs/engineering/DECISION_ENGINE.md
// Never print text from the description: GitHub reads lines that start with "::" as commands.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const LEVEL = { Fast: 0, Standard: 1, Critical: 2 };
const NAMES = Object.keys(LEVEL);

// The same paths as in the table of section 1. A test fails when the two differ. A path that ends in "/" or "*" is a beginning.
export const PATHS = {
  Critical: ["vercel.json", "scripts/vercel-ignore.sh", "src/proxy.ts", "src/lib/supabase/", "src/lib/auth.ts", "src/lib/workspace.ts", "src/app/auth/",
    "src/app/(auth)/", "src/app/app/account-actions.ts"],
  Standard: ["supabase/", "package.json", "package-lock.json", ".github/", ".claude/", "CLAUDE.md", "scripts/", "next.config.ts", "src/app/privacy/",
    "src/lib/gmail*", "src/lib/link-reader/"],
};

const matches = (file, path) => (/[/*]$/.test(path) ? file.startsWith(path.replace(/\*$/, "")) : file === path);
export function lowestMode(files) {
  for (const mode of ["Critical", "Standard"]) {
    const because = files.filter((file) => PATHS[mode].some((path) => matches(file, path)));
    if (because.length) return { mode, because };
  }
  return { mode: "Fast", because: [] };
}

const RECORD = /docs\/engineering\/decisions\/(?:\d{4}-\d{2}-\d{2}|\d{4})-[a-z0-9-]+\.md/g;
// These were written before each run had to name its date, commit and vote. Records are not rewritten.
const BEFORE_RUN_ROWS = ["0001-decision-process", "0002-order-of-work", "0003-keep-what-was-saved", "0004-limit-sign-in-tries"];
const SECTIONS = ["Problem", "Options and independent votes", "Who took part", "Debate", "Evaluator", "Red team", "Scores", "Consensus and dissent",
  "Decision and reason", "Evidence"];

/** What is missing in a record, and the mode it names. */
export function checkRecord(name, text) {
  const problems = [];
  const row = (label) => text.match(new RegExp(`^\\| \\*\\*${label}\\*\\* \\|(.*)\\|\\s*$`, "m"))?.[1].trim() ?? "";
  const mode = row("Mode").match(/^(Standard|Critical)\b(?! or )/)?.[1];
  if (!mode) problems.push("its row Mode names neither Standard nor Critical");
  for (const label of ["Date, commit read", "Decision", "Owner's approval", "Status"]) if (!row(label)) problems.push(`its row "${label}" is empty`);
  const parts = new Map(text.split(/^## /m).slice(1).map((part) => [part.split("\n")[0].trim(), part.slice(part.indexOf("\n")).replace(/<!--[^]*?-->/g, "").trim()]));
  for (const section of SECTIONS) if (!parts.get(section)) problems.push(`its section "${section}" is missing or empty`);
  if (!BEFORE_RUN_ROWS.some((old) => name.endsWith(`/${old}.md`))) {
    // | agent | role | date | commit | own vote or verdict |
    const runs = (parts.get("Who took part") ?? "").split("\n").filter((line) => /^\|.*\d{4}-\d{2}-\d{2}.*\|.*\b[0-9a-f]{7,40}\b.*\|[^|]*\w[^|]*\|\s*$/.test(line));
    if (!runs.length) problems.push('"Who took part" has no row with an agent, its role, date, commit and own vote');
  }
  return { mode, problems };
}

/** pr: { base, head, sameRepo, author, body, files }. read(path) gives the text of a regular file, or null. */
export function check(pr, read) {
  const errors = [];
  const warnings = [];
  const done = (note) => ({ errors, warnings, note });
  if (pr.author === "dependabot[bot]") return done("Dependabot: no mode needed, a person still reviews it.");
  if (pr.sameRepo && pr.base === "test" && pr.head === "dev") return done("dev into test: decided in the pull requests it contains.");

  if (pr.sameRepo && pr.head === "main" && pr.base !== "main") return done("main back into another branch: decided when it went into main.");

  const body = pr.body.replace(/<!--[^]*?-->/g, "").replace(/\r/g, "");
  if (pr.sameRepo && pr.base === "main" && pr.head === "test") {
    const pages = body.match(/docs\/releases\/[a-z0-9-]+\.md/g) ?? [];
    if (!pages.some((page) => page !== "docs/releases/README.md" && read(page))) errors.push("A release names its page in docs/releases/ in the description.");
    return done("Release: a Critical decision. The page is checked only for being there.");
  }

  const lines = [...body.matchAll(/^[-*_`>+\d.)\t ]*Mode:[*_`\t ]*(Fast|Standard|Critical|Incident)\b(.*(?:\n(?!\s*\n|[-*_`>+\d.)\t ]*Mode:).*)*)/gim)];
  if (lines.length > 1 || /^[*_`\s]*(,|or|and|\/)\s*(Fast|Standard|Critical)\b/i.test(lines[0]?.[2] ?? "")) {
    errors.push("Name one mode only, the highest.");
    return done("");
  }
  const [line] = lines;
  if (!line) {
    errors.push('The description needs a line "Mode: Fast", "Mode: Standard" or "Mode: Critical". When live is broken: see "Mode: Incident" in docs/engineering/DECISION_ENGINE.md.');
    return done("");
  }
  const mode = NAMES.concat("Incident").find((name) => name.toLowerCase() === line[1].toLowerCase());
  const rest = line[2];
  if (mode === "Incident") {
    if (pr.sameRepo && pr.base === "main" && /^(hotfix\/|revert-\d+-)/.test(pr.head) && /Record follows: *\S/.test(body)) {
      warnings.push("Live is broken: write the record afterwards.");
    } else errors.push('"Mode: Incident" is only for hotfix/* or a revert into main, with "Record follows: <card or issue>".');
    return done("");
  }

  const lowest = pr.base === "main" ? { mode: "Critical", because: [] } : lowestMode(pr.files);
  if (LEVEL[mode] < LEVEL[lowest.mode]) {
    // File names are the author's text too: only plain ones are shown.
    const shown = lowest.because.filter((file) => /^[\w./()[\]-]+$/.test(file)).slice(0, 5).join(", ");
    const text = `${mode} is named, but ${pr.base === "main" ? "everything that goes live is" : "these files make it at least"} ${lowest.mode}${shown && `: ${shown}`}`;
    if (/\bbecause\s+\S[^]{9,}/i.test(rest)) warnings.push(`${text}. The description gives a reason: the reviewer accepts or refuses it.`);
    else errors.push(`${text}. Raise the mode, or write "Mode: ${mode}, because <reason>".`);
  }
  if (mode !== "Fast") {
    // Only what stands behind "Record:", up to an empty line. Other records may be mentioned freely.
    const named = [...body.matchAll(/\bRecords?:([^]*?)(?=\n\s*\n|$(?![^]))/g)].map((found) => found[1]).join("\n");
    const names = [...new Set(named.match(RECORD) ?? [])];
    if (!names.length) errors.push(`${mode} needs its record: "Record: docs/engineering/decisions/<date>-<name>.md". An approved older record counts.`);
    let highest = -1;
    for (const name of names) {
      const text = read(name);
      if (text === null) {
        errors.push(`${name} is not in this branch.`);
        continue;
      }
      const record = checkRecord(name, text);
      for (const problem of record.problems) errors.push(`${name}: ${problem}.`);
      highest = Math.max(highest, LEVEL[record.mode] ?? -1);
    }
    if (names.length && highest >= 0 && highest < LEVEL[mode]) errors.push(`${mode} is named, but the record is only ${NAMES[highest]}.`);
    if (highest > LEVEL[mode]) warnings.push(`The record is ${NAMES[highest]}, but ${mode} is named.`);
  }
  return done(`Lowest mode by path: ${lowest.mode}. Paths do not show changed access rules or deleted data inside a file.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { BASE_REF = "", HEAD_REF = "", HEAD_REPO = "", GITHUB_REPOSITORY = "", AUTHOR = "", BODY = "" } = process.env;
  // Renames off, so that a moved file counts at its old and its new place.
  const files = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", `origin/${BASE_REF}...HEAD`], { encoding: "utf8" }).split("\0").filter(Boolean);
  const read = (path) => (existsSync(path) && lstatSync(path).isFile() ? readFileSync(path, "utf8") : null);
  const result = check({ base: BASE_REF, head: HEAD_REF, sameRepo: HEAD_REPO === GITHUB_REPOSITORY, author: AUTHOR, body: BODY, files }, read);
  if (result.note) console.log(result.note);
  for (const warning of result.warnings) console.log(`::warning::${warning}`);
  for (const error of result.errors) console.log(`::error::${error}`);
  console.log("This checks the form only. Whether the mode fits and the record is true is for the reviewer, and merging is for the owner.");
  process.exit(result.errors.length ? 1 : 0);
}
