-- Fingerprints of the structure, access rules and rights in `public`. Reads only and shows no records. Run it on two databases:
-- a line that differs names the part that differs. Compare databases with the same default rights and the same place for extensions.
with items(part, item) as (
  select 'columns', format('%s.%s %s %s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity::text || a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid))
    from pg_class c join pg_attribute a on a.attrelid = c.oid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v') and a.attnum > 0 and not a.attisdropped
  union all select 'constraints', format('%s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0
  union all select 'indexes', indexdef from pg_indexes where schemaname = 'public'
  union all select 'views', format('%s %s %s', c.relname, c.reloptions, pg_get_viewdef(c.oid)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
  union all select 'policies', format('%s %s %s %s %s %s %s', tablename, policyname, permissive, roles, cmd, qual, with_check) from pg_policies where schemaname = 'public'
  union all select 'row security', format('%s %s %s', relname, relrowsecurity, relforcerowsecurity) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p')
  union all select 'functions', replace(pg_get_functiondef(oid), chr(13), '') from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'
  union all select 'triggers', pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not tgisinternal
    and (c.relnamespace = 'public'::regnamespace or t.tgfoid in (select oid from pg_proc where pronamespace = 'public'::regnamespace))
  union all select 'enums', format('%s %s %s', enumtypid::regtype, enumsortorder, enumlabel) from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typnamespace = 'public'::regnamespace
  union all select 'table rights ' || r, format('%s %s', c.relname, p) from pg_class c, unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v') and has_table_privilege(r, c.oid, p)
  union all select 'column rights ' || r, format('%s.%s %s', c.relname, a.attname, p) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE']) p
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v') and a.attnum > 0 and not a.attisdropped and has_column_privilege(r, c.oid, a.attnum, p)
  union all select 'sequence rights ' || r, format('%s %s', c.relname, p) from pg_class c, unnest(array['anon','authenticated']) r, unnest(array['USAGE','SELECT','UPDATE']) p
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(r, c.oid, p)
  union all select 'function rights ' || r, p.oid::regprocedure::text from pg_proc p, unnest(array['anon','authenticated']) r where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'EXECUTE')
)
select part, count(*) as items, left(md5(string_agg(item, E'\n' order by item collate "C")), 12) as fingerprint from items group by part order by part collate "C";
