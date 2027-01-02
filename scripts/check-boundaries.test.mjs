import assert from "node:assert/strict";
import { test } from "node:test";
import { checkMap, compare, findCrossings, grown, moduleOf, prune, size, tablesIn } from "./check-boundaries.mjs";

const MODULES = {
  shared: { files: ["lib/"], open: [""], tables: [], joins: [] },
  crm: { files: ["crm/"], open: ["crm/public"], tables: ["companies", "contacts"], joins: [] },
  jobs: { files: ["jobs/"], open: ["jobs/public"], tables: ["jobs"], joins: ["crm"] },
};
const LAYERS = [{ from: "lib/", to: "jobs/" }];
const REST = { "crm/public.ts": "", "crm/inside.ts": "", "jobs/public.ts": "", "jobs/inside.ts": "", "jobs/deep/page.tsx": "" };
/** What is found in one file, next to the others. */
const inFile = (file, text) => findCrossings(new Map(Object.entries({ ...REST, [file]: text })), MODULES, LAYERS)[file] ?? {};

test("a module may use its own tables and files", () => {
  assert.deepEqual(inFile("crm/a.ts", `import { x } from "./inside"; db.from("companies").insert(x)`), {});
});

test("another module's table is found, reading and writing apart, each time", () => {
  assert.deepEqual(inFile("crm/a.ts", `await db.from("jobs").select("id"); db.from("jobs").select("id"); db\n  .from("jobs")\n  .delete()`), {
    "read jobs: belongs to jobs": 2,
    "write jobs: belongs to jobs": 1,
  });
});

test("other ways to write a query do not hide it", () => {
  const read = { "read jobs: belongs to jobs": 1 };
  assert.deepEqual(inFile("crm/a.ts", "db.from(`jobs`).select()"), read);
  assert.deepEqual(inFile("crm/a.ts", `(await client()).from("jobs")`), read);
  assert.deepEqual(inFile("crm/a.ts", `db["from"]("jobs")`), read);
  assert.deepEqual(inFile("crm/a.ts", `db?.from("jobs")`), read);
  assert.deepEqual(inFile("crm/a.ts", `/* eslint-disable */ db.from("jobs") // eslint-disable-line`), read);
  assert.deepEqual(inFile("crm/a.ts", `db.from!("jobs")`), read);
  assert.deepEqual(inFile("crm/a.ts", `(db.from("jobs") as any).delete()`), { "write jobs: belongs to jobs": 1 });
  assert.deepEqual(inFile("crm/a.ts", "db.from(name)"), { "table in a variable: write its name in the query": 1 });
  assert.deepEqual(inFile("crm/a.ts", `db.from("secrets")`), { "table secrets: no module owns it": 1 });
});

test("Array.from and comments are no queries", () => {
  assert.deepEqual(inFile("crm/a.ts", `Array.from(list); Buffer.from(text); Temporal.PlainDate.from(x); db.storage.from("jobs"); // db.from("jobs")`), {});
});

test("only open files of another module can be imported, in every form", () => {
  const closed = { "import jobs/inside.ts: private to jobs": 1 };
  assert.deepEqual(inFile("crm/a.ts", `import { x } from "@/jobs/public"`), {});
  assert.deepEqual(inFile("crm/a.ts", `import { x } from "@/jobs/inside"`), closed);
  assert.deepEqual(inFile("crm/a.ts", `import type { X } from "../jobs/inside"`), closed);
  assert.deepEqual(inFile("crm/a.ts", `export * from "../jobs/inside"`), closed);
  assert.deepEqual(inFile("crm/a.ts", `const x = await import("../jobs/inside")`), closed);
  assert.deepEqual(inFile("crm/a.ts", `const x = require("../jobs/inside")`), closed);
  assert.deepEqual(inFile("crm/a.ts", `import { x } from "../jobs/inside.js"`), closed);
  assert.deepEqual(inFile("crm/a.ts", `type X = import("../jobs/inside").X`), closed);
  assert.deepEqual(inFile("jobs/deep/page.tsx", `import { x } from "../inside"`), {});
});

