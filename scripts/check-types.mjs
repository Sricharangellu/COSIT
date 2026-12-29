// Fails when src/lib/types.ts no longer matches the tables: column names, whether they can be empty, the kind of value and the allowed
// words. Reads the database named in PGDATABASE; scripts/test-db.sh runs it on the one it builds.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const TABLES = {
  Profile: "profiles", Company: "companies", Contact: "contacts", Job: "jobs", Submission: "submissions", Task: "tasks", Activity: "activities",
  SavedView: "saved_views", SubmissionListRow: "submission_list", JobListRow: "job_list", CompanyListRow: "company_list", ContactListRow: "contact_list",
};
// Types that are no table: rows joined from several tables.
const NOT_TABLES = ["SubmissionWithRefs"];
// Columns left out of types.ts on purpose. Add one here only when no page reads it through that type.
const BOOKKEEPING = ["user_id", "workspace_id", "created_at", "updated_at"]; // may be missing from any type
const LEFT_OUT = {
  Company: ["verified_on"], // not shown yet
  Contact: ["contact_type", "source", "tags", "next_follow_up", "owner_id", "verified_on"], // workspace fields: src/lib/crm.ts
  Job: ["openings"], // src/lib/recruiting.ts
  Submission: ["candidate_id", "candidate_agreed_on", "eligibility_note", "eligibility_confirmed_at", "eligibility_confirmed_by"], // src/lib/recruiting.ts
  Task: ["assignee_id"], // src/lib/crm.ts
};

const root = fileURLToPath(new URL("..", import.meta.url));
const columns = JSON.parse(execFileSync("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1", "-c", `
  select coalesce(json_agg(json_build_object('table', c.relname, 'view', c.relkind = 'v', 'name', a.attname, 'nullable', not a.attnotnull, 'type', t.typname,
    'words', (select json_agg(enumlabel) from pg_enum where enumtypid = t.oid),
    'checks', (select json_agg(pg_get_constraintdef(k.oid)) from pg_constraint k where k.conrelid = c.oid and k.contype = 'c' and k.conkey = array[a.attnum]))), '[]')
  from pg_class c join pg_attribute a on a.attrelid = c.oid join pg_type t on t.oid = a.atttypid
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped`], { encoding: "utf8" }));

const KINDS = { bool: "boolean", int2: "number", int4: "number", int8: "number", numeric: "number", float4: "number", float8: "number", _text: "string[]" };
const TEXT = ["text", "uuid", "date", "timestamptz"];

/** The words a column allows: an enum, or a text column with "check (x in (...))". */
function allowed(column) {
  if (column.words) return column.words;
  for (const check of column.checks ?? []) {
    const list = check.match(/^CHECK \(\(\w+ = ANY \(ARRAY\[([^\]]*)\]\)\)\)$/);
    if (list) return [...list[1].matchAll(/'((?:[^']|'')*)'::text/g)].map((m) => m[1].replaceAll("''", "'"));
  }
  return null;
}

const { config } = ts.readConfigFile(`${root}/tsconfig.json`, ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent({ ...config, include: [], files: ["src/lib/types.ts"] }, ts.sys, root);
const program = ts.createProgram([`${root}/src/lib/types.ts`], options);
const checker = program.getTypeChecker();
const source = program.getSourceFile(`${root}/src/lib/types.ts`);
const problems = [];
const same = (a, b) => [...a].sort().join() === [...b].sort().join();

const exported = checker.getExportsOfModule(checker.getSymbolAtLocation(source));
for (const name of Object.keys(TABLES)) if (!exported.some((s) => s.name === name)) problems.push(`${name}: not found in types.ts`);

for (const symbol of exported) {
  const table = TABLES[symbol.name];
  if (!table) {
    if (!NOT_TABLES.includes(symbol.name)) problems.push(`${symbol.name}: add it to TABLES or NOT_TABLES in scripts/check-types.mjs`);
    continue;
  }
  const inTable = columns.filter((c) => c.table === table);
  if (!inTable.length) problems.push(`${symbol.name}: there is no table ${table}`);
  const inType = new Map(checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol)).map((p) => [p.name, checker.getTypeOfSymbolAtLocation(p, source)]));
  const leftOut = LEFT_OUT[symbol.name] ?? [];

  for (const name of inType.keys()) if (!inTable.some((c) => c.name === name)) problems.push(`${symbol.name}.${name}: ${table} has no such column`);
  for (const name of leftOut) {
    if (inType.has(name) || !inTable.some((c) => c.name === name)) problems.push(`${symbol.name}.${name}: LEFT_OUT is out of date`);
  }
  for (const column of inTable) {
    const at = `${symbol.name}.${column.name}`;
    const type = inType.get(column.name);
    if (!type) {
      if (!leftOut.includes(column.name) && !BOOKKEEPING.includes(column.name)) problems.push(`${at}: in table ${table}, missing in types.ts`);
      continue;
    }
    const nullable = (type.isUnion() ? type.types : [type]).some((t) => t.flags & ts.TypeFlags.Null);
    // PostgreSQL does not know whether a column of a view can be empty.
    if (!column.view && nullable !== column.nullable) problems.push(`${at}: ${column.nullable ? "can" : "cannot"} be null in the database, types.ts says otherwise`);

    const value = checker.getNonNullableType(type);
    const parts = value.isUnion() ? value.types : [value];
    const words = allowed(column);
    if (words) {
      const typed = parts.map((t) => (t.isStringLiteral() ? t.value : checker.typeToString(t)));
      if (!same(typed, words)) problems.push(`${at}: the database allows ${words.join(", ")}; types.ts allows ${typed.join(", ")}`);
      continue;
    }
    // Nor does it keep the allowed words of a text column in a view.
    if (column.view && column.type === "text" && parts.every((t) => t.isStringLiteral())) continue;
    if (column.view && column.type === "_text" && checker.isArrayType(value)) continue;
    const expected = KINDS[column.type] ?? (TEXT.includes(column.type) ? "string" : null);
    if (!expected) problems.push(`${at}: database type ${column.type} is unknown to scripts/check-types.mjs`);
    else if (checker.typeToString(value) !== expected) problems.push(`${at}: expected ${expected}, types.ts has ${checker.typeToString(value)}`);
  }
}

if (problems.length) {
  console.error(`src/lib/types.ts and the migrations differ:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`src/lib/types.ts matches ${Object.keys(TABLES).length} tables and views`);
