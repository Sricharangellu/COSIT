-- Search over everything, the flat lists for tables and files, and saved views. Run with scripts/test-db.sh.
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
insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim', 'ori', 'fin']) n;
select pg_temp.act_as('jo');
insert into t values ('ws', public.personal_workspace());
select pg_temp.company('a', 'Acme Staffing'), pg_temp.company('b', 'Beta Partners'), pg_temp.company('client', 'Example Labs', 'client');
update public.companies set relationship = 'preferred', email = 'jobs@acme.test', phone = '+1 (555) 010-9999', website = 'https://acme.test' where id = pg_temp.v('a');
with c as (insert into public.contacts (user_id, full_name, email, phone, company_id, notes) values (auth.uid(), 'Rita Ray', 'rita@acme.test', '(555) 010-1234', pg_temp.v('a'), 'Prefers mornings') returning id)
  insert into t select 'rita', id from c;
with j as (insert into public.jobs (user_id, title, end_client_id, reference_id, source_url, more_links, location, description)
  values (auth.uid(), 'Senior Data Engineer', pg_temp.v('client'), 'REQ-77', 'https://www.jobs.test/1?x=2', array['https://second.test/abc'], 'Boston, MA', 'Works with Snowflake and dbt') returning id) insert into t select 'job', id from j;
with j as (insert into public.jobs (user_id, title, description) values (auth.uid(), '100% remote_role', 'A path like C:\temp') returning id) insert into t select 'odd', id from j;
with s as (insert into public.submissions (user_id, job_id, vendor_id, recruiter_id, status, submitted_at, rate, rtr, rtr_expires_on, follow_up_on, notes, confirmation_ref, updated_at)
  values (auth.uid(), pg_temp.v('job'), pg_temp.v('a'), pg_temp.v('rita'), 'submitted', now(), 70, 'signed', '2027-01-10', '2026-12-20', 'Ask about parking', 'CONF-9', '2026-12-01') returning id) insert into t select 'sub', id from s;
with s as (insert into public.submissions (user_id, job_id, vendor_id, status, rate) values (auth.uid(), pg_temp.v('job'), pg_temp.v('b'), 'prospect', 60) returning id) insert into t select 'beta', id from s;
insert into public.submissions (user_id, job_id) values (auth.uid(), pg_temp.v('odd'));
insert into public.activities (user_id, kind, summary, submission_id, occurred_at) values (auth.uid(), 'call', 'Called', pg_temp.v('sub'), '2027-03-01T10:00Z'), (auth.uid(), 'note', 'Noted', pg_temp.v('sub'), '2027-02-01T10:00Z');

-- ---------- the flat lists ----------
do $$ declare s public.submission_list; j public.job_list; begin
  assert (select count(*) from public.submission_list) = 3, 'one row per submission, also without vendor, recruiter, company or activity';
  select * into s from public.submission_list where id = pg_temp.v('sub');
  assert (s.job_title, s.company_name, s.vendor_name, s.vendor_relationship, s.recruiter_name, s.recruiter_email, s.recruiter_phone, s.platform, s.reference_id, s.pipeline_stage)
    = ('Senior Data Engineer', 'Example Labs', 'Acme Staffing', 'preferred', 'Rita Ray', 'rita@acme.test', '(555) 010-1234', 'jobs.test', 'REQ-77', 'submitted'), 'names from the linked records';
  assert s.activity_kinds = array['call', 'note'] and s.last_activity_at = '2027-03-01T10:00Z', 'activities are counted once each';
  select * into s from public.submission_list where id = pg_temp.v('beta');
  assert s.activity_kinds is null and s.last_activity_at = s.updated_at and s.recruiter_name is null, 'without activity the last change counts';
  select * into j from public.job_list where id = pg_temp.v('job');
  assert (j.submission_count, j.sent_count, j.company_name, j.platform) = (2, 1, 'Example Labs', 'jobs.test'), 'submissions of a job';
  assert (select count(*) from public.job_list) = 2;
  -- The example of PRD 7.4.
  assert (select array_agg(id) from public.submission_list where vendor_id in (pg_temp.v('a'), pg_temp.v('b')) and pipeline_stage in ('submitted', 'interview') and rate_unit = 'hourly' and rate > 65
    and rtr_expires_on between '2026-12-29' and '2027-01-28' and follow_up_on < '2026-12-29') = array[pg_temp.v('sub')], 'all conditions together';
