-- Personal job search: private to one person, resume versions and history that cannot be changed. Run with scripts/test-db.sh.
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(who text, scope text default 'personal') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = who || '@test.invalid'), true);
  perform set_config('request.headers', json_build_object('x-workspace', scope)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.refused(sql text, reason text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like '%' || reason || '%' then raise exception 'Wrong refusal for [%]: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(key text) returns uuid language sql as $$ select v from t where k = key $$;
insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim', 'ada']) n;

-- ---------- Jo's records ----------
select pg_temp.act_as('jo');
insert into t values ('ws', public.personal_workspace());
with c as (insert into public.companies (user_id, name, kind) values (auth.uid(), 'Example Labs, Inc.', 'employer') returning id) insert into t select 'company', id from c;
with j as (insert into public.jobs (user_id, title, end_client_id, source_url) values (auth.uid(), 'Senior ML Engineer', pg_temp.v('company'), 'https://www.jobs.test/view?id=7&utm_source=x#top') returning id) insert into t select 'job', id from j;
with r as (insert into public.resumes (name, kind) values ('Master', 'master') returning id) insert into t select 'master', id from r;
insert into t values ('v1', public.add_resume_version(pg_temp.v('master'), 'First version', p_content => 'Invented text'));
insert into t values ('v2', public.add_resume_version(pg_temp.v('master'), 'Clearer summary', pg_temp.v('v1'), null, 'a.pdf', encode('%PDF-1.4 invented', 'base64')));

do $$ begin
  assert (select array_agg(number order by number) from public.resume_versions) = array[1, 2], 'the database numbers the versions';
end $$;

-- ---------- a version never changes ----------
select pg_temp.refused($q$update public.resume_versions set content = 'x'$q$, 'permission denied');
select pg_temp.refused($q$delete from public.resume_versions$q$, 'permission denied');
select pg_temp.refused($q$delete from public.resumes$q$, 'permission denied');
select pg_temp.refused($q$update public.resumes set kind = 'role'$q$, 'permission denied');
select pg_temp.refused($q$update public.resumes set archived_at = now()$q$, 'resumes_master_stays');
select pg_temp.refused($q$insert into public.resumes (name, kind) values ('Second', 'master')$q$, 'resumes_one_master');
select pg_temp.refused($q$insert into public.resumes (name, kind, job_id) values ('For one job', 'job', pg_temp.v('job'))$q$, 'resumes_job_reason');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('master'), 'Empty')$q$, 'resume_versions_has_content');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('master'), ' ', p_content => 'x')$q$, 'change_note');
select pg_temp.refused($q$insert into public.resume_versions (resume_id, change_note, content) values (pg_temp.v('master'), 'Around the rules', 'x')$q$, 'permission denied');
reset role;
select pg_temp.refused($q$update public.resume_versions set content = 'x'$q$, 'never changes');
select pg_temp.act_as('jo');

-- ---------- applications keep the resume and the history ----------
with s as (insert into public.submissions (user_id, job_id, status, resume_version_id, resume_used_on) values (auth.uid(), pg_temp.v('job'), 'prospect', pg_temp.v('v1'), current_date) returning id) insert into t select 'sub', id from s;
update public.jobs set stage = 'approved' where id = pg_temp.v('job');
update public.jobs set location = 'Remote' where id = pg_temp.v('job');
update public.submissions set status = 'submitted', submitted_at = now(), resume_version_id = pg_temp.v('v2') where id = pg_temp.v('sub');
with i as (insert into public.interviews (user_id, workspace_id, submission_id, starts_at, round) values (auth.uid(), pg_temp.v('ws'), pg_temp.v('sub'), now(), 'First') returning id) insert into t select 'interview', id from i;
update public.interviews set feedback = 'Clear', improve = 'Slow down', preparation = 'Read' where id = pg_temp.v('interview');
insert into public.interview_questions (interview_id, kind, question) values (pg_temp.v('interview'), 'llm', 'What is retrieval?');
update public.submissions set status = 'rejected' where id = pg_temp.v('sub');
do $$ begin
  assert (select array_agg(new_value order by id) from public.job_events where kind = 'stage') = array['discovered', 'approved'], 'stage changes are kept, other edits are not logged';
  assert (select array_agg(new_value order by id) from public.job_events where kind = 'status') = array['prospect', 'submitted', 'interviewing', 'rejected'], 'a rejected application still shows its interview';
  assert (select array_agg(new_value order by id) from public.job_events where kind = 'resume') = array[pg_temp.v('v1')::text, pg_temp.v('v2')::text], 'a corrected resume leaves a trace';
