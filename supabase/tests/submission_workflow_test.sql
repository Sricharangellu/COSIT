-- The ten stages, recruiters and vendors, interviews in the history, and the limit for reading links. Run with scripts/test-db.sh.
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
create function pg_temp.sub(key text, p_job text, p_vendor text, p_status public.submission_status default 'prospect', p_recruiter text default null) returns void language sql as $$
  with s as (insert into public.submissions (user_id, job_id, vendor_id, status, submitted_at, recruiter_id)
    values (auth.uid(), pg_temp.v(p_job), pg_temp.v(p_vendor), p_status, case when p_status <> 'prospect' then now() end, pg_temp.v(p_recruiter)) returning id)
  insert into t select key, id from s $$;
create function pg_temp.contact(key text, p_name text, p_company text default null) returns void language sql as $$
  with c as (insert into public.contacts (user_id, full_name, company_id) values (auth.uid(), p_name, pg_temp.v(p_company)) returning id) insert into t select key, id from c $$;
-- The events of one submission from a point on, as "kind old>new".
create function pg_temp.events(p_sub uuid, after bigint default 0) returns text[] language sql as $$
  select array_agg(kind || ' ' || coalesce(old_value, '-') || '>' || coalesce(new_value, '-') order by id) from public.job_events where submission_id = p_sub and id > after $$;
create function pg_temp.last_event() returns bigint language sql as $$ select coalesce(max(id), 0) from public.job_events $$;


insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim', 'ori']) n;
select pg_temp.act_as('jo');
insert into t values ('ws', public.personal_workspace());
select pg_temp.company('a', 'Acme Staffing Inc'), pg_temp.company('b', 'Beta Partners');
select pg_temp.job('job', 'Data Engineer'), pg_temp.job('two', 'Second job'), pg_temp.job('three', 'Third job');
select pg_temp.contact('rita', 'Rita Ray', 'a'), pg_temp.contact('sam', 'Sam Lee', 'a'), pg_temp.contact('dup', 'R. Ray');

-- ---------- the ten stages ----------
select pg_temp.sub('sub', 'job', 'a');
do $$ declare s public.submission_status; r public.rtr_status; c timestamptz; expected text; seen text[] := '{}'; begin
  foreach s in array enum_range(null::public.submission_status) loop
    foreach r in array enum_range(null::public.rtr_status) loop
      foreach c in array array[null, now()] loop
        expected := case s when 'submitted' then 'submitted' when 'screening' then 'submitted' when 'interviewing' then 'interview' when 'offer' then 'offer'
          when 'accepted' then 'hired' when 'rejected' then 'rejected' when 'withdrawn' then 'withdrawn'
          when 'prospect' then case r when 'signed' then 'rtr_signed' when 'pending' then 'rtr_pending' when 'declined' then 'vendor_contacted'
            when 'not_requested' then case when c is null then 'new' else 'vendor_contacted' end end end;
        update public.submissions set status = s, rtr = r, contacted_at = c where id = pg_temp.v('sub');
        assert (select pipeline_stage from public.submissions where id = pg_temp.v('sub')) = expected, format('%s, RTR %s, contacted %s: %s', s, r, c, expected);
        seen := seen || expected;
      end loop;
    end loop;
  end loop;
  assert (select count(distinct x) from unnest(seen) x) = 10, 'all ten were reached';
end $$;
update public.submissions set status = 'prospect', rtr = 'not_requested', contacted_at = null where id = pg_temp.v('sub');
select pg_temp.refused($q$update public.submissions set pipeline_stage = 'hired' where id = pg_temp.v('sub')$q$, 'pipeline_stage', '428C9');
select pg_temp.refused($q$insert into public.submissions (user_id, job_id, pipeline_stage) values (auth.uid(), pg_temp.v('job'), 'hired')$q$, 'pipeline_stage', '428C9');

