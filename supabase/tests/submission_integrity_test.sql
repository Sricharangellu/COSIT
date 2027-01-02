-- One active submission per job and vendor, exceptions with a reason, the history, and jobs that look alike. Run with scripts/test-db.sh.
-- Two saves at the same moment are tested in scripts/test-db.sh, because one session cannot do that.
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
-- `code`: the SQLSTATE that the app looks at. P0001 is a message written for the person.
create function pg_temp.refused(sql text, reason text, code text default null) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like '%' || reason || '%' or sqlstate <> coalesce(code, sqlstate) then raise exception 'Wrong refusal for [%]: % %', sql, sqlstate, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(key text) returns uuid language sql as $$ select v from t where k = key $$;
create function pg_temp.company(key text, p_name text, p_kind public.company_kind default 'vendor') returns void language sql as $$
  with c as (insert into public.companies (user_id, name, kind) values (auth.uid(), p_name, p_kind) returning id) insert into t select key, id from c $$;
create function pg_temp.job(key text, p_title text, p_company uuid default null) returns void language sql as $$
  with j as (insert into public.jobs (user_id, title, end_client_id) values (auth.uid(), p_title, p_company) returning id) insert into t select key, id from j $$;
create function pg_temp.sub(key text, p_job text, p_vendor text, p_status public.submission_status default 'submitted', p_of text default null, p_reason text default null)
returns void language sql as $$
  with s as (insert into public.submissions (user_id, job_id, vendor_id, status, submitted_at, duplicate_of, duplicate_reason)
    values (auth.uid(), pg_temp.v(p_job), pg_temp.v(p_vendor), p_status, case when p_status <> 'prospect' then now() end, pg_temp.v(p_of), p_reason) returning id)
  insert into t select key, id from s $$;
-- The events of one submission from a point on, as "kind old>new". Without the time it was sent: submission_workflow_test.sql looks at that.
create function pg_temp.events(p_sub uuid, after bigint default 0) returns text[] language sql as $$
  select array_agg(kind || ' ' || coalesce(old_value, '-') || '>' || coalesce(new_value, '-') order by id) from public.job_events where submission_id = p_sub and id > after and kind <> 'sent_on' $$;
create function pg_temp.last_event() returns bigint language sql as $$ select coalesce(max(id), 0) from public.job_events $$;

insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim', 'ori']) n;
select pg_temp.act_as('jo');
insert into t values ('ws', public.personal_workspace());
select pg_temp.company('a', 'Vendor A'), pg_temp.company('b', 'Vendor B'), pg_temp.company('client', 'Example Labs, Inc.', 'client');
insert into public.contacts (user_id, full_name) values (auth.uid(), 'Rita Ray'), (auth.uid(), 'Sam Lee');
select pg_temp.job('job', 'Data Engineer', pg_temp.v('client')), pg_temp.job('other', 'Other job');

-- ---------- one active submission ----------
select pg_temp.sub('first', 'job', 'a');
-- Locks by name fill a table that the whole server shares, one per job, and would work on the job of someone else.
do $$ begin assert not exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), 'saving locks the job itself, nothing else'; end $$;
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a')$q$, 'active submission', '23505');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect')$q$, 'active submission', '23505');
select pg_temp.sub('other vendor', 'job', 'b'), pg_temp.sub('other job', 'other', 'a'), pg_temp.sub('direct', 'job', null);
select pg_temp.refused($q$select pg_temp.sub('x', 'job', null, 'prospect')$q$, 'active submission', '23505');
-- Every status but the two closed ones is active.
do $$ declare s public.submission_status; begin
  foreach s in array enum_range(null::public.submission_status) loop
    update public.submissions set status = s where id = pg_temp.v('first');
    if s in ('rejected', 'withdrawn') then
      perform pg_temp.sub('again ' || s, 'job', 'a');
      perform pg_temp.refused(format('update public.submissions set status = ''prospect'' where id = %L', pg_temp.v('first')), 'active submission', '23505');
      update public.submissions set status = 'withdrawn' where id = pg_temp.v('again ' || s);
    else
      perform pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a')$q$, 'active submission', '23505');
    end if;
  end loop;