end $$;
-- The number on a route: all submissions of the job through that vendor, closed ones too. Direct applications are a route of their own.
select pg_temp.job('n', 'Numbered');
insert into public.submissions (user_id, job_id, vendor_id, status, notes, created_at) values
  (auth.uid(), pg_temp.v('n'), pg_temp.v('b'), 'withdrawn', 'b one', '2026-01-01'), (auth.uid(), pg_temp.v('n'), pg_temp.v('b'), 'rejected', 'b two', '2026-01-03'),
  (auth.uid(), pg_temp.v('n'), pg_temp.v('b'), 'accepted', 'b three', '2026-01-05'), (auth.uid(), pg_temp.v('n'), null, 'withdrawn', 'direct one', '2026-01-02'),
  (auth.uid(), pg_temp.v('n'), null, 'withdrawn', 'direct two', '2026-01-04'), (auth.uid(), pg_temp.v('n'), pg_temp.v('a'), 'prospect', 'a one', '2026-01-06');
do $$ begin
  assert (select array_agg(notes || ' ' || submission_number order by created_at) from public.submission_list where job_id = pg_temp.v('n'))
    = array['b one 1', 'direct one 1', 'b two 2', 'direct two 2', 'b three 3', 'a one 1'];
  assert (select submission_number from public.submission_list where job_id = pg_temp.v('n') and pipeline_stage = 'hired') = 3, 'a filter does not change the number';
  -- Two saved in the same moment still get two numbers.
  update public.submissions set created_at = '2026-01-01' where notes in ('b one', 'b two');
  assert (select array_agg(submission_number order by submission_number) from public.submission_list where notes in ('b one', 'b two')) = array[1, 2];
end $$;

-- Vendors and people with their counts
insert into public.contacts (user_id, full_name, company_id, archived_at) values (auth.uid(), 'Archived', pg_temp.v('a'), now()), (auth.uid(), 'Alone', null, null);
insert into public.activities (user_id, kind, summary, company_id, occurred_at) values (auth.uid(), 'call', 'x', pg_temp.v('b'), '2027-04-01T10:00Z');
do $$ declare c public.company_list; p public.contact_list; begin
  assert (select count(*) from public.company_list) = 3 and (select count(*) from public.contact_list) = 3, 'one row each';
  select * into c from public.company_list where id = pg_temp.v('a');
  assert (c.recruiter_count, c.submission_count, c.open_submission_count, c.relationship) = (1, 2, 2, 'preferred') and c.last_activity_at = '2027-03-01T10:00Z', 'a call logged on a submission counts for its vendor';
  select * into c from public.company_list where id = pg_temp.v('b');
  assert (c.recruiter_count, c.submission_count, c.open_submission_count) = (0, 4, 1) and c.last_activity_at = '2027-04-01T10:00Z', 'hired, rejected and withdrawn are not open';
  select * into c from public.company_list where id = pg_temp.v('client');
  assert (c.recruiter_count, c.submission_count, c.open_submission_count) = (0, 0, 0) and c.last_activity_at is null, 'nothing yet';
  select * into p from public.contact_list where id = pg_temp.v('rita');
  assert (p.company_name, p.company_kind, p.submission_count) = ('Acme Staffing', 'vendor', 1) and p.last_activity_at = '2027-03-01T10:00Z', 'a recruiter';
  select * into p from public.contact_list where full_name = 'Alone';
  assert p.company_name is null and p.submission_count = 0 and p.last_activity_at is null;
  assert (select count(*) from public.contact_list where archived_at is null) = 2, 'archived ones can be left out';
end $$;
select pg_temp.refused($q$update public.company_list set name = 'x'$q$, 'company_list', null);
select pg_temp.refused($q$update public.submission_list set notes = 'x'$q$, 'submission_list', null);
select pg_temp.refused($q$delete from public.job_list$q$, 'job_list', null);

-- ---------- search ----------
create function pg_temp.found(q text, stages text[] default '{}', n int default 5) returns text language sql as $$
  select string_agg(kind || ' ' || title || coalesce(' [' || found_in || ']', ''), '; ' order by kind, title, detail) from public.search_all(q, stages, n) $$;
