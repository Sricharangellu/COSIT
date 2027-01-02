-- Deleting one's own account. Run with scripts/test-db.sh, which also tests two connections at the same moment.
\set ON_ERROR_STOP on
\pset tuples_only on
\o /dev/null
begin;
create temp table people (name text primary key, id uuid not null default gen_random_uuid(), session uuid not null default gen_random_uuid());
insert into people (name) values ('ann'), ('bob'), ('mia'), ('max'), ('eve'), ('sam');
insert into auth.users (id, email, email_confirmed_at) select id, name || '@delete.invalid', case when name <> 'sam' then now() end from people;
insert into auth.sessions (id, user_id) select session, id from people;
create temp table kept (name text primary key, value text); -- to compare with later
grant select on people, kept to authenticated, anon;
create function pg_temp.who(n text) returns uuid language sql as $$ select id from people where name = n $$;
-- Signs someone in, with the claims as Supabase sends them. `how` replaces parts of them.
create function pg_temp.act_as(n text, how jsonb default '{}') returns void language sql as $$
  select set_config('request.jwt.claims', (jsonb_build_object('sub', p.id, 'session_id', p.session, 'role', 'authenticated', 'aal', 'aal1',
    'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', floor(extract(epoch from clock_timestamp()))::bigint))) || how)::text, true),
    set_config('role', 'authenticated', true) from people p where p.name = n $$;
create function pg_temp.way(method text, seconds_ago int) returns jsonb language sql as $$
  select jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', method, 'timestamp', floor(extract(epoch from clock_timestamp()))::bigint - seconds_ago))) $$;
create function pg_temp.refused(code text, why text) returns void language plpgsql as $$
begin
  begin perform public.delete_my_account();
  exception when others then
    if sqlstate <> code then raise exception '%: % %', why, sqlstate, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', why;
end $$;

-- ---------- what Ann and Bob have ----------
create function pg_temp.fill(n text) returns void language plpgsql as $$
declare v uuid; c uuid; j uuid;
begin
  perform pg_temp.act_as(n);
  insert into public.companies (name, kind) values ('Vendor', 'vendor') returning id into v;
  insert into public.contacts (full_name, email, company_id) values ('Recruiter', 'r@x.invalid', v) returning id into c;
  insert into public.jobs (title, end_client_id) values ('Job', v) returning id into j;
  insert into public.submissions (job_id, vendor_id, recruiter_id, status, submitted_at) values (j, v, c, 'submitted', now());
  insert into public.tasks (title) values ('Call');
  insert into public.gmail_connections (google_email, refresh_token_enc) values (n || '@gmail.invalid', 'sealed ' || n);
  insert into public.page_filters (page, period, date_field) values ('gmail_suggestions', 'last:30', 'last_email');
  insert into public.companies (name) values ('Deleted before');
  delete from public.companies where name = 'Deleted before';
  reset role;
end $$;
-- How many rows of all tables belong to someone, by workspace or by person.
create function pg_temp.owned(n text) returns jsonb language plpgsql as $$
declare got jsonb := '{}'; c record; k int; ws uuid;
begin
  select id into ws from public.workspaces where type = 'personal' and created_by = pg_temp.who(n);
  ws := coalesce(ws, (select value::uuid from kept where name = n));
  for c in select a.attrelid::regclass::text as t, a.attname as col, case when a.attname = 'workspace_id' then ws else pg_temp.who(n) end as v
    from pg_attribute a join pg_class r on r.oid = a.attrelid and r.relkind = 'r'
    where r.relnamespace in ('public'::regnamespace, 'auth'::regnamespace) and a.atttypid = 'uuid'::regtype and not a.attisdropped
      and (a.attname = 'workspace_id' or exists (select 1 from pg_constraint f where f.contype = 'f' and f.conrelid = a.attrelid and f.confrelid = 'auth.users'::regclass and f.conkey = array[a.attnum])
        or (r.oid in ('auth.users'::regclass) and a.attname = 'id'))
  loop
    execute format('select count(*) from %s where %I = %L', c.t, c.col, c.v) into k;
    if k > 0 then got := got || jsonb_build_object(c.t || '.' || c.col, k); end if;
  end loop;
  return got;
end $$;
select pg_temp.fill('ann');
select pg_temp.fill('bob');
insert into kept select name, (select w.id::text from public.workspaces w where w.type = 'personal' and w.created_by = people.id) from people;
insert into kept values ('bob has', pg_temp.owned('bob')::text), ('ann has', pg_temp.owned('ann')::text);
do $$ begin
  assert (select count(*) from jsonb_object_keys((select value::jsonb from kept where name = 'ann has'))) > 12, 'the check sees the tables: ' || (select value from kept where name = 'ann has');
end $$;

-- ---------- who may not ----------
do $$ begin
  assert not has_function_privilege('anon', 'public.delete_my_account()', 'execute'), 'visitors cannot call it';
  assert not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.delete_my_account()'::regprocedure and a.grantee = 0), 'nor can everyone';
  assert (select prosecdef and 'search_path=""' = any (proconfig) from pg_proc where oid = 'public.delete_my_account()'::regprocedure), 'and it looks nowhere else';