end $$;
update public.submissions set status = 'submitted' where id = pg_temp.v('first');            -- reopened, nothing else is active
-- Changing or emptying the vendor follows the same rule.
select pg_temp.refused($q$update public.submissions set vendor_id = pg_temp.v('a') where id = pg_temp.v('other vendor')$q$, 'active submission', '23505');
select pg_temp.refused($q$update public.submissions set vendor_id = null where id = pg_temp.v('other vendor')$q$, 'active submission', '23505');
-- The job never changes: deleting the first job would take the history of a sent submission with it.
select pg_temp.refused($q$update public.submissions set job_id = pg_temp.v('job') where id = pg_temp.v('other job')$q$, 'job of a submission cannot change', 'P0001');
select pg_temp.refused($q$update public.submissions set job_id = pg_temp.v('job'), status = 'withdrawn' where id = pg_temp.v('other job')$q$, 'job of a submission cannot change', 'P0001');
update public.submissions set job_id = job_id where id = pg_temp.v('other job');                -- a form that sends the same job is fine
-- A vendor that sent nothing can be deleted, unless two active submissions would then share a route. kept_companies_test.sql has the sent ones.
select pg_temp.company('unsent', 'Unsent vendor'), pg_temp.sub('unsent sub', 'job', 'unsent', 'prospect');
select pg_temp.refused($q$delete from public.companies where id = pg_temp.v('unsent')$q$, 'active submission', '23505');
select pg_temp.refused($q$delete from public.companies where id = pg_temp.v('b')$q$, 'stays on record', 'P0001');
delete from public.submissions where id = pg_temp.v('unsent sub');
delete from public.companies where id = pg_temp.v('unsent');
delete from t where k like 'unsent%';

-- ---------- exceptions ----------
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'first')$q$, 'active submission', '23505');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'withdrawn', 'first')$q$, 'submissions_duplicate_needs_reason', '23514');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'first', '  a ')$q$, 'duplicate_reason', '23514');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'first', repeat('x', 501))$q$, 'duplicate_reason', '23514');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', null, 'No original named')$q$, 'has changed', 'P0001');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'other vendor', 'Another vendor')$q$, 'has changed', 'P0001');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'other job', 'Another job')$q$, 'has changed', 'P0001');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'prospect', 'again rejected', 'A closed one')$q$, 'has changed', 'P0001');
create temp table untouched as select * from public.submissions where id = pg_temp.v('first');
select pg_temp.sub('exception', 'job', 'a', 'submitted', 'first', 'The vendor asked for a second one');
do $$ begin
  assert (select u is not distinct from s from untouched u join public.submissions s using (id)), 'the original stays as it is';
end $$;
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a', 'submitted', 'first', 'Clicked twice')$q$, 'submissions_active_exception_uniq', '23505');
select pg_temp.refused($q$update public.submissions set duplicate_reason = 'Another reason' where id = pg_temp.v('exception')$q$, 'cannot change', 'P0001');
select pg_temp.refused($q$update public.submissions set duplicate_of = null, duplicate_reason = null where id = pg_temp.v('exception')$q$, 'cannot change', 'P0001');
select pg_temp.refused($q$update public.submissions set duplicate_of = pg_temp.v('first'), duplicate_reason = 'Added later' where id = pg_temp.v('other vendor')$q$, 'cannot change', 'P0001');
-- A third names the exception, with a reason of its own.
select pg_temp.sub('third', 'job', 'a', 'submitted', 'exception', 'And once more');
update public.submissions set status = 'withdrawn' where id = pg_temp.v('third');
-- The first one closes and the exception stays active: no index sees that, the trigger does.
update public.submissions set status = 'withdrawn' where id = pg_temp.v('first');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', 'a')$q$, 'active submission', '23505');
select pg_temp.refused($q$update public.submissions set status = 'submitted' where id = pg_temp.v('first')$q$, 'active submission', '23505');
-- The same for a direct application.
select pg_temp.sub('direct exception', 'job', null, 'submitted', 'direct', 'The employer asked again');
update public.submissions set status = 'rejected' where id = pg_temp.v('direct');
select pg_temp.refused($q$select pg_temp.sub('x', 'job', null)$q$, 'active submission', '23505');
update public.submissions set status = 'withdrawn' where id = pg_temp.v('direct exception');
update public.submissions set status = 'submitted' where id = pg_temp.v('direct');
-- Another vendor ends an exception, and the way back does not restore it.
update public.submissions set status = 'withdrawn' where id = pg_temp.v('other vendor');
update public.submissions set vendor_id = pg_temp.v('b') where id = pg_temp.v('exception');
do $$ begin
  assert (select duplicate_of is null and duplicate_reason is null from public.submissions where id = pg_temp.v('exception')), 'another vendor, so no exception';
  assert exists (select 1 from public.job_events where submission_id = pg_temp.v('exception') and kind = 'override'), 'the history keeps it';