do $$ declare twice uuid; original uuid; begin
  assert pg_temp.found('senior') = 'job Senior Data Engineer; submission Senior Data Engineer; submission Senior Data Engineer', 'a title';
  assert pg_temp.found('ENGINEER  labs') = pg_temp.found('senior'), 'every word, in any order and any field, capitals or not';
  assert pg_temp.found('engineer nothere') is null, 'every word must appear';
  assert pg_temp.found('req-77') = 'job Senior Data Engineer [Reference ID]';
  assert pg_temp.found('second.test') = 'job Senior Data Engineer [Link]', 'every link of a job';
  assert pg_temp.found('boston') = 'job Senior Data Engineer [Location]';
  assert pg_temp.found('snowflake') = 'job Senior Data Engineer [Description]';
  assert pg_temp.found('boston snowflake') = 'job Senior Data Engineer [Details]', 'words from two fields';
  assert pg_temp.found('rita@acme') = 'contact Rita Ray [Email]';
  assert pg_temp.found('mornings') = 'contact Rita Ray [Details]';
  assert pg_temp.found('jobs@acme') = 'company Acme Staffing [Email]';
  assert pg_temp.found('parking') = 'submission Senior Data Engineer [Notes]';
  assert pg_temp.found('conf-9') = 'submission Senior Data Engineer [Confirmation]';
  assert pg_temp.found('rita') = 'contact Rita Ray; submission Senior Data Engineer', 'also the submissions of a recruiter';
  -- A phone number, however it is written
  assert pg_temp.found('5550101234') = 'contact Rita Ray [Phone]' and pg_temp.found('555-010-1234') = 'contact Rita Ray [Phone]' and pg_temp.found('555 010 12') = 'contact Rita Ray [Phone]';
  assert pg_temp.found('+1 555.010.9999') = 'company Acme Staffing [Phone]';
  assert pg_temp.found('555') is null, 'three digits are too few';
  -- A stage by the name the app found for it
  assert pg_temp.found('subm', array['submitted']) = 'submission Senior Data Engineer [Stage]';
  assert pg_temp.found('subm') is null and pg_temp.found('subm', null) is null;
  -- Signs count as typed
  assert pg_temp.found('100%') = 'job 100% remote_role; submission 100% remote_role' and pg_temp.found('e_r') = 'job 100% remote_role; submission 100% remote_role';
  assert pg_temp.found('%%') is null and pg_temp.found('__') is null and pg_temp.found('**') is null and pg_temp.found('r_m') is null;
  assert pg_temp.found('c:\temp') = 'job 100% remote_role [Description]' and pg_temp.found($x$o'x"$x$) is null;
  assert pg_temp.found('s') is null and pg_temp.found('  ') is null and pg_temp.found('') is null and pg_temp.found(null) is null, 'two letters at least';
  -- What follows the 100th character does not count
  assert pg_temp.found(rpad('senior', 100) || ' nothere') = pg_temp.found('senior');
  -- Archived ones are found, and say so
  update public.contacts set archived_at = now();
  assert (select detail from public.search_all('rita') where kind = 'contact') = 'Acme Staffing · Archived';
  assert (select detail from public.search_all('remote_role') where kind = 'submission') = 'Direct application';
  -- Two through one vendor, with the same title and stage, are told apart.
  insert into public.jobs (user_id, title) values (auth.uid(), 'Twice via one') returning id into twice;
  insert into public.submissions (user_id, job_id, vendor_id) values (auth.uid(), twice, pg_temp.v('b')) returning id into original;
  insert into public.submissions (user_id, job_id, vendor_id, duplicate_of, duplicate_reason) values (auth.uid(), twice, pg_temp.v('b'), original, 'Another team');
  assert (select array_agg(detail like '%Exception' order by id = original) from public.search_all('Twice via') where kind = 'submission') = array[true, false], 'an exception is marked';
  delete from public.jobs where id = twice;
end $$;
-- Five per group, with the count of the whole group. Vendors and other companies are two groups.
insert into public.companies (user_id, name, kind) select auth.uid(), 'Gamma ' || n, 'vendor' from generate_series(1, 7) n;
insert into public.companies (user_id, name, kind) select auth.uid(), 'Gamma client ' || n, 'client' from generate_series(1, 3) n;
do $$ begin
  assert (select array_agg(stage || ' ' || n || ' of ' || total order by stage) from (select stage, count(*) as n, min(total) as total from public.search_all('gamma') group by stage) x) = array['client 3 of 3', 'vendor 5 of 7'];
  assert (select count(*) from public.search_all('gamma', '{}', 0)) = 2 and (select count(*) from public.search_all('gamma', '{}', null)) = 2 and (select count(*) from public.search_all('gamma', '{}', 100000)) = 10, 'between 1 and 50 a group';
  insert into public.companies (user_id, name) values (auth.uid(), 'The Gamma'), (auth.uid(), 'Zeta');
  update public.companies set notes = 'Gamma' where name = 'Zeta';
  assert (select array_agg(title) from (select title from public.search_all('gamma', '{}', 50) where stage = 'vendor' offset 7) x) = array['The Gamma', 'Zeta'], 'a name that starts with it, then a name with it, then the rest';
end $$;

-- ---------- saved views ----------
insert into public.saved_views (page, name, query) values ('submissions', 'Pending', 'rtr=in:pending'), ('submissions', 'Mine', 'stage=in:submitted'), ('jobs', 'Mine', 'status=in:open');
select pg_temp.refused($q$insert into public.saved_views (page, name, query) values ('submissions', ' mine ', 'x')$q$, 'saved_views_name_uniq', '23505');
select pg_temp.refused($q$insert into public.saved_views (page, name, query) values ('submissions', '  ', 'x')$q$, 'name', '23514');
select pg_temp.refused($q$insert into public.saved_views (page, name, query) values ('submissions', repeat('x', 61), 'x')$q$, 'name', '23514');
insert into public.saved_views (page, name, query) values ('submissions', repeat('x', 60), '');
select pg_temp.refused($q$insert into public.saved_views (page, name, query) values ('finance', 'x', 'x')$q$, 'page', '23514');
select pg_temp.refused($q$insert into public.saved_views (page, name, query) values ('jobs', 'x', repeat('x', 4001))$q$, 'query', '23514');
select pg_temp.refused($q$insert into public.saved_views (user_id, page, name, query) values (gen_random_uuid(), 'jobs', 'x', 'x')$q$, 'permission denied', '42501');
select pg_temp.refused($q$update public.saved_views set user_id = gen_random_uuid()$q$, 'permission denied', '42501');
select pg_temp.refused($q$update public.saved_views set page = 'jobs'$q$, 'permission denied', '42501');
create function pg_temp.view(p_page text, p_name text) returns uuid language sql as $$ select id from public.saved_views where page = p_page and name = p_name $$;
create function pg_temp.defaults() returns text[] language sql as $$ select array_agg(page || ' ' || name order by page, name) from public.saved_views where is_default $$;
do $$ begin
  assert pg_temp.defaults() is null;
  perform public.set_default_view('submissions', pg_temp.view('submissions', 'Pending')), public.set_default_view('jobs', pg_temp.view('jobs', 'Mine'));
  perform public.set_default_view('submissions', pg_temp.view('submissions', 'Mine')), public.set_default_view('submissions', pg_temp.view('submissions', 'Mine'));
  assert pg_temp.defaults() = array['jobs Mine', 'submissions Mine'], 'one a page';
  -- Refused: the page keeps the one it had.
  perform pg_temp.refused($q$select public.set_default_view('submissions', gen_random_uuid())$q$, 'no longer exists', 'P0001');
  perform pg_temp.refused($q$select public.set_default_view('submissions', pg_temp.view('jobs', 'Mine'))$q$, 'no longer exists', 'P0001');
  assert pg_temp.defaults() = array['jobs Mine', 'submissions Mine'], 'nothing changed';
  -- One lock per person, whatever name of a page is sent.
  perform public.set_default_view('page ' || n, null) from generate_series(1, 50) n;
  assert (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) = 1, 'one lock';
  perform public.set_default_view('jobs', null);
  assert pg_temp.defaults() = array['submissions Mine'], 'none for this page';
end $$;
select pg_temp.refused($q$update public.saved_views set is_default = true where page = 'submissions'$q$, 'saved_views_one_default', '23505');
insert into t select 'view', pg_temp.view('submissions', 'Mine');

-- ---------- another person ----------
select pg_temp.act_as('kim');
do $$ declare n int; begin
  assert not exists (select 1 from public.submission_list) and not exists (select 1 from public.job_list) and not exists (select 1 from public.company_list) and not exists (select 1 from public.contact_list), 'the lists show kim nothing';
  assert pg_temp.found('senior') is null and pg_temp.found('5550101234') is null and pg_temp.found('xx', array['submitted', 'new']) is null, 'nor does the search';
  assert not exists (select 1 from public.saved_views), 'nor are views shared';
  update public.saved_views set name = 'x'; get diagnostics n = row_count; assert n = 0;
  delete from public.saved_views; get diagnostics n = row_count; assert n = 0;
end $$;
select pg_temp.refused($q$select public.set_default_view('submissions', pg_temp.v('view'))$q$, 'no longer exists', 'P0001');
insert into public.saved_views (page, name, query) values ('submissions', 'Mine', 'x');                       -- the same name as someone else

-- ---------- organizations ----------
insert into t values ('org', public.create_workspace('organization', 'Kim Org'));
select pg_temp.act_as('kim', pg_temp.v('org')::text);
insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('org'), auth.uid(), 'Org Engineer');
with c as (insert into public.companies (workspace_id, user_id, name) values (pg_temp.v('org'), auth.uid(), 'Org Vendor') returning id),
  p as (insert into public.contacts (workspace_id, user_id, full_name, company_id) select pg_temp.v('org'), auth.uid(), 'Org Recruiter', id from c returning id)
  insert into t select 'orgvendor', id from c union all select 'orgcontact', id from p;
