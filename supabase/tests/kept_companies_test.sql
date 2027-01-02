-- The vendor and the client of a submission that was sent stay. Run with scripts/test-db.sh, which also tests two connections at once.
\set ON_ERROR_STOP on
\pset tuples_only on
\o /dev/null
begin;
create function pg_temp.act_as(who text, scope text default 'personal') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = who || '@test.invalid'), true);
  perform set_config('request.headers', json_build_object('x-workspace', scope)::text, true);
  set local role authenticated;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(key text) returns uuid language sql as $$ select v from t where k = key $$;
create function pg_temp.company(key text, ws uuid) returns void language sql as $$
  with c as (insert into public.companies (user_id, workspace_id, name) values (auth.uid(), ws, 'Kept ' || key) returning id) insert into t select key, id from c $$;
create function pg_temp.job(key text, ws uuid, client text) returns void language sql as $$
  with j as (insert into public.jobs (user_id, workspace_id, title, end_client_id) values (auth.uid(), ws, 'Kept ' || key, pg_temp.v(client)) returning id) insert into t select key, id from j $$;
-- Whether the company is refused, with the whole message. Deletes it when it is not.
create function pg_temp.kept(key text) returns text language plpgsql as $$
declare gone int;
begin
  delete from public.companies where id = pg_temp.v(key);
  get diagnostics gone = row_count;
  return case gone when 1 then 'deleted' else 'not found' end;
exception when sqlstate 'P0001' then return sqlerrm;
end $$;

insert into auth.users (email) select n || '@test.invalid' from unnest(array['kept-ann', 'kept-bo', 'kept-org']) n;
select pg_temp.act_as('kept-ann');
insert into t values ('ws', public.personal_workspace());
select pg_temp.company(k, pg_temp.v('ws')) from unnest(array['vendor', 'client', 'unsent vendor', 'unsent client', 'unused']) k;
select pg_temp.job('job', pg_temp.v('ws'), 'client'), pg_temp.job('unsent job', pg_temp.v('ws'), 'unsent client');
insert into public.submissions (user_id, job_id, vendor_id, status, submitted_at) values
  (auth.uid(), pg_temp.v('job'), pg_temp.v('vendor'), 'submitted', now()), (auth.uid(), pg_temp.v('unsent job'), pg_temp.v('unsent vendor'), 'prospect', null);

do $$
declare text_kept constant text := 'Nothing was deleted. This company is the vendor or the client of a submission that was sent, so it stays on record. Archive it instead.';
begin
  assert pg_temp.kept('vendor') = text_kept, 'the vendor stays';
  assert pg_temp.kept('client') = text_kept, 'the client stays';
  update public.submissions set status = 'rejected' where vendor_id = pg_temp.v('vendor');
  assert pg_temp.kept('vendor') = text_kept and pg_temp.kept('client') = text_kept, 'also when the submission is closed';
  assert pg_temp.kept('unused') = 'deleted' and pg_temp.kept('unsent vendor') = 'deleted' and pg_temp.kept('unsent client') = 'deleted', 'the others can go';
  assert exists (select 1 from public.jobs where id = pg_temp.v('unsent job') and end_client_id is null), 'and their job stays';
  update public.companies set archived_at = now() where id = pg_temp.v('client');
  assert found, 'archiving works';
end $$;

-- Someone else learns nothing and changes nothing.
select pg_temp.act_as('kept-bo');
do $$ begin assert pg_temp.kept('vendor') = 'not found', 'a stranger reaches no company'; end $$;
reset role;
do $$ begin
  assert not exists (select 1 from unnest(array['anon', 'authenticated']) r where has_function_privilege(r, 'public.keep_sent_company()', 'execute')), 'nobody calls the function';
end $$;

-- In an organization too. Its companies cannot be archived, and not everyone may know about submissions, so the message says neither.
select pg_temp.act_as('kept-org');
insert into t values ('org', public.create_workspace('organization', 'Kept Org'));
select pg_temp.act_as('kept-org', pg_temp.v('org')::text);
select pg_temp.company(k, pg_temp.v('org')) from unnest(array['org vendor', 'org client']) k;
select pg_temp.job('org job', pg_temp.v('org'), 'org client');
do $$ declare p uuid; begin
  insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('org'), auth.uid(), 'Kept Candidate') returning id into p;
  insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (pg_temp.v('org'), auth.uid(), p, 'w2') returning id into p;
  insert into public.submissions (workspace_id, user_id, job_id, candidate_id, vendor_id) values (pg_temp.v('org'), auth.uid(), pg_temp.v('org job'), p, pg_temp.v('org vendor'));
end $$;
reset role;
update public.submissions set submitted_at = now() where workspace_id = pg_temp.v('org');
select pg_temp.act_as('kept-org', pg_temp.v('org')::text);
do $$ begin
  assert pg_temp.kept('org vendor') = 'Nothing was deleted. This company is in use, so it stays on record.' and pg_temp.kept('org client') = 'Nothing was deleted. This company is in use, so it stays on record.', 'an organization keeps them too';
end $$;

-- Deleting a whole workspace or account still takes everything with it.
reset role;
delete from public.workspaces where id = pg_temp.v('org');
delete from auth.users where email = 'kept-ann@test.invalid';
do $$ begin assert not exists (select 1 from public.companies where name like 'Kept %'), 'everything is gone'; end $$;
rollback;
\o
\echo 'Kept companies tests passed'