end $$;
-- The original is deleted: the exception keeps its reason.
select pg_temp.sub('draft', 'other', 'b', 'prospect'), pg_temp.sub('draft exception', 'other', 'b', 'prospect', 'draft', 'Another recruiter there');
delete from public.submissions where id = pg_temp.v('draft');
do $$ begin
  assert (select duplicate_of is null and duplicate_reason = 'Another recruiter there' from public.submissions where id = pg_temp.v('draft exception')), 'the reason outlives the original';
end $$;
select pg_temp.refused($q$select pg_temp.sub('x', 'other', 'b')$q$, 'active submission', '23505');

-- ---------- every change has an entry, with the person ----------
select pg_temp.job('log', 'Logged job');
insert into public.resumes (name, kind) values ('Master', 'master');
insert into t select 'v1', public.add_resume_version(id, 'First version', p_content => 'Invented text') from public.resumes;
with s as (insert into public.submissions (user_id, job_id, vendor_id, rate, rtr, resume_version_id) values (auth.uid(), pg_temp.v('log'), pg_temp.v('a'), 60, 'pending', pg_temp.v('v1')) returning id)
  insert into t select 'logged', id from s;
do $$ declare n bigint; begin
  assert pg_temp.events(pg_temp.v('logged')) = array['status ->prospect', 'rate ->60.00 hourly', 'rtr ->pending', 'resume ->' || pg_temp.v('v1')], 'what a new submission starts with';
  n := pg_temp.last_event();
  update public.submissions set rate = 65, rtr = 'signed' where id = pg_temp.v('logged');
  update public.submissions set rate_unit = 'annual' where id = pg_temp.v('logged');
  update public.submissions set rate = null where id = pg_temp.v('logged');
  update public.submissions set rate_unit = 'hourly' where id = pg_temp.v('logged');
  update public.submissions set status = 'submitted', submitted_at = now() where id = pg_temp.v('logged');
  update public.submissions set vendor_id = pg_temp.v('b') where id = pg_temp.v('logged');
  update public.submissions set vendor_id = null where id = pg_temp.v('logged');
  update public.submissions set recruiter_id = (select id from public.contacts where full_name = 'Rita Ray') where id = pg_temp.v('logged');
  update public.submissions set recruiter_id = (select id from public.contacts where full_name = 'Sam Lee') where id = pg_temp.v('logged');
  update public.submissions set follow_up_on = '2027-01-05' where id = pg_temp.v('logged');
  update public.submissions set notes = 'Something private' where id = pg_temp.v('logged');
  update public.submissions set resume_version_id = null where id = pg_temp.v('logged');
  update public.submissions set next_step = 'Not in the history' where id = pg_temp.v('logged');
  update public.submissions set rate = null, rtr = 'signed', notes = 'Something private' where id = pg_temp.v('logged');
  assert pg_temp.events(pg_temp.v('logged'), n) = array['rtr pending>signed', 'rate 60.00 hourly>65.00 hourly', 'rate 65.00 hourly>65.00 annual', 'rate 65.00 annual>-',
    'status prospect>submitted', 'vendor Vendor A>Vendor B', 'vendor Vendor B>-', 'recruiter ->Rita Ray', 'recruiter Rita Ray>Sam Lee',
    'follow_up ->2027-01-05', 'notes ->-', 'resume ' || pg_temp.v('v1') || '>-'], 'each change once, and a save without a change adds nothing: ' || pg_temp.events(pg_temp.v('logged'), n)::text;
  assert pg_temp.events(pg_temp.v('exception')) @> array['override ->The vendor asked for a second one'], 'the reason of an exception';
  assert not exists (select 1 from public.job_events where concat(old_value, new_value) like '%private%'), 'the text of notes is not copied';
  n := pg_temp.last_event();
  update public.jobs set stage = 'approved' where id = pg_temp.v('log');
  assert (select (kind, old_value, new_value) = ('stage', 'discovered', 'approved') from public.job_events where id > n), 'stages of a job as before';
  -- A company that goes leaves its place in the history.
  perform pg_temp.company('gone', 'Gone soon'), pg_temp.job('gonejob', 'Its job');
  perform pg_temp.sub('its', 'gonejob', 'gone', 'prospect');
  n := pg_temp.last_event();
  delete from public.companies where id = pg_temp.v('gone');
  assert pg_temp.events(pg_temp.v('its'), n) = array['vendor a deleted company>-'], 'a deleted vendor';
  assert not exists (select 1 from public.job_events where actor_id is distinct from auth.uid()), 'every entry names the person';
