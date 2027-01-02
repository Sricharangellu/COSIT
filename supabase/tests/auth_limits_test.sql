-- The limits on tries to sign in, sign up, and reset or change a password. Run with scripts/test-db.sh.
\set ON_ERROR_STOP on
\pset tuples_only on
\o /dev/null
begin;
-- Codes as the app sends them: 64 characters that say nothing.
create function pg_temp.code(t text) returns text language sql as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;
create function pg_temp.try(kind text, visitor text, account text, proof text default 'right') returns integer language sql as $$
  select public.take_auth_try(proof, kind, pg_temp.code(visitor), pg_temp.code(account)) $$;
-- The answers of `n` tries, the same ones counted together, such as {"0": 10, "wait": 2}.
create function pg_temp.tries(n int, kind text, visitor text, account text) returns jsonb language plpgsql as $$
declare got jsonb := '{}'; a int; k text;
begin
  for i in 1..n loop
    a := pg_temp.try(kind, visitor, replace(account, '#', i::text));
    k := case when a > 0 then 'wait' else a::text end;
    got := got || jsonb_build_object(k, coalesce((got ->> k)::int, 0) + 1);
  end loop;
  return got;
end $$;
create function pg_temp.refused(sql text, code text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlstate <> code then raise exception 'Wrong refusal for [%]: % %', sql, sqlstate, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

set local role anon;
do $$ begin assert pg_temp.try('sign_in', 'v', 'a') is null, 'nothing is counted until the key is stored'; end $$;
reset role;
do $$ begin assert not exists (select 1 from public.auth_tries), 'and nothing is written'; end $$;
insert into public.auth_limit_key (digest) values (pg_temp.code('right'));
select pg_temp.refused($q$insert into public.auth_limit_key (only_one, digest) values (false, repeat('a', 64))$q$, '23514');
select pg_temp.refused($q$update public.auth_limit_key set digest = 'the key itself'$q$, '23514');

-- ---------- who can ask ----------
set local role anon;
select pg_temp.refused($q$select * from public.auth_tries$q$, '42501'), pg_temp.refused($q$select * from public.auth_limit_key$q$, '42501');
select pg_temp.refused($q$insert into public.auth_tries values ('x', now(), 1)$q$, '42501'), pg_temp.refused($q$delete from public.auth_limit_key$q$, '42501');
select pg_temp.refused($q$select pg_temp.try('sign_in', 'v', 'a', 'wrong')$q$, '42501'), pg_temp.refused($q$select pg_temp.try('sign_in', 'v', 'a', null)$q$, '42501');
select pg_temp.refused($q$select pg_temp.try('other', 'v', 'a')$q$, '22023'), pg_temp.refused($q$select pg_temp.try(null, 'v', 'a')$q$, '22023');
select pg_temp.refused($q$select pg_temp.try('sign_in', 'v', null)$q$, '22023'), pg_temp.refused($q$select pg_temp.try('password', null, null)$q$, '22023');
select pg_temp.refused($q$select public.take_auth_try('right', 'sign_in', null, 'ann@test.invalid')$q$, '22023');
select pg_temp.refused($q$select public.take_auth_try('right', 'sign_in', '203.0.113.7', repeat('a', 64))$q$, '22023');
set local role authenticated;
select pg_temp.refused($q$select pg_temp.try('sign_in', 'v', 'a')$q$, '42501'), pg_temp.refused($q$select * from public.auth_tries$q$, '42501');
reset role;
do $$ begin assert not exists (select 1 from public.auth_tries), 'a refused question writes nothing'; end $$;

-- ---------- the limits ----------
set local role anon;
do $$ begin
  assert pg_temp.tries(12, 'sign_in', 'home', 'ann') = '{"0": 10, "wait": 2}', 'ten tries for one person from one place';
  assert pg_temp.try('sign_in', 'home', 'ann') between 890 and 900, 'and then the seconds until the first one is 15 minutes old';
  assert pg_temp.tries(1, 'sign_in', 'work', 'ann') = '{"0": 1}', 'the person can still sign in from elsewhere';
  assert pg_temp.tries(60, 'sign_in', 'home', 'ann') = '{"wait": 60}' and pg_temp.tries(3, 'sign_in', 'home', 'bo') = '{"0": 3}', 'and others from the same place, whatever the first one does';
  assert pg_temp.tries(40, 'sign_in', 'guesser', 'person #') = '{"0": 30, "wait": 10}', 'one place cannot try many people';
  assert pg_temp.tries(7, 'sign_up', 'home', 'ann') = '{"0": 5, "wait": 2}' and pg_temp.tries(40, 'sign_up', 'fair', 'new #') = '{"0": 30, "wait": 10}', 'sign-up';
  assert pg_temp.tries(7, 'reset', 'home', 'ann') = '{"0": 5, "wait": 2}' and pg_temp.tries(12, 'reset', 'sender', 'person #') = '{"0": 10, "wait": 2}', 'reset';
  assert pg_temp.tries(1, 'reset', 'work', 'ann') = '{"0": 1}', 'nobody can keep someone else from asking for a link';
  assert pg_temp.tries(22, 'reset_link', 'home', null) = '{"0": 20, "wait": 2}', 'a new password from a link';
  assert pg_temp.tries(12, 'password', null, 'ann') = '{"0": 10, "wait": 2}', 'the current password';
  assert pg_temp.tries(50, 'sign_in', null, 'unknown place') = '{"0": 50}', 'without an address only the count for the account is left';
end $$;
-- Many places guess at one account: reported once, never refused.
do $$ declare got int[]; begin
  select array_agg(pg_temp.try('sign_in', 'place ' || i, 'target') order by i) into got from generate_series(1, 110) i;
  assert array_positions(got, -1) = array[101] and array_length(array_positions(got, 0), 1) = 109, 'the 101st try is reported, and all go on';
end $$;
reset role;

select public.record_error('sign in', 'many_tries_for_one_account', null), public.record_error('sign in', 'auth_limit_not_set_up', null), public.record_error('sign in', 'no_visitor_address', null);
do $$ begin
  assert (select count(*) from public.app_errors where code in ('many_tries_for_one_account', 'auth_limit_not_set_up', 'no_visitor_address')) = 3, 'the list of errors knows these by name';
end $$;

-- ---------- time ----------
do $$ begin
  assert (select max(tries) from public.auth_tries where bucket like 'sign_in both %') = 10, 'above the limit nothing is counted, so waiting helps';
  assert not exists (select 1 from public.auth_tries where bucket ~ '(ann|home|target)'), 'only codes are stored';
end $$;
update public.auth_tries set started_at = started_at - interval '15 minutes';
do $$ begin
  assert pg_temp.tries(11, 'sign_in', 'home', 'ann') = '{"0": 10, "wait": 1}', 'a new window starts at one';
  assert pg_temp.tries(1, 'sign_up', 'home', 'ann') = '{"wait": 1}', 'a longer one still runs';
end $$;
update public.auth_tries set started_at = now() - interval '2 days';
insert into public.auth_tries select 'old ' || i, now() - interval '3 days', 1 from generate_series(1, 150) i;
do $$ declare before int := (select count(*) from public.auth_tries); begin
  assert pg_temp.try('password', null, 'cleaner') = 0;
  assert (select count(*) from public.auth_tries) = before + 1 - 100, 'each try deletes up to 100 old rows';
  assert (select count(*) from public.auth_tries where bucket like 'old %') = 50, 'the oldest first';
end $$;
delete from public.auth_limit_key;
do $$ begin assert pg_temp.try('sign_in', 'home', 'ann') is null, 'without the key it is off again'; end $$;
rollback;
\o
\echo 'Sign-in limit tests passed'