-- ---------- history ----------
do $$ declare n bigint := pg_temp.last_event(); begin
  update public.submissions set contacted_at = '2026-12-01T10:00Z' where id = pg_temp.v('sub');
  update public.submissions set contacted_at = '2026-12-02T10:00Z' where id = pg_temp.v('sub');                -- a corrected time is no news
  update public.submissions set rtr = 'signed', rtr_expires_on = '2027-01-10' where id = pg_temp.v('sub');
  update public.submissions set rtr_expires_on = '2027-02-10' where id = pg_temp.v('sub');
  update public.submissions set contacted_at = null, rtr_expires_on = null, rtr = 'not_requested' where id = pg_temp.v('sub');
  assert pg_temp.events(pg_temp.v('sub'), n) = array['contacted ->yes', 'rtr not_requested>signed', 'rtr_expiry ->2027-01-10', 'rtr_expiry 2027-01-10>2027-02-10',
    'rtr signed>not_requested', 'contacted yes>-', 'rtr_expiry 2027-02-10>-'], pg_temp.events(pg_temp.v('sub'), n)::text;
end $$;
with s as (insert into public.submissions (user_id, job_id, vendor_id, contacted_at, rtr, rtr_expires_on) values (auth.uid(), pg_temp.v('job'), pg_temp.v('b'), now(), 'signed', '2027-01-10') returning id)
  insert into t select 'full', id from s;
do $$ begin
  assert pg_temp.events(pg_temp.v('full')) = array['status ->prospect', 'rtr ->signed', 'contacted ->yes', 'rtr_expiry ->2027-01-10'], pg_temp.events(pg_temp.v('full'))::text;
end $$;

-- The time it was sent: set, corrected, cleared, and on a new submission. In UTC, whatever the zone of the connection.
select pg_temp.job('sent', 'Sent job'), pg_temp.sub('late', 'sent', 'a');
do $$ declare n bigint := pg_temp.last_event(); begin
  set local timezone = 'Asia/Tokyo';
  update public.submissions set status = 'submitted', submitted_at = '2026-12-20T15:00:00Z' where id = pg_temp.v('late');
  update public.submissions set submitted_at = '2026-12-18T17:00:00Z' where id = pg_temp.v('late');
  update public.submissions set submitted_at = '2026-12-18T17:00:00Z', next_step = 'Wait' where id = pg_temp.v('late');
  update public.submissions set next_step = 'Call' where id = pg_temp.v('late');
  update public.submissions set status = 'prospect', submitted_at = null where id = pg_temp.v('late');
  assert pg_temp.events(pg_temp.v('late'), n) = array['status prospect>submitted', 'sent_on ->2026-12-20T15:00:00Z', 'sent_on 2026-12-20T15:00:00Z>2026-12-18T17:00:00Z',
    'status submitted>prospect', 'sent_on 2026-12-18T17:00:00Z>-'], pg_temp.events(pg_temp.v('late'), n)::text;
  with s as (insert into public.submissions (user_id, job_id, vendor_id, status, submitted_at) values (auth.uid(), pg_temp.v('sent'), pg_temp.v('b'), 'submitted', '2026-12-21T09:30:00Z') returning id)
    insert into t select 'sent at once', id from s;
  assert pg_temp.events(pg_temp.v('sent at once')) = array['status ->submitted', 'sent_on ->2026-12-21T09:30:00Z'], pg_temp.events(pg_temp.v('sent at once'))::text;
  reset timezone;
end $$;

-- Interviews. The workspace needs no name in a personal workspace.
select pg_temp.refused($q$insert into public.interviews (user_id, submission_id, starts_at) values (auth.uid(), pg_temp.v('sub'), now())$q$, 'not with the client', 'P0001');
do $$ declare n bigint; begin
  update public.submissions set status = 'submitted', submitted_at = now(), recruiter_id = pg_temp.v('rita') where id = pg_temp.v('sub');
  n := pg_temp.last_event();
  set local timezone = 'Asia/Tokyo';                                                                          -- the entry does not depend on it
  insert into public.interviews (user_id, submission_id, starts_at) values (auth.uid(), pg_temp.v('sub'), '2027-01-05T15:00:00Z');
  assert (select pipeline_stage from public.submissions where id = pg_temp.v('sub')) = 'interview', 'adding one moves the submission';
  update public.interviews set notes = 'Something private';
  update public.interviews set starts_at = '2027-01-06T15:30:00Z';
  update public.interviews set status = 'completed';
  update public.interviews set status = 'completed';
  assert pg_temp.events(pg_temp.v('sub'), n) = array['status submitted>interviewing', 'interview ->scheduled 2027-01-05T15:00:00Z',
    'interview scheduled 2027-01-05T15:00:00Z>scheduled 2027-01-06T15:30:00Z', 'interview scheduled 2027-01-06T15:30:00Z>completed 2027-01-06T15:30:00Z'], pg_temp.events(pg_temp.v('sub'), n)::text;
  reset timezone;
  assert not exists (select 1 from public.job_events where actor_id is distinct from auth.uid()), 'every entry names the person';