with p as (insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('org'), auth.uid(), 'Org Candidate') returning id),
  k as (insert into public.candidates (workspace_id, user_id, contact_id, arrangement) select pg_temp.v('org'), auth.uid(), id, 'w2' from p returning id)
  insert into t select 'orgcandidate', id from k;
insert into public.submissions (workspace_id, user_id, job_id, candidate_id, vendor_id, recruiter_id)
  select pg_temp.v('org'), auth.uid(), id, pg_temp.v('orgcandidate'), pg_temp.v('orgvendor'), pg_temp.v('orgcontact') from public.jobs;
reset role;
insert into public.workspace_members (workspace_id, user_id, role)
  select pg_temp.v('org'), id, case email when 'ori@test.invalid' then 'recruiter' when 'fin@test.invalid' then 'finance' else 'member' end
  from auth.users where email in ('ori@test.invalid', 'jo@test.invalid', 'fin@test.invalid');
select pg_temp.act_as('ori', pg_temp.v('org')::text);
do $$ begin
  assert (select array_agg(title) from public.job_list) = array['Org Engineer'], 'a list follows the role, as the table does';
  assert pg_temp.found('engineer') is null, 'the search is only for personal records';
  perform pg_temp.act_as('ori', pg_temp.v('ws')::text);
  assert not exists (select 1 from public.job_list) and not exists (select 1 from public.submission_list) and not exists (select 1 from public.company_list) and not exists (select 1 from public.contact_list), 'a role opens nothing personal';
  -- Jo is a member there, a role without access to jobs, and sees only her own when the page is personal.
  perform pg_temp.act_as('jo', (select v::text from t where k = 'org'));
  assert not exists (select 1 from public.job_list) and not exists (select 1 from public.submission_list), 'a role without permission';
  assert pg_temp.found('senior') is null, 'nothing personal on a page of the organization';
  perform pg_temp.act_as('jo');
  assert (select count(*) from public.job_list) = 3 and (select count(*) from public.saved_views) = 4, 'her own are untouched';
