-- Checks the records from crm_upgrade_before.sql after the migration.
\set ON_ERROR_STOP on
begin;
do $$ declare w uuid; t text; n int; begin
  select id into w from public.workspaces where type = 'personal' and created_by = '00000000-0000-0000-0000-0000000000e1';
  foreach t in array array['companies', 'contacts', 'jobs', 'submissions', 'tasks', 'activities'] loop
    execute format('select count(*) from public.%I where workspace_id = $1', t) into n using w;
    assert n = 1, t || ' moved to the personal workspace';
  end loop;
  assert (select rate = 65.50 and vendor_id is not null and recruiter_id is not null from public.submissions where workspace_id = w), 'links and rate kept';
  assert (select updated_at from public.companies where workspace_id = w) = '2026-01-02', 'last updated time kept';
  assert (select updated_at from public.submissions where workspace_id = w) = '2026-01-02', 'also of a submission, after every migration';
  assert (select duplicate_of is null and duplicate_reason is null from public.submissions where workspace_id = w), 'nothing becomes an exception';
  assert (select pipeline_stage = 'new' and contacted_at is null from public.submissions where workspace_id = w), 'the stage comes from the status, and no date is made up';
  assert not exists (select 1 from public.job_events where workspace_id = w), 'no history is made up';
  assert (select stage from public.jobs where workspace_id = w) = 'approved', 'a job with a submission is past discovery';
  assert (select workspace_id from public.companies where id = '10000000-0000-0000-0000-0000000000e2') = '90000000-0000-0000-0000-0000000000e2',
    'a personal workspace that already existed is used';
end $$;

-- The app version from before the migration does not send a workspace. Its records go to the personal one.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
insert into public.contacts (user_id, full_name) values ('00000000-0000-0000-0000-0000000000e1', 'Added by the old version');
do $$ begin assert (select count(distinct workspace_id) from public.contacts) = 1, 'in the personal workspace'; end $$;

-- "Save anyway" keeps a second contact with the same email, also where pull request 9's unique rule was in place.
insert into public.contacts (user_id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'Rick', 'rick@test.invalid'),
  ('00000000-0000-0000-0000-0000000000e1', 'Rick', 'Rick@test.invalid');

-- Deleting an account deletes its personal records.
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  assert not exists (select 1 from public.contacts) and not exists (select 1 from public.submissions), 'personal records are gone';
  assert (select count(*) from public.workspaces) = 1, 'and so is the workspace';
end $$;
rollback;