end $$;
select pg_temp.act_as('ann', pg_temp.way('password', 130)), pg_temp.refused('28000', 'the password was typed too long ago');
select pg_temp.act_as('ann', pg_temp.way('password', -60)), pg_temp.refused('28000', 'a time in the future');
select pg_temp.act_as('ann', pg_temp.way('otp', 1)), pg_temp.refused('28000', 'a link from an email');
select pg_temp.act_as('ann', pg_temp.way('recovery', 1)), pg_temp.refused('28000', 'a reset link');
select pg_temp.act_as('ann', '{"amr": null}'), pg_temp.refused('28000', 'no way of signing in');
select pg_temp.act_as('ann', '{"amr": "password"}'), pg_temp.refused('28000', 'not a list');
select pg_temp.act_as('ann', '{"amr": ["password"]}'), pg_temp.refused('28000', 'no time');
select pg_temp.act_as('ann', '{"amr": [{"method": "password"}]}'), pg_temp.refused('28000', 'no time either');
select pg_temp.act_as('ann', '{"amr": [{"method": "password", "timestamp": "now"}]}'), pg_temp.refused('28000', 'not a time');
select pg_temp.act_as('ann', jsonb_build_object('session_id', null)), pg_temp.refused('28000', 'no session');
select pg_temp.act_as('ann', jsonb_build_object('session_id', gen_random_uuid())), pg_temp.refused('28000', 'a session that has ended');
select pg_temp.act_as('ann', jsonb_build_object('session_id', (select session from people where name = 'bob'))), pg_temp.refused('28000', 'the session of someone else');
select pg_temp.act_as('ann', jsonb_build_object('sub', null)), pg_temp.refused('28000', 'nobody');
reset role;
-- A second step: an unfinished one does not count.
insert into auth.mfa_factors (user_id, status) values (pg_temp.who('bob'), 'verified');
select pg_temp.act_as('bob'), pg_temp.refused('CD002', 'without the second step');
select pg_temp.act_as('bob', '{"aal": null}'), pg_temp.refused('CD002', 'a token that does not say');
reset role;
delete from auth.mfa_factors;
insert into auth.mfa_factors (user_id, status) values (pg_temp.who('ann'), 'unverified');

-- ---------- companies ----------
-- Mia owns one. Max was invited, joined and left. Eve never joined, but a commission names her.
create function pg_temp.invite(n text) returns void language plpgsql as $$
declare link text;
begin
  perform pg_temp.act_as('mia');
  link := public.invite_member((select value::uuid from kept where name = 'org'), n || '@delete.invalid', 'admin');
  reset role;
  insert into kept values (n || ' link', link);
end $$;
select pg_temp.act_as('mia');
create temp table org on commit drop as select public.create_workspace('organization', 'Company') as id;
reset role;
insert into kept select 'org', id::text from org;
select pg_temp.invite('max'), pg_temp.invite('ann');
select pg_temp.act_as('max'), public.accept_invitation((select value from kept where name = 'max link'));
select pg_temp.refused('CD001', 'a member');
select public.remove_member((select value::uuid from kept where name = 'org'), pg_temp.who('max'));
select pg_temp.refused('CD001', 'someone who left: the log says what they did');
select pg_temp.act_as('mia'), pg_temp.refused('CD001', 'the only owner');
reset role;
do $$ begin
  assert (select count(*) from public.audit_logs where actor_id = pg_temp.who('max')) = 2, 'the log still names who left';
  assert exists (select 1 from public.invitations where email = 'max@delete.invalid'), 'a refusal undoes what came before it';
end $$;
-- Nobody writes these tables directly, so the test leaves out the placement they belong to.
set local session_replication_role = replica;
insert into public.placement_terms (workspace_id, placement_id, effective_from, bill_cents, pay_cents, commission_to)
  select id, gen_random_uuid(), '2026-01-01', 10000, 5000, pg_temp.who('eve') from org;
set local session_replication_role = origin;
select pg_temp.act_as('eve'), pg_temp.refused('CD001', 'named in rates');
reset role;
delete from public.placement_terms where commission_to = pg_temp.who('eve');
set local session_replication_role = replica;
insert into public.work_entries (workspace_id, placement_id, kind, period_start, period_end, commission_to, status)
  select id, gen_random_uuid(), 'hours', '2026-01-01', '2026-01-07', pg_temp.who('eve'), 'void' from org;
set local session_replication_role = origin;
select pg_temp.act_as('eve'), pg_temp.refused('CD001', 'named in a commission, even a cancelled one');
reset role;

-- ---------- it works ----------
select pg_temp.act_as('ann');
do $$ begin assert public.delete_my_account() = 'sealed ann', 'the answer is the sealed Gmail token'; end $$;
select pg_temp.refused('28000', 'a second time: the session went too');
do $$ begin
  assert not exists (select 1 from public.companies) and not exists (select 1 from public.submissions), 'an old token finds nothing';
  begin insert into public.companies (name) values ('Too late'); raise exception 'saved without an account';
  exception when insufficient_privilege or foreign_key_violation or not_null_violation then null; end;
end $$;
reset role;
do $$ begin
  assert pg_temp.owned('ann') = '{}', 'left behind: ' || pg_temp.owned('ann')::text;
  assert not exists (select 1 from public.workspaces where id::text = (select value from kept where name = 'ann')), 'the workspace is gone';
  assert not exists (select 1 from public.invitations where email = 'ann@delete.invalid'), 'an open invitation is gone';
  assert pg_temp.owned('bob') = (select value::jsonb from kept where name = 'bob has'), 'Bob keeps everything';
  assert exists (select 1 from public.workspaces where id::text = (select value from kept where name = 'org')), 'the company stays';
end $$;
-- Without Gmail, records, a workspace or a confirmed address. An invitation to an address that nobody confirmed stays.
select pg_temp.invite('sam');
delete from public.workspaces where type = 'personal' and created_by = pg_temp.who('sam');
select pg_temp.act_as('sam');
do $$ begin assert public.delete_my_account() is null, 'no Gmail, no token'; end $$;
reset role;
do $$ begin
  assert pg_temp.owned('sam') = '{}' and exists (select 1 from public.invitations where email = 'sam@delete.invalid'), 'an empty account';
end $$;
rollback;
\o
\echo 'Account deletion tests passed'
