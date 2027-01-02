// Does every module reach the others only through their public interface? Runs in CI: npm run boundaries
//   node scripts/check-boundaries.mjs           fails on a crossing that is not in known.json, and on a line there that is no longer true
//   node scripts/check-boundaries.mjs --prune   takes lines that are no longer true out of known.json. It never adds one
// With BASE_REF (in CI the branch a pull request goes into), known.json may hold nothing that it does not hold there.
// Map: scripts/boundaries/modules.mjs. Explanation: docs/architecture/MODULES.md.
import { execFileSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { LAYERS, MODULES } from "./boundaries/modules.mjs";

const KNOWN = "scripts/boundaries/known.json";
const WRITES = new Set(["insert", "update", "upsert", "delete"]);
/** Array.from(), Temporal.PlainDate.from() and file storage. Anything else with .from() counts as a query, so that no client slips through under another name. */
const NOT_A_CLIENT = /^[A-Z]\w*(\.[A-Z]\w*)*$|\.storage$/;

/** The module with the longest matching beginning, or null. */
export function moduleOf(file, modules = MODULES) {
  let best = null;
  let length = -1;
  for (const [name, m] of Object.entries(modules)) for (const start of m.files) if (file.startsWith(start) && start.length > length) [best, length] = [name, start.length];
  return best;
}

const isOpen = (file, m) => m.open.some((start) => file.startsWith(start));

/** Tables and views that the migrations create and do not drop again. */
export function tablesIn(sql) {
  const found = new Set();
  for (const [, drop, name] of sql.replace(/--.*$/gm, "").matchAll(/\b(?:create(?:\s+or\s+replace)?|(drop))\s+(?:materialized\s+)?(?:table|view)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:"?public"?\.)?"?([a-z_]\w*)/gi)) {
    if (drop) found.delete(name);
    else found.add(name);
  }
  return found;
}

/** The expression with the brackets, `as` and `!` around it. */
function wrapped(node) {
  const up = node.parent;
  return ts.isParenthesizedExpression(up) || ts.isAsExpression(up) || ts.isNonNullExpression(up) ? wrapped(up) : node;
}

const unwrapped = (node) => (ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node) ? unwrapped(node.expression) : node);

/** Is this text, or a part of it, given to .select()? */
function inSelect(node) {
  for (let n = node; n.parent; n = n.parent) {
    if (ts.isCallExpression(n.parent) && n.parent.arguments.includes(n)) return ts.isPropertyAccessExpression(n.parent.expression) && n.parent.expression.name.text === "select";
  }
  return false;
}