end $$;
-- A date sent goes only with going back to Prospect. Without it the submission and its job could be deleted, and the history with them.
select pg_temp.refused($q$update public.submissions set submitted_at = null where id = pg_temp.v('logged')$q$, 'The date sent stays', 'P0001');
select pg_temp.refused($q$update public.submissions set submitted_at = null, status = 'rejected' where id = pg_temp.v('logged')$q$, 'The date sent stays', 'P0001');
do $$ begin
  update public.submissions set submitted_at = now() - interval '1 day' where id = pg_temp.v('logged');
  update public.submissions set submitted_at = null, status = 'prospect' where id = pg_temp.v('logged');
  assert (select submitted_at is null from public.submissions where id = pg_temp.v('logged')), 'a mistake can be corrected';
  update public.submissions set submitted_at = now(), status = 'submitted' where id = pg_temp.v('logged');
end $$;
-- One job, two submissions: each has its own entries.
do $$ begin
  assert not exists (select 1 from public.job_events e join public.submissions s on s.id = e.submission_id where e.job_id <> s.job_id), 'entries belong to one submission';
end $$;

-- ---------- deleting ----------
select pg_temp.refused($q$delete from public.submissions where id = pg_temp.v('first')$q$, 'cannot be deleted', 'P0001');
select pg_temp.job('empty', 'Deleted job'), pg_temp.sub('one', 'empty', 'a', 'prospect'), pg_temp.sub('two', 'empty', null, 'prospect');
delete from public.submissions where id in (pg_temp.v('one'), pg_temp.v('two'));
do $$ begin
  assert (select array_agg(old_value || '>' || new_value order by old_value) from public.job_events where job_id = pg_temp.v('empty') and kind = 'deleted' and submission_id is null and actor_id = auth.uid())
    = array['Direct application>prospect', 'Vendor A>prospect'], 'one line per deleted submission stays with the job';
end $$;
select pg_temp.sub('three', 'empty', 'a', 'prospect'), pg_temp.sub('four', 'empty', 'a', 'prospect', 'three', 'Both go with the job');
delete from public.jobs where id = pg_temp.v('empty');
reset role;
do $$ begin
  assert not exists (select 1 from public.job_events where job_id = pg_temp.v('empty')) and not exists (select 1 from public.submissions where job_id = pg_temp.v('empty')), 'nothing is left of the job';
  assert (select count(*) from public.audit_logs a join public.workspaces w on w.id = a.workspace_id where w.id = pg_temp.v('ws') and a.action = 'job.deleted' and a.details ->> 'name' = 'Deleted job' and a.actor_id = w.created_by) = 1,
    'a deleted job is in the log, once';
end $$;
select pg_temp.act_as('jo');

-- ---------- nobody writes history ----------
select pg_temp.refused($q$insert into public.job_events (workspace_id, job_id, kind) values (pg_temp.v('ws'), pg_temp.v('job'), 'override')$q$, 'permission denied', '42501');
select pg_temp.refused($q$update public.job_events set actor_id = null$q$, 'permission denied', '42501');
select pg_temp.refused($q$delete from public.job_events$q$, 'permission denied', '42501');
select pg_temp.refused($q$select public.add_job_event(pg_temp.v('ws'), pg_temp.v('job'), null, 'notes', null, null)$q$, 'permission denied', '42501');

-- ---------- merging contacts ----------
do $$ declare n bigint := pg_temp.last_event(); begin
  perform public.merge_contacts((select id from public.contacts where full_name = 'Rita Ray'), (select id from public.contacts where full_name = 'Sam Lee'));
  assert pg_temp.events(pg_temp.v('logged'), n) = array['recruiter Sam Lee>Rita Ray'], 'a merge is in the history, with both names';
