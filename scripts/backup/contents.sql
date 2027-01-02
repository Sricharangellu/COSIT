-- Writes a list of what a database holds: per table the number of rows and a sum over all rows, per sequence its value, per trigger whether it is
-- on. No record is shown. Two databases with the same list hold the same data. structure.sql does the same for tables, rules and rights.
set timezone = 'UTC';
set datestyle = 'ISO, YMD';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';
set search_path = '';
set row_security = off; -- an error instead of a silently shorter list
-- The unusual name keeps a column with the same name as the table alias from being read instead of the whole row.
select pg_catalog.format($q$select 'rows', %L, count(*), coalesce(sum(('x' || left(md5(cosit_whole_row::text), 15))::bit(60)::bigint::numeric), 0) from only %I.%I cosit_whole_row$q$,
    n.nspname || '.' || c.relname, n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and c.relpersistence <> 't' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
    and not exists (select from pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  order by (n.nspname || '.' || c.relname) collate "C" \gexec
\ir sequences.sql
select 'trigger', t.tgrelid::regclass, t.tgname, t.tgenabled from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and (c.relnamespace = 'public'::regnamespace or t.tgfoid in (select oid from pg_proc where pronamespace = 'public'::regnamespace))
  order by t.tgrelid::regclass::text collate "C", t.tgname collate "C";
