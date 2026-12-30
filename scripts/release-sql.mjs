// Writes the scripts that the owner pastes into the Supabase SQL editor for the release of the job search and the submissions table:
// supabase/release/submissions_trial.sql, submissions_apply.sql and submissions_check.sql. The SQL comes from the migrations, and the expected
// fingerprints from two throwaway databases. Needs a local Postgres (PG* variables, superuser), like scripts/test-db.sh.
//   node scripts/release-sql.mjs            writes the three files
//   node scripts/release-sql.mjs --check    fails when a file differs from what this would write, then tries them (scripts/test-db.sh does this)
//   node scripts/release-sql.mjs --skip=20261227000000,20261228000000,20261229000000 --to=<folder>    for a database that has these already
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import "./local-only.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const unknown = process.argv.slice(2).filter((a) => a !== "--check" && !/^--(skip|to)=./.test(a));
if (unknown.length) throw new Error(`Unknown: ${unknown.join(" ")}. Use nothing, --check, or --skip=<versions> --to=<folder>.`);
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const check = process.argv.includes("--check");
const skip = option("skip")?.split(",") ?? [];
const folder = option("to") ?? `${root}supabase/release`;
if (skip.length && !option("to")) throw new Error("Use --to=<folder> with --skip: supabase/release holds the scripts for live.");

// One thing that each version adds: a table, or a table and its column.
const ADDS = {
  20261221000000: "submissions", 20261221010000: "gmail_connections", 20261222000000: "gmail_connections.last_scanned_at", 20261223000000: "workspaces",
  20261224000000: "contacts.next_follow_up", 20261225000000: "interviews", 20261226000000: "invoices", 20261226100000: "app_errors",
  20261226200000: "contacts.gmail_read_at", 20261226300000: "gmail_suggestions", 20261226400000: "page_filters",
  20261227000000: "jobs.stage", 20261228000000: "jobs.more_links", 20261229000000: "resume_files",
  20261230000000: "submissions.duplicate_of", 20261230100000: "link_reads", 20261230200000: "saved_views",
};
const RELEASED = ["20261227000000", "20261228000000", "20261229000000", "20261230000000", "20261230100000", "20261230200000"].filter((v) => !skip.includes(v));
const files = readdirSync(`${root}supabase/migrations`).filter((f) => f.slice(0, 14) in ADDS).sort();
if (files.length !== Object.keys(ADDS).length) throw new Error("A migration is missing, or its version changed.");
const isNew = (f) => RELEASED.includes(f.slice(0, 14));

// ---------- the databases to compare ----------
const names = { before: `cosit_release_${process.pid}_before`, after: `cosit_release_${process.pid}_after`, trial: `cosit_release_${process.pid}_try` };
const psql = (db, args, input) => execFileSync("psql", ["-XAtq", "-d", db, "-v", "ON_ERROR_STOP=1", ...args], { cwd: root, input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, PGOPTIONS: "-c client_min_messages=error" } });
const json = (db, query) => JSON.parse(psql(db, ["-c", `select coalesce(json_agg(x), '[]') from (${query}) x`]));
// On Supabase, the tables belong to a role that is no superuser, and the SQL editor uses that role. So do these databases.
const owner = `cosit_release_${process.pid}`;
const defaults = readFileSync(`${root}supabase/tests/stub_auth.sql`, "utf8").split("\n").filter((l) => l.startsWith("alter default privileges"));
/** A database with the migrations given, and with the records of a file if one is given. */
function build(db, list, recordsFile) {
  psql("postgres", ["-c", `create database ${db}`]);
  psql(db, ["-f", "supabase/tests/stub_auth.sql", "-c", `grant create, usage on schema public, auth to ${owner}; grant all on auth.users to ${owner}; set role ${owner}; ${defaults.join("\n")}`,
    ...list.flatMap((f) => ["-f", `supabase/migrations/${f}`]), ...(recordsFile ? ["-f", recordsFile] : [])]);
}
const drop = () => psql("postgres", [...Object.values(names).flatMap((db) => ["-c", `drop database if exists ${db}`]), "-c", `drop role if exists ${owner}`]);