end $$;

-- ---------- jobs that look alike ----------
delete from public.jobs where id in (pg_temp.v('gonejob'));
create function pg_temp.words(a int, b int) returns text language sql as $$ select string_agg('word' || chr(97 + n / 26) || chr(97 + n % 26), ' ') from generate_series(a, b) n $$;
create temp table m (link text, ref text, title text, company text, description text);
grant all on m to authenticated;
insert into public.jobs (user_id, title, end_client_id, reference_id, source_url, more_links, description)
  values (auth.uid(), 'Senior Platform Engineer', pg_temp.v('client'), 'REQ-1234', 'https://www.jobs.test/view?id=7&utm_source=x', array['https://b.test/9'], pg_temp.words(1, 40));
insert into public.jobs (user_id, title, description) values (auth.uid(), 'Backend Developer', pg_temp.words(101, 140)), (auth.uid(), 'Without anything', null);
create function pg_temp.match(p_link text default null, p_ref text default null, p_title text default null, p_company text default null, p_description text default null)
returns text language sql as $$ select string_agg(title || ' ' || score || ': ' || array_to_string(reasons, ', '), '; ') from public.match_jobs(p_link, p_ref, p_title, p_company, p_description) $$;
do $$ begin
  -- 100: link, also another link of the job, without tracking codes
  assert pg_temp.match('http://jobs.test/view/?id=7') = 'Senior Platform Engineer 100: Same link';
  assert pg_temp.match('https://b.test/9#top') = 'Senior Platform Engineer 100: Same link';
  assert pg_temp.match('https://jobs.test/view?id=8') is null, 'another posting';
  -- 60: reference, written differently. Company equal +30, unknown +0, another one: 25 in all, so not shown
  assert pg_temp.match(p_ref => 'req 1234') = 'Senior Platform Engineer 60: Same reference ID';
  assert pg_temp.match(p_ref => 'REQ1234', p_company => 'example labs') = 'Senior Platform Engineer 90: Same reference ID, Same company';
  assert pg_temp.match(p_ref => 'REQ-1234', p_company => 'Somebody Else') is null, 'the same number at another company';
  assert pg_temp.match(p_ref => 'REQ-1234', p_company => 'Somebody Else', p_title => 'Senior Platform Engineer') = 'Senior Platform Engineer 60: Same reference ID, Same title', '25 + 35';
  -- 35 same title, 25 similar title, 30 same company
  assert pg_temp.match(p_title => 'Sr. Platform Engineer') is null, 'the title alone';
  assert pg_temp.match(p_title => 'Sr. Platform Engineer', p_company => 'Somebody Else') is null, 'the same title at another company';
  assert pg_temp.match(p_title => 'Sr. Platform Engineer', p_company => 'Example Labs') = 'Senior Platform Engineer 65: Same company, Same title';
  assert pg_temp.match(p_title => 'Platform Engineer', p_company => 'Example Labs') = 'Senior Platform Engineer 55: Same company, Similar title';
  assert pg_temp.match(p_title => 'Accountant', p_company => 'Example Labs') is null, 'another role at the same company';
  -- 35 same description (80%), 20 similar (50%), never alone
  assert pg_temp.match(p_description => pg_temp.words(1, 40)) is null, 'the description alone';
  assert pg_temp.match(p_title => 'Accountant', p_company => 'Example Labs', p_description => pg_temp.words(1, 40)) = 'Senior Platform Engineer 65: Same company, Same description', 'found although the title differs';
  assert pg_temp.match(p_title => 'Backend Developer', p_description => pg_temp.words(101, 140)) = 'Backend Developer 70: Same title, Same description';
  assert pg_temp.match(p_title => 'Backend Developer', p_description => pg_temp.words(101, 130)) = 'Backend Developer 55: Same title, Similar description', '30 of 40 words';
  assert pg_temp.match(p_title => 'Backend Developer', p_description => pg_temp.words(101, 119)) is null, 'too few words to compare';
  assert pg_temp.match(p_title => 'Backend Developer', p_description => pg_temp.words(201, 240)) is null, 'other words';
  assert pg_temp.match('https://b.test/9', 'REQ-1234', 'Senior Platform Engineer', 'Example Labs', pg_temp.words(1, 40))
    = 'Senior Platform Engineer 100: Same link, Same reference ID, Same company, Same title, Same description', 'at most 100';
  -- Empty fields never match each other.
  assert pg_temp.match() is null and pg_temp.match('', '', '', '', '') is null and pg_temp.match(' ', '-', '...', ',', '  ') is null, 'nothing typed matches nothing';
  assert pg_temp.match(p_ref => 'NA') is null, 'two letters are no reference';
  assert not exists (select 1 from public.match_jobs('https://b.test/9', null, null, null, null, (select id from public.jobs where reference_id is not null))), 'a job is not its own duplicate';