/** Every crossing in `files`, a Map of path below src/ to source, as { file: { what: how often } }. */
export function findCrossings(files, modules = MODULES, layers = LAYERS) {
  const owner = new Map(Object.entries(modules).flatMap(([name, m]) => m.tables.map((t) => [t, name])));
  const found = [];
  const resolve = (from, name) => {
    const base = name.startsWith("@/") ? name.slice(2) : name.startsWith(".") ? path.posix.join(path.posix.dirname(from), name) : null;
    return base === null ? null : [base, base.replace(/\.jsx?$/, "")].flatMap((b) => ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => b + end)).find((f) => files.has(f));
  };

  for (const [file, text] of files) {
    const me = moduleOf(file, modules);
    const add = (what) => found.push({ file, what });
    if (!me) {
      add("no module: add this file to modules.mjs");
      continue;
    }
    const imported = (name) => {
      const target = resolve(file, name);
      if (!target) return;
      for (const l of layers) if (file.startsWith(l.from) && target.startsWith(l.to)) add(`import ${target}: ${l.from} never uses ${l.to}`);
      const other = moduleOf(target, modules);
      if (other && other !== me && !isOpen(target, modules[other])) add(`import ${target}: private to ${other}`);
    };
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) imported(node.moduleSpecifier.text);
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) imported(node.argument.literal.text);
      if (ts.isCallExpression(node)) {
        const [first] = node.arguments;
        const called = unwrapped(node.expression);
        if ((called.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(called) && called.text === "require")) && first && ts.isStringLiteralLike(first)) imported(first.text);
        const name = ts.isPropertyAccessExpression(called) ? called.name.text : ts.isElementAccessExpression(called) && ts.isStringLiteralLike(called.argumentExpression) ? called.argumentExpression.text : null;
        if (name === "from" && first && !NOT_A_CLIENT.test(called.expression.getText(source))) {
          const { parent } = wrapped(node);
          const next = ts.isPropertyAccessExpression(parent) ? parent.name.text : "";
          if (!ts.isStringLiteralLike(first)) add("table in a variable: write its name in the query");
          else if (!owner.has(first.text)) add(`table ${first.text}: no module owns it`);
          else if (owner.get(first.text) !== me) add(`${WRITES.has(next) ? "write" : "read"} ${first.text}: belongs to ${owner.get(first.text)}`);
        }
      }
      // A table inside a select: "title, client:companies(name)" or "vendor:companies!submissions_vendor_fk(name)".
      if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
        // Supabase also takes a space before the bracket. Elsewhere that is only a sentence.
        const select = inSelect(node);
        for (const [, table] of node.getText(source).matchAll(select ? /(?<![\w!])([a-z_]+)(?:!\w+)*\s*\(/g : /(?<![\w!]|(?<!\.\.)\.)([a-z_]+)(?:!\w+)*\(/g)) {
          if (select && table.endsWith("_id")) add(`join through ${table}: write the name of the table`);
          const other = owner.get(table);
          if (other && other !== me && !modules[me].joins.includes(other)) add(`join ${table}: belongs to ${other}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const counted = {};
  for (const { file, what } of found.sort((a, b) => (a.file + a.what < b.file + b.what ? -1 : 1))) {
    counted[file] ??= {};
    counted[file][what] = (counted[file][what] ?? 0) + 1;
  }
  return counted;
}

/** What is wrong with the map itself. */
export function checkMap(tables, modules = MODULES) {
  const problems = [];
  const owners = new Map();
  for (const [name, m] of Object.entries(modules)) for (const t of m.tables) owners.set(t, [...(owners.get(t) ?? []), name]);
  for (const t of tables) if (!owners.has(t)) problems.push(`The table ${t} has no owner.`);
  for (const [t, names] of owners) {
    if (names.length > 1) problems.push(`The table ${t} has more than one owner: ${names.join(", ")}.`);
    if (!tables.has(t)) problems.push(`The table ${t} (${names[0]}) is in no migration.`);
  }
  return problems;
}

const lines = (list) => new Map(Object.entries(list).flatMap(([file, whats]) => Object.entries(whats).map(([what, n]) => [`${file}  ${what}`, n])));

/** Both as findCrossings() returns them. `added`: new, or more often than listed. `gone`: no longer there, or less often. */
export function compare(crossings, known) {
  const now = lines(crossings);
  const listed = lines(known);
  const say = (key) => `${key} (${listed.get(key) ?? 0} listed, ${now.get(key) ?? 0} found)`;
  return {
    added: [...now.keys()].filter((k) => now.get(k) > (listed.get(k) ?? 0)).map(say),
    gone: [...listed.keys()].filter((k) => listed.get(k) > (now.get(k) ?? 0)).map(say),
  };
}

/** The list without what is no longer true. Nothing is added. */
export function prune(crossings, known) {
  const left = Object.entries(known).map(([file, whats]) => [
    file,
    Object.fromEntries(Object.entries(whats).map(([what, n]) => [what, Math.min(n, crossings[file]?.[what] ?? 0)]).filter(([, n]) => n > 0)),
  ]);
  return Object.fromEntries(left.filter(([, whats]) => Object.keys(whats).length));
}

export const size = (known) => [...lines(known).values()].reduce((a, n) => a + n, 0);

/** What the list holds and the one before it did not. A file that was renamed takes its lines along. */
export function grown(known, before, files) {
  const moved = new Map();
  for (const [file, whats] of Object.entries(before)) if (!files.has(file)) for (const [what, n] of Object.entries(whats)) moved.set(what, (moved.get(what) ?? 0) + n);
  const more = [];
  for (const [file, whats] of Object.entries(known)) {
    for (const [what, n] of Object.entries(whats)) {
      const extra = n - (before[file]?.[what] ?? 0);
      if (extra <= 0) continue;
      const left = moved.get(what) ?? 0;
      if (extra > left) more.push(`${file}  ${what}`);
      else moved.set(what, left - extra);
    }
  }
  return more;
}

/** The list on the branch a pull request goes into, or null when it has none yet. Any other problem stops the check. */
function knownOn(branch) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const short = git("rev-parse", "--is-shallow-repository").trim() === "true" ? ["--depth=1"] : [];
  git("fetch", "--quiet", ...short, "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  const there = git("ls-tree", "--name-only", `origin/${branch}`, "--", KNOWN).trim();
  return there ? JSON.parse(git("show", `origin/${branch}:${KNOWN}`)) : null;
}

function main() {
  process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const files = new Map(
    globSync("src/**/*.{ts,tsx}")
      .filter((f) => !/\.(test|d)\.tsx?$|\/test-support\.ts$/.test(f))
      .map((f) => [f.slice("src/".length), readFileSync(f, "utf8")]),
  );
  const sql = globSync("supabase/migrations/*.sql").sort().map((f) => readFileSync(f, "utf8")).join("\n");
  const crossings = findCrossings(files);
  let known = JSON.parse(readFileSync(KNOWN, "utf8"));
  let { added, gone } = compare(crossings, known);
  if (process.argv.includes("--prune") && gone.length) {
    known = prune(crossings, known);
    writeFileSync(KNOWN, `${JSON.stringify(known, null, 2)}\n`);
    console.log(`${gone.length} taken out of ${KNOWN}.`);
    ({ added, gone } = compare(crossings, known));
  }

  const problems = checkMap(tablesIn(sql));
  for (const a of added) problems.push(`New crossing: ${a}`);
  for (const g of gone) problems.push(`No longer true, run with --prune: ${g}`);
  const before = process.env.BASE_REF ? knownOn(process.env.BASE_REF) : null;
  if (before) for (const g of grown(known, before, files)) problems.push(`New in ${KNOWN}, which may only shrink: ${g}`);

  if (problems.length) {
    console.error(problems.join("\n"));
    console.error("\nUse a file that the other module opens, or add a function to one. How: docs/architecture/MODULES.md");
    process.exit(1);
  }
  console.log(`Module boundaries hold: ${files.size} files, ${size(known)} known crossings left.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