// ---------- fingerprints ----------
/** Every part of the structure as rows (part, object, item). `on` limits it to these tables, views and functions. */
function items(on) {
  const list = (all) => `array[${all.map((n) => `'${n}'`).join(", ")}]::text[]`;
  const table = on ? `and c.relname = any (${list(on.tables)})` : "";
  const fn = on ? `and p.proname = any (${list(on.functions)})` : "";
  const ours = "c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')";
  return `select 'tables and views' as part, c.relname::text as object, format('%s %s %s', c.relname, c.relkind, c.relrowsecurity) as item from pg_class c where ${ours} ${table}
  union all select 'columns', c.relname, format('%s.%s %s %s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity::text || a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid))
    from pg_class c join pg_attribute a on a.attrelid = c.oid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where ${ours} and a.attnum > 0 and not a.attisdropped ${table}
  union all select 'constraints', c.relname, format('%s %s %s', c.relname, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join pg_class c on c.oid = k.conrelid where ${ours} and k.contype <> 'n' ${table}
  union all select 'indexes', c.relname, i.indexdef from pg_indexes i join pg_class c on c.relname = i.tablename where i.schemaname = 'public' and ${ours} ${table}
  union all select 'view definitions', c.relname, format('%s %s %s', c.relname, c.reloptions, pg_get_viewdef(c.oid)) from pg_class c where ${ours} and c.relkind = 'v' ${table}
  union all select 'policies', c.relname, format('%s %s %s %s %s %s %s', l.tablename, l.policyname, l.permissive, l.roles, l.cmd, l.qual, l.with_check) from pg_policies l join pg_class c on c.relname = l.tablename where l.schemaname = 'public' and ${ours} ${table}
  union all select 'triggers', c.relname, format('%s %s', t.tgenabled, pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and ${ours} ${table}
  union all select 'functions', p.proname, replace(pg_get_functiondef(p.oid), chr(13), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' ${fn}
  union all select 'rights of signed-in people', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE']) r
    where ${ours} and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', c.oid, a.attnum, r) ${table}
  union all select 'rights of signed-in people', c.relname, format('%s DELETE', c.relname) from pg_class c where ${ours} and has_table_privilege('authenticated', c.oid, 'DELETE') ${table}
  union all select 'rights of signed-in people', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE') ${fn}
  union all select 'rights of visitors (anon)', c.relname, format('%s %s', c.relname, r) from pg_class c, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) r
    where ${ours} and has_table_privilege('anon', c.oid, r) ${table}
  union all select 'rights of visitors (anon)', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) r
    where ${ours} and a.attnum > 0 and not a.attisdropped and has_column_privilege('anon', c.oid, a.attnum, r) ${table}
  union all select 'rights of visitors (anon)', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE') ${fn}`;
}
const PARTS = ["tables and views", "columns", "constraints", "indexes", "view definitions", "policies", "triggers", "functions", "rights of signed-in people", "rights of visitors (anon)"];
const summed = (on) => `select part, count(*)::int as items, left(md5(string_agg(item, E'\\n' order by item collate "C")), 12) as print from (\n  ${items(on)}\n  ) i group by part`;