end $$;
-- Five at most, the strongest first, and more than 20 weaker ones do not hide it.
insert into public.jobs (user_id, title, end_client_id) select auth.uid(), 'Filler ' || chr(97 + n), pg_temp.v('client') from generate_series(0, 24) n;
insert into public.jobs (user_id, title, end_client_id) select auth.uid(), 'Platform Engineer', pg_temp.v('client') from generate_series(1, 6);
do $$ begin
  assert (select count(*) = 5 from public.match_jobs(null, null, 'Senior Platform Engineer', 'Example Labs', null)), 'five at most';
  assert (select title || score from public.match_jobs(null, null, 'Senior Platform Engineer', 'Example Labs', null) limit 1) = 'Senior Platform Engineer65', 'the strongest first';
end $$;
select pg_temp.refused($q$insert into public.jobs (user_id, title, reference_id) values (auth.uid(), 'x', repeat('x', 121))$q$, 'reference_id', '23514');

-- ---------- another person ----------
select pg_temp.act_as('kim');
do $$ declare n int; begin
  assert not exists (select 1 from public.job_events) and not exists (select 1 from public.submissions), 'kim sees nothing';
  assert not exists (select 1 from public.match_jobs('https://b.test/9', 'REQ-1234', 'Senior Platform Engineer', 'Example Labs', null)), 'nor learns of a job';
  update public.submissions set status = 'withdrawn'; get diagnostics n = row_count; assert n = 0, 'nor changes one';
end $$;
select pg_temp.company('kimv', 'Vendor A'), pg_temp.job('kimjob', 'Kim job');
-- A job of someone else and one that does not exist get the same answer, whether or not it has an active submission.
select pg_temp.refused($q$insert into public.submissions (user_id, job_id) values (auth.uid(), pg_temp.v('job'))$q$, 'submissions_job_id_workspace_id_fkey', '23503');
select pg_temp.refused($q$insert into public.submissions (user_id, job_id) values (auth.uid(), gen_random_uuid())$q$, 'submissions_job_id_workspace_id_fkey', '23503');
select pg_temp.refused($q$insert into public.submissions (user_id, job_id, vendor_id) values (auth.uid(), pg_temp.v('kimjob'), pg_temp.v('a'))$q$, 'foreign key', '23503');
select pg_temp.refused($q$insert into public.submissions (user_id, job_id, duplicate_of, duplicate_reason) values (auth.uid(), pg_temp.v('job'), pg_temp.v('direct'), 'Is it there?')$q$, 'has changed', 'P0001');
select pg_temp.refused($q$insert into public.submissions (user_id, job_id, duplicate_of, duplicate_reason) values (auth.uid(), pg_temp.v('job'), gen_random_uuid(), 'Is it there?')$q$, 'has changed', 'P0001');
-- A forged workspace.
select pg_temp.refused($q$insert into public.submissions (user_id, workspace_id, job_id) values (auth.uid(), pg_temp.v('ws'), pg_temp.v('job'))$q$, 'Choose a candidate', 'P0001');
select pg_temp.refused($q$insert into public.submissions (user_id, workspace_id, job_id, candidate_id) values (auth.uid(), pg_temp.v('ws'), pg_temp.v('job'), gen_random_uuid())$q$, 'row-level security', '42501');
select pg_temp.sub('kimsub', 'kimjob', 'kimv');
select pg_temp.refused($q$update public.submissions set workspace_id = pg_temp.v('ws') where id = pg_temp.v('kimsub')$q$, 'Choose a candidate', 'P0001');
select pg_temp.refused($q$update public.jobs set workspace_id = pg_temp.v('ws') where id = pg_temp.v('kimjob')$q$, 'cannot be moved', 'P0001');