end $$;
select pg_temp.refused($q$delete from public.submissions$q$, 'cannot be deleted');
select pg_temp.refused($q$delete from public.jobs$q$, 'cannot be deleted');
select pg_temp.refused($q$delete from public.job_events$q$, 'permission denied');
select pg_temp.refused($q$update public.job_events set new_value = 'offer'$q$, 'permission denied');
select pg_temp.refused($q$insert into public.job_events (workspace_id, job_id, kind) values (pg_temp.v('ws'), pg_temp.v('job'), 'stage')$q$, 'permission denied');

-- A job that was never applied to can go. A resume made for it stays.
with j as (insert into public.jobs (user_id, title) values (auth.uid(), 'Mistake') returning id) insert into t select 'mistake', id from j;
insert into public.resumes (name, kind, job_id, reason) values ('For one job', 'job', pg_temp.v('mistake'), 'Different field');
insert into public.submissions (user_id, job_id, status) values (auth.uid(), pg_temp.v('mistake'), 'prospect');
delete from public.jobs where id = pg_temp.v('mistake');
do $$ begin
  assert (select job_id is null from public.resumes where kind = 'job'), 'the resume outlives the job';
  assert not exists (select 1 from public.job_events where job_id = pg_temp.v('mistake')), 'no history of a job that is gone';
end $$;

-- ---------- facts, preferences, scores ----------
select pg_temp.refused($q$insert into public.profile_facts (kind, title, origin, confirmed_at) values ('skill', 'Rust', 'ai', now())$q$, 'Confirm this suggestion');
insert into public.profile_facts (kind, title, origin) values ('skill', 'Rust', 'ai');
update public.profile_facts set confirmed_at = now();
do $$ begin assert (select confirmed_at is not null from public.profile_facts), 'the person can confirm it'; end $$;
update public.profile_facts set years = 9;
do $$ begin assert (select confirmed_at is null from public.profile_facts), 'a changed fact must be confirmed again'; end $$;
select pg_temp.refused($q$update public.profile_facts set origin = 'person'$q$, 'cannot change');
insert into public.search_preferences default values;
do $$ begin assert (select min_pay is null and minutes_per_day is null and roles = '{}' from public.search_preferences), 'nothing is assumed'; end $$;
insert into public.job_scores (job_id, score, reasons, rules_version) values (pg_temp.v('job'), 70, '[]', 1);
select pg_temp.refused($q$update public.job_scores set score = 100$q$, 'permission denied');
select pg_temp.refused($q$insert into public.job_scores (job_id, score, reasons, rules_version) values (pg_temp.v('job'), 101, '[]', 1)$q$, 'score');
select pg_temp.refused($q$insert into public.jobs (user_id, title, salary_min, salary_max) values (auth.uid(), 'x', 200, 100)$q$, 'jobs_salary_order');

-- ---------- duplicate jobs ----------
do $$ begin
  assert (select reason from public.similar_jobs('http://jobs.test/view/?utm_medium=y&id=7', 'Other', 'Other')) = 'Same link', 'tracking codes do not hide a duplicate';
  assert (select reason from public.similar_jobs(null, 'Sr. Machine Learning Engineer', 'example labs')) = 'Same company and similar title', 'short forms match';
  assert not exists (select 1 from public.similar_jobs('https://jobs.test/view?id=8', 'Senior ML Engineer', 'Other')), 'another posting is not a duplicate';
  assert not exists (select 1 from public.similar_jobs(null, 'Data Analyst', 'Example Labs')), 'nor another role at the same company';
  assert not exists (select 1 from public.similar_jobs(null, '', null)), 'nothing typed matches nothing';
  assert not exists (select 1 from public.similar_jobs(null, 'Senior ML Engineer', 'Example Labs', pg_temp.v('job'))), 'a job is not its own duplicate';
  assert public.job_link_key('https://a.test/#/job/1') <> public.job_link_key('https://a.test/#/job/2'), 'some sites keep the job after the #';
end $$;

