-- The next value of each counter in public, for contents.sql. Read before the dump, each line starts with "sequence-before".
\if :{?before} \else \set before sequence \endif
select pg_catalog.format($q$select %L, %L, last_value::numeric + is_called::int from %I.%I$q$, :'before', n.nspname || '.' || c.relname, n.nspname, c.relname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'S' and n.nspname = 'public'
    and not exists (select from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  order by c.relname collate "C" \gexec