end $$;
-- Companies and contacts are open to every role, submissions only to some. The counts must not tell the others about them.
do $$ declare who text; expected int; begin
  foreach who in array array['ori', 'jo', 'fin'] loop
    expected := case who when 'ori' then 1 else 0 end;
    perform pg_temp.act_as(who, pg_temp.v('org')::text);
    assert (select array_agg(name) from public.company_list) = array['Org Vendor'], who || ' sees the companies of the organization, and no others';
    assert (select array_agg(full_name order by full_name) from public.contact_list) = array['Org Candidate', 'Org Recruiter'], who || ' sees its contacts, and no others';
    assert (select (submission_count, open_submission_count) from public.company_list) = (expected, expected), who || ': submissions of a vendor';
    assert (select submission_count from public.contact_list where id = pg_temp.v('orgcontact')) = expected, who || ': submissions of a recruiter';
    assert (select count(*) from public.submission_list) = expected, who || ': the submissions themselves';
    -- The only activity here is the submission.
    assert (select count(last_activity_at) from public.company_list) = expected and (select count(last_activity_at) from public.contact_list) = expected, who || ': the time of the last activity';
  end loop;
end $$;
select pg_temp.refused($q$update public.contact_list set full_name = 'x'$q$, 'contact_list', null);

-- ---------- signed out ----------
reset role;
set local role anon;
select pg_temp.refused($q$select * from public.submission_list$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.job_list$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.company_list$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.contact_list$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.saved_views$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.search_all('senior')$q$, 'permission denied', '42501');
select pg_temp.refused($q$select public.set_default_view('jobs', null)$q$, 'permission denied', '42501');
select public.record_error('route /app/submissions/export', '23505', null), public.record_error('render /app/search', '23505', null);
reset role;
do $$ begin
  assert (select array_agg(place order by id) from (select * from public.app_errors order by id desc limit 2) x) = array['route /app/submissions/export', 'render /app/search'], 'errors of the new pages have a name';
end $$;
delete from auth.users where email = 'jo@test.invalid';
do $$ begin assert (select count(*) from public.saved_views) = 1, 'views go with the account, others stay'; end $$;
rollback;
\o
\echo 'Search and views tests passed'