-- ---------- Kim sees nothing and can attach nothing ----------
select pg_temp.act_as('kim');
do $$ declare t text; n int; begin
  foreach t in array array['resumes', 'resume_versions', 'resume_files', 'job_events', 'profile_facts', 'search_preferences', 'job_scores', 'interview_questions', 'jobs', 'interviews'] loop
    execute format('select count(*) from public.%I', t) into n;
    assert n = 0, 'kim sees ' || t;
  end loop;
  update public.resumes set name = 'x'; get diagnostics n = row_count; assert n = 0, 'nor changes resumes';
  delete from public.profile_facts; get diagnostics n = row_count; assert n = 0, 'nor deletes facts';
  assert not exists (select 1 from public.similar_jobs('https://jobs.test/view?id=7', 'x', 'x')), 'nor learns of a job';
end $$;
select pg_temp.refused($q$insert into public.resumes (workspace_id, name, kind) values (pg_temp.v('ws'), 'x', 'role')$q$, 'permission denied');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('master'), 'Mine now', p_content => 'x')$q$, 'no longer exists');
with j as (insert into public.jobs (user_id, title) values (auth.uid(), 'Kim job') returning id) insert into t select 'kimjob', id from j;
select pg_temp.refused($q$insert into public.submissions (user_id, job_id, resume_version_id) values (auth.uid(), pg_temp.v('kimjob'), pg_temp.v('v1'))$q$, 'foreign key');
select pg_temp.refused($q$insert into public.interview_questions (interview_id, kind, question) values (pg_temp.v('interview'), 'llm', 'x')$q$, 'foreign key');
select pg_temp.refused($q$insert into public.job_scores (job_id, reasons, rules_version) values (pg_temp.v('job'), '[]', 1)$q$, 'foreign key');

-- An organization cannot hold resumes, even its owner's, and keeps no personal history.
insert into t values ('org', public.create_workspace('organization', 'Kim Org'));
select pg_temp.act_as('kim', (select v::text from t where k = 'org'));
select pg_temp.refused($q$insert into public.resumes (workspace_id, name, kind) values (pg_temp.v('org'), 'x', 'role')$q$, 'permission denied');
insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('org'), auth.uid(), 'Org job');
reset role;
do $$ begin assert not exists (select 1 from public.job_events where workspace_id = pg_temp.v('org')), 'organizations use the audit log'; end $$;

-- An administrator reaches none of the personal records of the members, whichever workspace the page names. Jo is one, with a row in every table.
insert into public.workspace_members (workspace_id, user_id, role) select pg_temp.v('org'), id, case email when 'ada@test.invalid' then 'admin' else 'member' end
  from auth.users where email in ('ada@test.invalid', 'jo@test.invalid');
select pg_temp.act_as('kim');
insert into t values ('kimws', public.personal_workspace());
with r as (insert into public.resumes (name, kind) values ('Kim master', 'master') returning id) insert into t select 'kimresume', id from r;
do $$ declare t text; scope text; n int; begin
  foreach scope in array array['personal', pg_temp.v('org')::text, pg_temp.v('kimws')::text, pg_temp.v('ws')::text] loop
    perform pg_temp.act_as('ada', scope);
    foreach t in array array['resumes', 'resume_versions', 'resume_files', 'job_events', 'profile_facts', 'search_preferences', 'job_scores', 'interview_questions'] loop
      execute format('select count(*) from public.%I', t) into n;
      assert n = 0, format('an administrator sees %s with %s', t, scope);
    end loop;
    update public.resumes set name = 'x'; get diagnostics n = row_count; assert n = 0, 'nor changes resumes';
    delete from public.interview_questions; get diagnostics n = row_count; assert n = 0, 'nor deletes questions';
  end loop;
  perform pg_temp.act_as('ada', pg_temp.v('org')::text);
  assert (select array_agg(title) from public.jobs) = array['Org job'], 'the membership itself works';
end $$;
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('kimresume'), 'Mine now', p_content => 'x')$q$, 'no longer exists');
reset role;

set local role anon;
select pg_temp.refused($q$select * from public.resumes$q$, 'permission denied');
select pg_temp.refused($q$select * from public.similar_jobs('', '', '')$q$, 'permission denied');
reset role;

-- ---------- deleting an account removes everything ----------
delete from auth.users where email = 'jo@test.invalid';
do $$ declare t text; n int; begin
  foreach t in array array['resumes', 'resume_versions', 'resume_files', 'job_events', 'profile_facts', 'search_preferences', 'job_scores', 'interview_questions', 'jobs', 'submissions', 'interviews'] loop
    execute format('select count(*) from public.%I where workspace_id = %L', t, pg_temp.v('ws')) into n;
    assert n = 0, 'left behind in ' || t;
  end loop;
end $$;
rollback;
\echo 'Job search tests passed'