end $$;

-- ---------- a recruiter who changes company ----------
update public.contacts set company_id = pg_temp.v('b') where id = pg_temp.v('rita');
update public.contacts set title = 'Lead', company_id = pg_temp.v('b') where id = pg_temp.v('rita');            -- no move, no note
update public.contacts set company_id = pg_temp.v('b') where id = pg_temp.v('dup');                            -- the first company is no move
update public.contacts set company_id = null where id = pg_temp.v('sam');
do $$ begin
  assert (select array_agg(summary || ' ' || (company_id = pg_temp.v('a')) || ' ' || (user_id = auth.uid()) order by summary) from public.activities)
    = array['Rita Ray moved from Acme Staffing Inc to Beta Partners. true true', 'Sam Lee no longer works at Acme Staffing Inc. true true'], 'a note on the contact and the old company';
  assert (select vendor_id = pg_temp.v('a') and recruiter_id = pg_temp.v('rita') from public.submissions where id = pg_temp.v('sub')), 'the submission keeps its vendor and recruiter';
  assert (select last_contacted_at is null from public.contacts where id = pg_temp.v('rita')), 'a note is no contact';
end $$;
select pg_temp.company('gone', 'Gone soon'), pg_temp.contact('left', 'Lee Left', 'gone');
delete from public.companies where id = pg_temp.v('gone');
do $$ begin assert (select count(*) from public.activities) = 2, 'a deleted company is no move'; end $$;

-- ---------- the recruiter of a sent submission stays ----------
select pg_temp.refused($q$delete from public.contacts where id = pg_temp.v('rita')$q$, 'Archive this contact instead.', 'P0001');
update public.submissions set status = 'withdrawn' where id = pg_temp.v('sub');
select pg_temp.refused($q$delete from public.contacts where id = pg_temp.v('rita')$q$, 'Archive this contact instead.', 'P0001');
update public.contacts set archived_at = now() where id = pg_temp.v('rita');
update public.companies set archived_at = now() where id = pg_temp.v('a');
do $$ begin
  assert (select vendor_id = pg_temp.v('a') and recruiter_id = pg_temp.v('rita') from public.submissions where id = pg_temp.v('sub')), 'archiving changes no submission';
end $$;
select pg_temp.sub('unsent', 'two', 'a', 'prospect', 'sam');
delete from public.contacts where id = pg_temp.v('sam');
do $$ begin
  assert (select recruiter_id is null from public.submissions where id = pg_temp.v('unsent')), 'the recruiter of an unsent one can go';
end $$;
-- Merging moves the sent submission first.
select public.merge_contacts(pg_temp.v('dup'), pg_temp.v('rita'));
do $$ begin
  assert not exists (select 1 from public.contacts where id = pg_temp.v('rita')), 'merged';
  assert (select recruiter_id = pg_temp.v('dup') from public.submissions where id = pg_temp.v('sub')), 'the submission has the kept contact';
end $$;

-- ---------- vendors ----------
do $$ declare r text; begin
  foreach r in array array['active', 'preferred', 'paused', 'avoid', null] loop
    update public.companies set relationship = r where id = pg_temp.v('b');
  end loop;
end $$;
select pg_temp.refused($q$update public.companies set relationship = 'new'$q$, 'relationship', '23514');
select pg_temp.refused($q$update public.companies set address = repeat('x', 301)$q$, 'address', '23514');
select pg_temp.refused($q$update public.companies set email = repeat('x', 255)$q$, 'email', '23514');
select pg_temp.refused($q$update public.companies set phone = repeat('x', 41)$q$, 'phone', '23514');
update public.companies set website = 'https://www.beta.test/jobs' where id = pg_temp.v('b');
create function pg_temp.alike(p_name text, p_website text default null, p_except uuid default null) returns text language sql as $$
  select string_agg(name || ': ' || reason || case when archived then ', archived' else '' end, '; ') from public.similar_companies(p_name, p_website, p_except) $$;