/** Tries the scripts on invented records, sent in one piece as the SQL editor does. */
async function rehearse(scripts) {
  const db = names.trial;
  build(db, files.filter((f) => !isNew(f)), "supabase/tests/release_before.sql");
  const run = async (name) => {
    const client = new pg.Client({ database: db });
    await client.connect();
    try {
      await client.query(`set role ${owner}`);
      const results = [await client.query(scripts[name])].flat();
      return results.at(-1).rows;
    } catch (e) {
      return e.message;
    } finally {
      await client.end();
    }
  };
  const expect = async (name, words, what) => {
    const got = await run(name);
    if (!JSON.stringify(got).includes(words)) throw new Error(`${name}, ${what}: expected "${words}" and got ${JSON.stringify(got)}`);
  };
  const structure = (d) => psql(d, ["-f", "supabase/tests/structure.sql"]);
  const columns = json(db, "select table_name as t, json_agg(column_name) as c from information_schema.columns c join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name where table_schema = 'public' group by 1 order by 1");
  /** Every record of every table that existed before, without the new columns. */
  const records = () => psql(db, columns.flatMap(({ t, c }) => ["-c", `select '${t}', count(*), md5(string_agg(x::text, ',' order by x::text)) from (select ${c.map((n) => `"${n}"`).join(", ")} from public."${t}") x`]));
  const [structureBefore, recordsBefore] = [structure(db), records()];
  const untouched = (what) => {
    if (structure(db) !== structureBefore || records() !== recordsBefore) throw new Error(`${what} changed something`);
  };

  await expect("submissions_check.sql", "NOT RELEASED YET", "before");
  // What breaks the database, what repairs it, and what both scripts must say.
  const broken = [
    ["another database", "alter table public.submissions rename to other", "alter table public.other rename to submissions", "This is not the COSIT database"],
    ["an earlier version is missing", "alter table public.page_filters rename to other", "alter table public.other rename to page_filters", "Earlier versions are missing: 20261226400000"],
    ["a part of it is there", "create table public.link_reads ()", "drop table public.link_reads", "Already on this database: 20261230100000"],
    ["two active submissions", `alter table public.submissions disable trigger user; drop index public.submissions_job_vendor_uniq;
      insert into public.submissions (id, workspace_id, user_id, job_id, vendor_id, status) select 'dddddddd-0000-4000-8000-000000000001', workspace_id, user_id, job_id, vendor_id, 'prospect' from public.submissions where vendor_id is not null and status = 'interviewing' and candidate_id is null limit 1`,
      `delete from public.submissions where id = 'dddddddd-0000-4000-8000-000000000001'; alter table public.submissions enable trigger user;
      create unique index submissions_job_vendor_uniq on public.submissions (job_id, vendor_id) where vendor_id is not null and candidate_id is null`, "1 job(s) have more than one active submission"],
    ["a structure nobody expects", "alter table public.jobs add column surprise text", "alter table public.jobs drop column surprise", "not as expected before the release: columns"],
  ];
  for (const [what, hurt, repair, words] of broken) {
    psql(db, ["-c", hurt]);
    for (const name of ["submissions_trial.sql", "submissions_apply.sql"]) await expect(name, words, what);
    psql(db, ["-c", repair]);
    untouched(what);
  }

  await expect("submissions_trial.sql", "TRIAL OK, nothing saved. users ", "trial run");
  untouched("The trial run");
  await expect("submissions_check.sql", "NOT RELEASED YET", "after the trial run");

  await expect("submissions_apply.sql", "APPLIED. Now run", "apply");
  await expect("submissions_check.sql", "RELEASED, all as expected", "after the release");
  if (records() !== recordsBefore) throw new Error("The release changed records.");
  const [saved, wanted] = [structure(db), structure(names.after)];
  if (saved !== wanted) throw new Error("The release script and the migrations give different structures.");
  const stages = json(db, "select stage, exists (select 1 from public.submissions s where s.job_id = j.id) as submitted, count(*) from public.jobs j group by 1, 2 order by 1, 2");
  if (stages.some((x) => (x.stage === "approved") !== x.submitted)) throw new Error(`Jobs have the wrong stage: ${JSON.stringify(stages)}`);
  for (const name of ["submissions_trial.sql", "submissions_apply.sql"]) await expect(name, "STOPPED, nothing changed. Already on this database", "a second time");
  if (structure(db) !== saved || records() !== recordsBefore) throw new Error("The second run changed something.");
  console.log("Release scripts passed: trial run, release, a second run, and 5 databases that they must refuse");
}

