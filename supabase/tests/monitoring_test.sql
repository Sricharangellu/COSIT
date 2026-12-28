-- The error list and the health question. Run by scripts/test-db.sh.
begin;
create function pg_temp.refused(q text) returns void language plpgsql as $$ begin
  begin execute q; exception when insufficient_privilege then return; end;
  raise exception 'not refused: %', q;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

do $$ begin assert public.health(), 'healthy without errors'; end $$;

-- ---------- nobody gets at the table, everyone may report ----------
do $$ declare r text; q text; begin
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set local role %I', r);
    foreach q in array array['select * from public.app_errors', 'insert into public.app_errors (place, code) values (''x'', ''y'')',
      'update public.app_errors set count = 0', 'delete from public.app_errors', 'truncate public.app_errors'] loop
      perform pg_temp.refused(q);
    end loop;
    perform public.record_error('sign up', '23505', '0a1b2c3d');
    perform public.health();
    reset role;
  end loop;
  assert (select count(*) from public.app_errors where place = 'sign up' and code = '23505' and reference = '0a1b2c3d') = 2;
end $$;

-- ---------- nothing personal gets in ----------
truncate public.app_errors;
select public.record_error('Ann Smith cannot log in', 'ann@test.invalid', 'token abc123');
select public.record_error('render /app/jobs/0a1b2c3d-0000-4000-8000-000000000000', 'Ann Smith', '0a1b2c3d ');
select public.record_error('render /app?email=ann', E'TypeError\nAnn', E'12345678\nAnn');
select public.record_error(null, null, null);
do $$ begin
  assert (select count(*) from public.app_errors) = 4;
  assert not exists (select 1 from public.app_errors where place <> 'other' or code <> 'unknown' or reference is not null), 'only known formats';
end $$;
truncate public.app_errors;
select public.record_error('render /app/jobs/[id]', 'TypeError', '1234567890');
select public.record_error('route /(auth)/reset-password', 'unknown', '1234567890@E394');
select public.record_error('render /', 'unknown');
do $$ begin assert (select array_agg(place || '|' || code || '|' || coalesce(reference, '') order by id) from public.app_errors)
  = array['render /app/jobs/[id]|TypeError|1234567890', 'route /(auth)/reset-password|unknown|1234567890@E394', 'render /|unknown|']; end $$;

-- ---------- the limit, the alarm and the 30 days ----------
truncate public.app_errors;
insert into public.app_errors (happened_at, place, code) values (now() - interval '31 days', 'export', 'old'), (now() - interval '29 days', 'export', 'kept');
do $$ begin
  for i in 1..9 loop perform public.record_error('export', '57014'); end loop;
  assert public.health(), 'nine errors are no alarm';
  perform public.record_error('export', '57014');
  assert not public.health(), 'ten are';
  assert (select array_agg(code order by id) from public.app_errors where code in ('old', 'kept')) = array['kept'], 'older than 30 days is gone';
  for i in 11..10000 loop perform public.record_error('export', '57014'); end loop;
  assert (select count(*) from public.app_errors where code = '57014') = 200, 'at most 200 rows an hour';
  assert (select sum(count) from public.app_errors where code = '57014') = 10000, 'the rest is counted';
  update public.app_errors set happened_at = happened_at - interval '2 hours';
  assert public.health(), 'the alarm ends two hours after the last error';
end $$;
rollback;
\echo 'Monitoring tests passed'