do $$ begin
  assert pg_temp.alike('ACME  staffing, LLC') = 'Acme Staffing Inc: Same name, archived', 'capitals, punctuation and Inc or LLC do not matter';
  assert pg_temp.alike('Other', 'http://beta.test') = 'Beta Partners: Same website';
  assert pg_temp.alike('Beta') = 'Beta Partners: Similar name';
  assert pg_temp.alike('The Beta Group, Inc.') = 'Beta Partners: Similar name', 'common words do not count';
  assert pg_temp.alike('Gamma') is null and pg_temp.alike('') is null and pg_temp.alike(null) is null and pg_temp.alike('The Group', ' ') is null;
  assert pg_temp.alike('Beta Partners', 'https://beta.test', pg_temp.v('b')) is null, 'a company is not its own duplicate';
  update public.companies set website = 'https://linkedin.com/company/beta' where id = pg_temp.v('b');
  assert pg_temp.alike('Gamma', 'https://www.linkedin.com/company/gamma') is null, 'a shared site is not the same website';
  assert public.site_key('HTTPS://WWW.Jobs.Test:8443/a?b#c') = 'jobs.test' and public.site_key('') is null and public.site_key(null) is null;
end $$;

-- ---------- the limit for reading links ----------
do $$ begin
  assert (select bool_and(public.take_link_read()) from generate_series(1, 20)), '20 an hour';
  assert not public.take_link_read(), 'not 21';
end $$;
select pg_temp.refused($q$select * from public.link_reads$q$, 'permission denied', '42501');
select pg_temp.refused($q$delete from public.link_reads$q$, 'permission denied', '42501');
select pg_temp.refused($q$insert into public.link_reads (user_id) values (auth.uid())$q$, 'permission denied', '42501');
select pg_temp.act_as('kim');
do $$ begin assert public.take_link_read(), 'each person has a limit of their own'; end $$;
reset role;
update public.link_reads set at = now() - interval '2 hours' where user_id = (select id from auth.users where email = 'jo@test.invalid');
insert into public.link_reads (user_id, at) select id, now() - interval '3 hours' from auth.users, generate_series(1, 79) where email = 'jo@test.invalid';
select pg_temp.act_as('jo');
do $$ begin
  assert public.take_link_read(), 'the 100th of the day';
  assert not public.take_link_read(), 'not the 101st';
end $$;
reset role;
update public.link_reads set at = now() - interval '25 hours' where user_id = (select id from auth.users where email = 'jo@test.invalid');
select pg_temp.act_as('kim');
do $$ begin assert public.take_link_read(); end $$;
reset role;
do $$ begin assert (select count(*) from public.link_reads) = 2, 'times older than a day go, also those of others'; end $$;

-- ---------- another person ----------
select pg_temp.act_as('kim');
select pg_temp.company('kimv', 'Vendor'), pg_temp.job('kimjob', 'Kim job'), pg_temp.contact('kimc', 'Kim contact', 'kimv');
do $$ declare n int; begin
  assert pg_temp.alike('Acme Staffing Inc') is null, 'kim does not learn of a company';
  update public.contacts set archived_at = now() where id = pg_temp.v('dup'); get diagnostics n = row_count; assert n = 0, 'nor archives a contact';
  update public.companies set archived_at = now() where id = pg_temp.v('b'); get diagnostics n = row_count; assert n = 0, 'nor a company';
  delete from public.contacts where id = pg_temp.v('dup'); get diagnostics n = row_count; assert n = 0, 'and a delete does not say that it was sent';
  assert not exists (select 1 from public.interviews), 'nor sees an interview';
  -- Without "where": a condition would also need the right to see the row, and hide a rule that lets anyone change it.
  update public.interviews set status = 'cancelled'; get diagnostics n = row_count; assert n = 0, 'nor changes one';
end $$;
select pg_temp.refused($q$delete from public.interviews$q$, 'permission denied', '42501');                                   -- nobody can
select pg_temp.refused($q$insert into public.interviews (user_id, submission_id, starts_at) values (auth.uid(), pg_temp.v('sub'), now())$q$, 'no longer exists', 'P0001');
select pg_temp.refused($q$insert into public.interviews (user_id, submission_id, starts_at) values (auth.uid(), gen_random_uuid(), now())$q$, 'no longer exists', 'P0001');
select pg_temp.refused($q$insert into public.companies (user_id, workspace_id, name) values (auth.uid(), pg_temp.v('ws'), 'Forged')$q$, 'row-level security', '42501');
select pg_temp.refused($q$update public.contacts set company_id = pg_temp.v('b') where id = pg_temp.v('kimc')$q$, 'foreign key', '23503');
do $$ begin assert not exists (select 1 from public.activities), 'a refused move leaves no note'; end $$;