try {
  psql("postgres", ["-c", `create role ${owner} nologin bypassrls`]);
  build(names.before, files.filter((f) => !isNew(f)));
  build(names.after, files);

  // What the release touches: every table, view and function with something added, changed or gone.
  const key = (x) => JSON.stringify([x.part, x.object, x.item]);
  const [old, now] = [json(names.before, items()), json(names.after, items())];
  const [oldKeys, nowKeys] = [new Set(old.map(key)), new Set(now.map(key))];
  const changed = [...old.filter((x) => !nowKeys.has(key(x))), ...now.filter((x) => !oldKeys.has(key(x)))];
  const functions = [...new Set(now.concat(old).filter((x) => x.part === "functions").map((x) => x.object))];
  const touched = [...new Set(changed.map((x) => x.object))].sort();
  const on = { tables: touched.filter((n) => !functions.includes(n)), functions: touched.filter((n) => functions.includes(n)) };

  // A visitor may report an error, and nothing else.
  const open = now.filter((x) => x.part === "rights of visitors (anon)" && touched.includes(x.object)).map((x) => x.item);
  if (open.join() !== "record_error(text,text,text)") throw new Error(`Visitors would have rights they should not have: ${open.join(", ")}`);

  const print = (db) => new Map(json(db, summed(on)).map((x) => [x.part, `${x.items} ${x.print}`]));
  const [before, after] = [print(names.before), print(names.after)];
  const expected = PARTS.map((p, i) => `(${i + 1}, '${p}', '${before.get(p) ?? "0"}', '${after.get(p) ?? "0"}')`).join(",\n    ");
  const compared = `expected(n, part, before, after) as (values\n    ${expected}\n  ), found as (${summed(on)}\n  ), compared as (
    select e.*, coalesce(f.items || ' ' || f.print, '0') as now from expected e left join found f using (part))`;

  // ---------- the scripts ----------
  const has = (thing) => {
    const [t, c] = thing.split(".");
    return c ? `exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = '${t}' and column_name = '${c}')` : `to_regclass('public.${t}') is not null`;
  };
  const versions = Object.entries(ADDS).map(([v, thing]) => `    ('${v}', ${RELEASED.includes(v)}, ${has(thing)})`).join(",\n");
  const differs = (column) => `  with ${compared}
  select string_agg(part, ', ' order by n) into bad from compared where now <> ${column};`;
  const records = `select format('users %s, companies %s, contacts %s, jobs %s, submissions %s, tasks %s, activities %s, interviews %s',
    (select count(*) from auth.users), (select count(*) from public.companies), (select count(*) from public.contacts), (select count(*) from public.jobs),
    (select count(*) from public.submissions), (select count(*) from public.tasks), (select count(*) from public.activities), (select count(*) from public.interviews))`;
  // Every record is still there, and none got a new "last updated". Only of the tables that are locked, because others may change meanwhile.
  const kept = `select md5(concat(${["companies", "contacts", "jobs", "submissions", "interviews", "activities"].map((t) => `(select string_agg(id::text || ${t === "activities" ? "created_at" : "updated_at"}::text, ',' order by id) from public.${t})`).join(", ")}))`;

  const start = `begin;
-- Give up instead of making people wait: 5 seconds for a table that someone is using, 60 seconds for one step.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$ declare there text; missing text; n bigint; begin
  if current_setting('server_version_num')::int < 150000 then raise exception 'STOPPED, nothing changed. This needs Postgres 15 or newer.'; end if;
  if to_regclass('public.submissions') is null or to_regclass('public.companies') is null or to_regclass('auth.users') is null then
    raise exception 'STOPPED, nothing changed. This is not the COSIT database. Check the project at the top of the page.';
  end if;
  with v(version, is_new, is_there) as (values
${versions})
  select string_agg(version, ', ' order by version) filter (where is_new and is_there), string_agg(version, ', ' order by version) filter (where not is_new and not is_there) into there, missing from v;
  if there is not null then raise exception 'STOPPED, nothing changed. Already on this database: %. ${RELEASED.length} versions belong to this release. Run submissions_check.sql to see the state.', there; end if;
  if missing is not null then raise exception 'STOPPED, nothing changed. Earlier versions are missing: %. Apply those first.', missing; end if;
  -- The only new rule that a saved record could break. All other new rules are on new columns.
  select count(*) into n from (select 1 from public.submissions where candidate_id is null and status not in ('rejected', 'withdrawn') group by job_id, vendor_id having count(*) > 1) x;
  if n > 0 then raise exception 'STOPPED, nothing changed. % job(s) have more than one active submission through the same vendor, or more than one active direct application. Withdraw all but one, then try again.', n; end if;
end $$;
-- All tables at once, records before what they belong to, so that this waits here or not at all.
lock table public.interviews, public.submissions, public.contacts, public.jobs, public.companies in access exclusive mode;
lock table public.activities, public.workspaces in share row exclusive mode;
do $$ declare bad text; begin
${differs("before")}
  if bad is not null then raise exception 'STOPPED, nothing changed. This database is not as expected before the release: %. Run submissions_check.sql.', bad; end if;
  perform set_config('cosit.records', (${records}), true), set_config('cosit.kept', (${kept}), true);
end $$;
`;
  const body = files.filter(isNew).map((f) => `-- ===== ${f.replace(/\.sql$/, "")}\n${readFileSync(`${root}supabase/migrations/${f}`, "utf8").split("\n").filter((l) => !/^(begin|commit);$/.test(l)).join("\n")}`).join("");
  const verify = `-- ===== check, still before anything is saved
do $$ declare bad text; begin
${differs("after")}
  if bad is not null then raise exception 'STOPPED, nothing changed. The result is not as expected: %.', bad; end if;
  if current_setting('cosit.kept') <> (${kept}) then raise exception 'STOPPED, nothing changed. Records changed that should not.'; end if;
end $$;
`;
  const made = "Made by scripts/release-sql.mjs from the migrations. Do not edit.";
  const scripts = {
    "submissions_trial.sql": `-- TRIAL RUN: applies everything, then stops on purpose so that nothing is saved. It must end with "TRIAL OK, nothing saved". ${made}
${start}${body}${verify}do $$ begin
  raise exception 'TRIAL OK, nothing saved. %', current_setting('cosit.records');
end $$;
commit;
`,
    "submissions_apply.sql": `-- APPLIES THE RELEASE. Only after a backup and a trial run that ended with "TRIAL OK, nothing saved". ${made}
${start}${body}${verify}notify pgrst, 'reload schema';
commit;
select case when ${has(ADDS[RELEASED.at(-1)])} then 'APPLIED. Now run submissions_check.sql.' else 'NOT APPLIED, nothing changed.' end as result, (${records}) as records;
`,
    "submissions_check.sql": `-- Compares the database with what is expected before and after the release. Reads only, and shows no records. ${made}
with ${compared}
select part, now, expected_before, expected_after, result from (
  select n, part, now, before as expected_before, after as expected_after,
    case when now = after and now = before then 'OK, the same before and after' when now = after then 'OK, as after the release' when now = before then 'as before the release' else 'DIFFERENT' end as result
  from compared
  union all select 99, 'ALL', '', '', '', case when bool_and(now = after) then 'RELEASED, all as expected' when bool_and(now = before) then 'NOT RELEASED YET, as expected before the trial run' else 'STOP: ask before you go on' end from compared
) x order by n;
`,
  };
  if (!check) {
    mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(scripts)) writeFileSync(`${folder}/${name}`, text);
    console.log(`Written to ${folder}: ${Object.keys(scripts).join(", ")}. ${on.tables.length} tables and views, ${on.functions.length} functions.`);
  } else {
    for (const [name, text] of Object.entries(scripts)) {
      if (readFileSync(`${folder}/${name}`, "utf8") !== text) throw new Error(`supabase/release/${name} no longer matches the migrations. Run: node scripts/release-sql.mjs`);
    }
    await rehearse(scripts);
  }
} finally {
  drop();
}