-- ---------- organizations work as before ----------
insert into t values ('org', public.create_workspace('organization', 'Kim Org'));
reset role;
insert into public.workspace_members (workspace_id, user_id, role) select pg_temp.v('org'), id, 'recruiter' from auth.users where email = 'ori@test.invalid';
select pg_temp.act_as('ori', pg_temp.v('org')::text);
do $$ declare c uuid; p uuid; begin
  insert into public.companies (workspace_id, user_id, name) values (pg_temp.v('org'), auth.uid(), 'Org vendor') returning id into c;
  insert into t values ('orgv', c);
  insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('org'), auth.uid(), 'Org job') returning id into c;
  insert into t values ('orgjob', c);
  for i in 1..2 loop
    insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('org'), auth.uid(), 'Candidate ' || i) returning id into p;
    insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (pg_temp.v('org'), auth.uid(), p, 'w2') returning id into c;
    insert into t values ('cand' || i, c);
    -- Two candidates for one job through one vendor.
    insert into public.submissions (workspace_id, user_id, job_id, vendor_id, candidate_id) values (pg_temp.v('org'), auth.uid(), pg_temp.v('orgjob'), pg_temp.v('orgv'), c);
  end loop;
end $$;
select pg_temp.refused($q$insert into public.submissions (workspace_id, user_id, job_id, candidate_id) values (pg_temp.v('org'), auth.uid(), pg_temp.v('orgjob'), pg_temp.v('cand1'))$q$, 'submissions_job_candidate_uniq', '23505');
select pg_temp.refused($q$update public.submissions set job_id = gen_random_uuid() where candidate_id = pg_temp.v('cand1')$q$, 'cannot change', 'P0001');
select pg_temp.refused($q$update public.submissions set duplicate_reason = 'Not in an organization' where candidate_id = pg_temp.v('cand1')$q$, 'has no exceptions', 'P0001');
do $$ begin
  assert not exists (select 1 from public.job_events), 'organizations use the audit log';
  -- A role in an organization opens nothing personal, not even of its owner, whatever the page asks for.
  perform pg_temp.act_as('ori', pg_temp.v('ws')::text);
  assert not exists (select 1 from public.submissions) and not exists (select 1 from public.jobs) and not exists (select 1 from public.job_events), 'a personal record stays personal';
  perform pg_temp.act_as('ori', (select v::text from t where k = 'org'));
  assert not exists (select 1 from public.match_jobs(null, null, 'Org job', null, null)), 'only personal jobs are compared';
end $$;
delete from public.jobs where id = pg_temp.v('orgjob');
reset role;
do $$ begin
  assert not exists (select 1 from public.job_events where workspace_id = pg_temp.v('org')), 'also when something is deleted';
end $$;

-- ---------- signed out ----------
set local role anon;
select pg_temp.refused($q$select * from public.job_events$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.match_jobs(null, null, null, null, null)$q$, 'permission denied', '42501');
select pg_temp.refused($q$select public.add_job_event(null, null, null, null, null, null)$q$, 'permission denied', '42501');
select pg_temp.refused($q$select public.reference_key('x'), public.text_overlap('x', 'y')$q$, 'permission denied', '42501');
reset role;

-- ---------- deleting an account and a workspace ----------
-- With vendors, exceptions and sent submissions on one job. Emptied vendors must not get in each other's way.
delete from auth.users where email = 'jo@test.invalid';
do $$ declare name text; n int; begin
  foreach name in array array['companies', 'contacts', 'jobs', 'submissions', 'job_events', 'audit_logs'] loop
    execute format('select count(*) from public.%I where workspace_id = %L', name, pg_temp.v('ws')) into n;
    assert n = 0, 'left behind in ' || name;
  end loop;
  assert exists (select 1 from public.submissions where id = pg_temp.v('kimsub')), 'others keep theirs';
end $$;
delete from public.workspaces where id = pg_temp.v('org');
do $$ begin assert not exists (select 1 from public.submissions where workspace_id = pg_temp.v('org')), 'an organization with its submissions'; end $$;
rollback;
\o
\echo 'Submission integrity tests passed'