-- ---------- organizations work as before ----------
insert into t values ('org', public.create_workspace('organization', 'Kim Org'));
reset role;
insert into public.workspace_members (workspace_id, user_id, role) select pg_temp.v('org'), id, 'recruiter' from auth.users where email = 'ori@test.invalid';
select pg_temp.act_as('ori', pg_temp.v('org')::text);
do $$ declare c uuid; p uuid; j uuid; r uuid; s uuid; begin
  insert into public.companies (workspace_id, user_id, name) values (pg_temp.v('org'), auth.uid(), 'Org vendor') returning id into c;
  insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('org'), auth.uid(), 'Org job') returning id into j;
  insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('org'), auth.uid(), 'Candidate') returning id into p;
  insert into public.contacts (workspace_id, user_id, full_name, company_id) values (pg_temp.v('org'), auth.uid(), 'Recruiter', c) returning id into r;
  insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (pg_temp.v('org'), auth.uid(), p, 'w2') returning id into p;
  insert into public.submissions (workspace_id, user_id, job_id, candidate_id, recruiter_id) values (pg_temp.v('org'), auth.uid(), j, p, r) returning id into s;
  insert into t values ('orgsub', s), ('orgr', r);
  update public.contacts set company_id = null where id = r;
  assert not exists (select 1 from public.activities), 'no note about a move';
  assert pg_temp.alike('Org vendor') is null, 'only personal companies are compared';
end $$;
reset role;
update public.submissions set submitted_at = now(), contacted_at = now() where id = pg_temp.v('orgsub');
select pg_temp.act_as('ori', pg_temp.v('org')::text);
delete from public.contacts where id = pg_temp.v('orgr');
do $$ begin
  assert (select recruiter_id is null from public.submissions where id = pg_temp.v('orgsub')), 'a contact can still be deleted';
  perform pg_temp.act_as('ori', pg_temp.v('ws')::text);
  assert not exists (select 1 from public.companies) and not exists (select 1 from public.contacts) and not exists (select 1 from public.interviews), 'and opens nothing personal';
end $$;
reset role;
do $$ begin assert not exists (select 1 from public.job_events where workspace_id = pg_temp.v('org')), 'organizations use the audit log'; end $$;

-- ---------- signed out ----------
set local role anon;
select pg_temp.refused($q$select * from public.link_reads$q$, 'permission denied', '42501');
select pg_temp.refused($q$select public.take_link_read()$q$, 'permission denied', '42501');
select pg_temp.refused($q$select * from public.similar_companies('x', 'x')$q$, 'permission denied', '42501');
select public.record_error('render /app/submissions/[id]', '23505', null), public.record_error('render /app/submissions/7', '23505', null);
reset role;
do $$ begin
  assert (select array_agg(place order by id) from (select * from public.app_errors order by id desc limit 2) x) = array['render /app/submissions/[id]', 'other'], 'errors of the new page have a name';
end $$;

-- ---------- deleting a workspace, and an account, with recruiters of sent submissions ----------
select pg_temp.act_as('kim');
select pg_temp.sub('kimsub', 'kimjob', 'kimv', 'submitted', 'kimc');
select pg_temp.refused($q$delete from public.contacts where id = pg_temp.v('kimc')$q$, 'Archive this contact instead.', 'P0001');
reset role;
delete from public.workspaces where type = 'personal' and created_by = (select id from auth.users where email = 'kim@test.invalid');
delete from public.workspaces where id = pg_temp.v('org');
delete from auth.users where email = 'jo@test.invalid';
do $$ begin
  assert not exists (select 1 from public.contacts where id in (pg_temp.v('kimc'), pg_temp.v('dup'))) and not exists (select 1 from public.submissions where id in (pg_temp.v('kimsub'), pg_temp.v('sub'), pg_temp.v('orgsub'))), 'nothing stops them';
  assert not exists (select 1 from public.link_reads l left join auth.users u on u.id = l.user_id where u.id is null), 'and the times go with the account';
end $$;
rollback;
\o
\echo 'Submission workflow tests passed'