test("a join inside a query is allowed only along the pairs in the map", () => {
  assert.deepEqual(inFile("jobs/a.ts", `db.from("jobs").select("id, client:companies!jobs_client_fk(name)")`), {});
  assert.deepEqual(inFile("crm/a.ts", "db.from('companies').select(`id, ${more}, jobs(title)`)"), { "join jobs: belongs to jobs": 1 });
  for (const join of ["...jobs(title)", "jobs (title)", "x:jobs!jobs_fk_2(title)"]) assert.deepEqual(inFile("crm/a.ts", `db.from("companies").select("id, ${join}")`), { "join jobs: belongs to jobs": 1 });
  assert.deepEqual(inFile("crm/a.ts", `const COLUMNS = "id, ...jobs(title)"; const text = "Your jobs (3)"`), { "join jobs: belongs to jobs": 1 });
  assert.deepEqual(inFile("crm/a.ts", `db.from("companies").select("job:job_id(title)")`), { "join through job_id: write the name of the table": 1 });
});

test("the list takes nothing new, not even in exchange, but a renamed file keeps its lines", () => {
  const before = { "a.ts": { "read jobs": 2 }, "b.ts": { "read jobs": 1 } };
  const files = new Map([["a.ts", ""], ["c.ts", ""]]);
  assert.deepEqual(grown({ "a.ts": { "read jobs": 1 } }, before, files), []);
  assert.deepEqual(grown({ "a.ts": { "read jobs": 1, "write jobs": 1 } }, before, files), ["a.ts  write jobs"]);
  assert.deepEqual(grown({ "a.ts": { "read jobs": 2 }, "c.ts": { "read jobs": 1 } }, before, files), []);
  assert.deepEqual(grown({ "c.ts": { "read jobs": 2 } }, before, files), ["c.ts  read jobs"]);
});

test("parts of src that never meet, and files without a module", () => {
  assert.deepEqual(inFile("lib/a.ts", `import { x } from "@/jobs/public"`), { "import jobs/public.ts: lib/ never uses jobs/": 1 });
  assert.deepEqual(inFile("new/a.ts", ""), { "no module: add this file to modules.mjs": 1 });
});

test("the longest beginning decides the module", () => {
  const map = { a: { files: ["app/"] }, b: { files: ["app/x/"] } };
  assert.equal(moduleOf("app/x/1.ts", map), "b");
  assert.equal(moduleOf("app/y.ts", map), "a");
  assert.equal(moduleOf("other.ts", map), null);
});

test("every table has one owner", () => {
  const tables = tablesIn(`
    create table public.companies (id int); CREATE TABLE IF NOT EXISTS contacts (id int);
    create or replace view public.jobs with (security_invoker = true) as select 1; create table public.old (id int); drop table if exists public.old;
    -- create table public.comment (id int);
    create table "public"."orphan" (id int);`);
  assert.deepEqual([...tables].sort(), ["companies", "contacts", "jobs", "orphan"]);
  assert.deepEqual(checkMap(tables, MODULES), ["The table orphan has no owner."]);
  assert.deepEqual(checkMap(new Set(["companies", "jobs", "orphan"]), { ...MODULES, x: { files: [], tables: ["jobs", "orphan"] } }), [
    "The table contacts (crm) is in no migration.",
    "The table jobs has more than one owner: jobs, x.",
  ]);
});

test("new crossings and lines that are no longer true are both found, and pruning only removes", () => {
  const known = { "a.ts": { "read jobs": 2, "read old": 1 }, "b.ts": { "read jobs": 1 } };
  const now = { "a.ts": { "read jobs": 1, "write jobs": 1 }, "c.ts": { "read jobs": 1 } };
  const { added, gone } = compare(now, known);
  assert.deepEqual(added, ["a.ts  write jobs (0 listed, 1 found)", "c.ts  read jobs (0 listed, 1 found)"]);
  assert.deepEqual(gone, ["a.ts  read jobs (2 listed, 1 found)", "a.ts  read old (1 listed, 0 found)", "b.ts  read jobs (1 listed, 0 found)"]);
  assert.deepEqual(prune(now, known), { "a.ts": { "read jobs": 1 } });
  assert.equal(size(known), 4);
});
