-- Who can see and change recruiting records, and that no rule can be skipped. Run with scripts/test-db.sh (local Postgres only).
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(who text, scope text default null) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = who || '@test.invalid'), true);
  perform set_config('request.headers', case when scope is null then '' else json_build_object('x-workspace', scope)::text end, true);
  set local role authenticated;
end $$;
create function pg_temp.id_of(who text) returns uuid language sql security definer as
$$ select id from auth.users where email = who || '@test.invalid' $$;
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

insert into auth.users (email) select n || '@test.invalid' from unnest(array['ann', 'rita', 'mia', 'fred', 'omar']) n;
select pg_temp.act_as('ann');
insert into t values ('acme', public.create_workspace('organization', 'Acme'));
select pg_temp.act_as('omar');
insert into t values ('other', public.create_workspace('organization', 'Other'));
reset role;
insert into public.workspace_members select pg_temp.v('acme'), pg_temp.id_of(n), r from (values ('rita', 'recruiter'), ('mia', 'member'), ('fred', 'finance')) x(n, r);

select pg_temp.act_as('rita');
with c as (insert into public.companies (workspace_id, user_id, name) values (pg_temp.v('acme'), auth.uid(), 'Vendor') returning id) insert into t select 'vendor', id from c;
with c as (insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), auth.uid(), 'Cara') returning id) insert into t select 'cara_contact', id from c;
with c as (insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), auth.uid(), 'Dan') returning id) insert into t select 'dan_contact', id from c;
with c as (insert into public.candidates (workspace_id, user_id, contact_id, arrangement, employer_id, skills, work_status)
  values (pg_temp.v('acme'), auth.uid(), pg_temp.v('cara_contact'), 'c2c', pg_temp.v('vendor'), '{java,sql}', 'H-1B') returning id) insert into t select 'cara', id from c;
with c as (insert into public.candidates (workspace_id, user_id, contact_id, arrangement, skills)
  values (pg_temp.v('acme'), auth.uid(), pg_temp.v('dan_contact'), 'w2', '{java}') returning id) insert into t select 'dan', id from c;
with c as (insert into public.jobs (workspace_id, user_id, title, skills) values (pg_temp.v('acme'), auth.uid(), 'Java dev', '{java,sql,aws}') returning id) insert into t select 'job', id from c;
with c as (insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('acme'), auth.uid(), 'Other job') returning id) insert into t select 'job2', id from c;
do $$ begin
  assert (select array_agg(full_name || ' ' || cardinality(shared) || ' ' || approved) from public.match_candidates(pg_temp.v('job'))) = array['Cara 2 false', 'Dan 1 false'], 'matches the best first';
end $$;
select pg_temp.refused($$insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (public.personal_workspace(), auth.uid(), pg_temp.v('dan_contact'), 'w2')$$, 'belong to an organization');
select pg_temp.refused($$insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('dan_contact'), 'w2')$$, 'duplicate key');

-- ---- approval needs every check; nothing is approved by itself
select pg_temp.refused($$select public.approve_candidate(pg_temp.v('cara'), true)$$, 'Still missing: Candidate consent, Work authorization documents, Outside-work permission, Written employer');
select pg_temp.refused($$update public.candidates set approved_at = now()$$, 'Approve button');
select pg_temp.refused(s, 'permission denied') from unnest(array[
  $$insert into public.candidate_checks (candidate_id, workspace_id, kind, status, evidence) values (pg_temp.v('cara'), pg_temp.v('acme'), 'consent', 'verified', 'x')$$,
  'update public.candidate_checks set expires_on = null', 'delete from public.candidate_checks',
  $$insert into public.placements (workspace_id, submission_id, candidate_id, arrangement, start_date) values (pg_temp.v('acme'), gen_random_uuid(), pg_temp.v('cara'), 'w2', now())$$,
  'update public.placements set start_date = now()', 'delete from public.interviews', 'delete from public.offers', 'update public.offers set rate = 1',
  'select public.move_candidate(null, null)', 'select public.require_candidate(null)']) s;
select pg_temp.refused($$select public.set_candidate_check(pg_temp.v('cara'), 'work_authorization', 'not_required', 'has a visa', null)$$, 'always required');
select pg_temp.refused($$select public.set_candidate_check(pg_temp.v('cara'), 'employer_authorization', 'not_required', 'trust me', null)$$, 'written authorization');
select pg_temp.refused($$select public.set_candidate_check(pg_temp.v('cara'), 'consent', 'verified', ' ', null)$$, 'Write what you checked');
select pg_temp.refused($$select public.set_candidate_check(pg_temp.v('cara'), 'consent', 'verified', 'Email', current_date - 1)$$, 'already expired');
select public.set_candidate_check(pg_temp.v(p), k, case when k in ('outside_work', 'transfer') then 'not_required' else 'verified' end, 'Seen on file', case when k = 'work_authorization' then current_date + 30 end)
  from unnest(array['cara', 'dan']) p, unnest(array['consent', 'work_authorization', 'outside_work', 'employer_authorization', 'transfer']) k;
do $$ begin
  assert (select bool_and(approved_at is null and cardinality(public.missing_checks(c)) = 0) from public.candidates c), 'complete, but not approved by itself';
end $$;
select public.approve_candidate(pg_temp.v('cara'), true);
do $$ begin assert (select approved_by = auth.uid() from public.candidates where id = pg_temp.v('cara')), 'approval is signed'; end $$;
select public.set_candidate_check(pg_temp.v('cara'), 'consent', 'verified', 'New signed form', null);
do $$ begin assert (select approved_at is null from public.candidates where id = pg_temp.v('cara')), 'a changed check needs a new approval'; end $$;
select public.approve_candidate(pg_temp.v('cara'), true);
update public.candidates set arrangement = 'w2' where id = pg_temp.v('cara');
do $$ begin assert (select approved_at is null from public.candidates where id = pg_temp.v('cara')), 'so does another arrangement'; end $$;
update public.candidates set arrangement = 'c2c' where id = pg_temp.v('cara');

-- ---- nothing goes to a client before every check
select pg_temp.refused($$insert into public.submissions (workspace_id, user_id, job_id) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'))$$, 'Choose a candidate');
select pg_temp.refused($$insert into public.submissions (workspace_id, user_id, job_id, candidate_id, status) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'), pg_temp.v('cara'), 'submitted')$$, 'starts as a prospect');
select pg_temp.refused($$insert into public.submissions (workspace_id, user_id, job_id, candidate_id, rtr) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'), pg_temp.v('cara'), 'signed')$$, 'starts as a prospect');
with c as (insert into public.submissions (workspace_id, user_id, job_id, candidate_id, rate) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'), pg_temp.v('cara'), 80) returning id) insert into t select 'sub', id from c;
with c as (insert into public.submissions (workspace_id, user_id, job_id, candidate_id) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'), pg_temp.v('dan')) returning id) insert into t select 'sub2', id from c;
select pg_temp.refused($$insert into public.submissions (workspace_id, user_id, job_id, candidate_id, vendor_id) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('job'), pg_temp.v('cara'), pg_temp.v('vendor'))$$, 'duplicate key');
select pg_temp.refused($$update public.submissions set status = 'submitted' where id = pg_temp.v('sub')$$, 'Approval of the candidate, Signed right to represent, Candidate''s agreement to this job and rate, Eligibility for this job');
select pg_temp.refused($$update public.submissions set status = 'accepted' where id = pg_temp.v('sub')$$, 'Not ready to send');
select pg_temp.refused($$update public.submissions set rtr = 'signed'$$, 'under Before sending');
select pg_temp.refused($$update public.submissions set eligibility_confirmed_at = now()$$, 'under Before sending');
select pg_temp.refused($$update public.submissions set job_id = pg_temp.v('job2') where id = pg_temp.v('sub')$$, 'cannot change');
select pg_temp.refused($$insert into public.interviews (workspace_id, user_id, submission_id, starts_at) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), now())$$, 'not with the client');
select pg_temp.refused($$insert into public.offers (workspace_id, user_id, submission_id, rate) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), 70)$$, 'not with the client');
select pg_temp.refused($$select public.set_submission_checks(pg_temp.v('sub'), 'signed', current_date, true, '')$$, 'visa type alone is not enough');
select pg_temp.refused($$select public.set_submission_checks(pg_temp.v('sub'), 'signed', current_date + 5, false, null)$$, 'in the future');
select public.set_submission_checks(pg_temp.v('sub'), 'signed', current_date, true, 'Client accepts C2C; papers cover this work site');
select pg_temp.refused($$update public.submissions set status = 'submitted' where id = pg_temp.v('sub')$$, 'missing: Approval of the candidate.');
select public.approve_candidate(pg_temp.v('cara'), true);

-- A new rate needs a new agreement.
update public.submissions set rate = 75 where id = pg_temp.v('sub');
do $$ begin assert (select rtr = 'pending' and candidate_agreed_on is null from public.submissions where id = pg_temp.v('sub')), 'the old agreement does not cover the new rate'; end $$;
select public.set_submission_checks(pg_temp.v('sub'), 'signed', current_date, true, 'Client accepts C2C; papers cover this work site');

-- Papers that expired stop a submission, even though the approval is still there.
reset role;
update public.candidate_checks set expires_on = current_date - 1 where candidate_id = pg_temp.v('cara') and kind = 'work_authorization';
select pg_temp.act_as('rita');
select pg_temp.refused($$update public.submissions set status = 'submitted' where id = pg_temp.v('sub')$$, 'missing: Work authorization documents.');
select public.set_candidate_check(pg_temp.v('cara'), 'work_authorization', 'verified', 'New papers', current_date + 300);
select public.approve_candidate(pg_temp.v('cara'), true);
update public.candidates set status = 'inactive' where id = pg_temp.v('cara');
select pg_temp.refused($$update public.submissions set status = 'submitted' where id = pg_temp.v('sub')$$, 'inactive');
update public.candidates set status = 'active' where id = pg_temp.v('cara');
update public.submissions set status = 'submitted' where id = pg_temp.v('sub');
do $$ begin assert (select submitted_at is not null from public.submissions where id = pg_temp.v('sub')), 'the send time is recorded'; end $$;

-- ---- from sent to placed
select pg_temp.refused($$update public.submissions set rate = 90 where id = pg_temp.v('sub')$$, 'already sent with these terms');
select pg_temp.refused($$select public.set_submission_checks(pg_temp.v('sub'), 'declined', null, false, null)$$, 'Withdraw it first');
select pg_temp.refused($$delete from public.submissions where id = pg_temp.v('sub')$$, 'cannot be deleted');
select pg_temp.refused($$delete from public.jobs where id = pg_temp.v('job')$$, 'cannot be deleted');
select pg_temp.refused($$update public.submissions set status = 'accepted' where id = pg_temp.v('sub')$$, 'offer as accepted first');
select pg_temp.refused($$update public.submissions set status = 'offer' where id = pg_temp.v('sub')$$, 'Add the offer first');
insert into public.interviews (workspace_id, user_id, submission_id, starts_at) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), now() + interval '1 day');
do $$ begin assert (select status = 'interviewing' from public.submissions where id = pg_temp.v('sub')), 'an interview moves it along'; end $$;
select pg_temp.refused($$select public.create_placement(pg_temp.v('sub'), current_date, null)$$, 'offer as accepted first');
with c as (insert into public.offers (workspace_id, user_id, submission_id, rate) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), 70.55) returning id) insert into t select 'offer1', id from c;
select pg_temp.refused($$insert into public.offers (workspace_id, user_id, submission_id, rate) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), 71)$$, 'duplicate key');
update public.offers set status = 'declined' where id = pg_temp.v('offer1');
select pg_temp.refused($$update public.offers set status = 'accepted' where id = pg_temp.v('offer1')$$, 'already closed');
with c as (insert into public.offers (workspace_id, user_id, submission_id, rate) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), 72.10) returning id) insert into t select 'offer2', id from c;
update public.offers set status = 'accepted' where id = pg_temp.v('offer2');
do $$ begin assert (select status = 'accepted' from public.submissions where id = pg_temp.v('sub')), 'accepting the offer accepts the submission'; end $$;
select pg_temp.refused($$select public.create_placement(pg_temp.v('sub'), current_date, current_date - 1)$$, 'after the start date');
insert into t values ('placement', public.create_placement(pg_temp.v('sub'), current_date, null));
select pg_temp.refused($$select public.create_placement(pg_temp.v('sub'), current_date, null)$$, 'already exists');
select pg_temp.refused($$update public.submissions set status = 'withdrawn' where id = pg_temp.v('sub')$$, 'led to a placement');
select pg_temp.refused($$update public.offers set status = 'withdrawn' where id = pg_temp.v('offer2')$$, 'led to a placement');
select pg_temp.refused($$delete from public.candidates where id = pg_temp.v('cara')$$, 'foreign key');
select pg_temp.refused($$delete from public.contacts where id = pg_temp.v('cara_contact')$$, 'foreign key');

-- ---- everyone else
do $$ declare who text; tab text; n int; begin
  foreach who in array array['mia', 'fred', 'omar'] loop
    perform pg_temp.act_as(who, case when who = 'omar' then pg_temp.v('acme')::text end);
    foreach tab in array array['candidates', 'candidate_checks', 'jobs', 'submissions', 'interviews', 'offers', 'placements'] loop
      execute format('select count(*) from public.%I', tab) into n;
      assert n = 0, who || ' must not see ' || tab;
    end loop;
    update public.candidates set notes = 'x'; get diagnostics n = row_count; assert n = 0, who || ' cannot change candidates';
    update public.offers set status = 'withdrawn'; get diagnostics n = row_count; assert n = 0, who || ' cannot change offers';
    assert not exists (select 1 from public.match_candidates(pg_temp.v('job'))), who || ' gets no matches';
    perform pg_temp.refused(s, 'do not have access') from unnest(array[
      $q$select public.approve_candidate(pg_temp.v('dan'), true)$q$,
      $q$select public.set_candidate_check(pg_temp.v('dan'), 'consent', 'verified', 'hello', null)$q$,
      $q$select public.set_submission_checks(pg_temp.v('sub2'), 'signed', current_date, true, 'hello')$q$,
      $q$select public.create_placement(pg_temp.v('sub'), current_date, null)$q$,
      $q$select public.close_placement(pg_temp.v('placement'), 'ended', current_date, 'x')$q$]) s;
    perform pg_temp.refused($q$insert into public.interviews (workspace_id, user_id, submission_id, starts_at) values (pg_temp.v('acme'), auth.uid(), pg_temp.v('sub'), now())$q$, '');
  end loop;
end $$;
select pg_temp.act_as('omar');
with c as (insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('other'), auth.uid(), 'Mine') returning id) insert into t select 'omarjob', id from c;
select pg_temp.refused($$insert into public.candidates (workspace_id, user_id, contact_id, arrangement) values (pg_temp.v('other'), auth.uid(), pg_temp.v('dan_contact'), 'w2')$$, 'foreign key');
select pg_temp.refused($$insert into public.submissions (workspace_id, user_id, job_id, candidate_id) values (pg_temp.v('other'), auth.uid(), pg_temp.v('omarjob'), pg_temp.v('dan'))$$, 'foreign key');
select set_config('role', 'anon', true);
select pg_temp.refused(s, 'permission denied') from unnest(array['select * from public.candidates', 'select public.approve_candidate(null, true)']) s;

-- ---- a personal job search needs none of this
select pg_temp.act_as('omar', 'personal');
with j as (insert into public.jobs (user_id, title) values (auth.uid(), 'My job') returning id)
  insert into public.submissions (user_id, job_id, status, rtr) select auth.uid(), id, 'submitted', 'signed' from j;
select pg_temp.refused($$insert into public.submissions (user_id, job_id) select auth.uid(), id from public.jobs$$, 'duplicate key');
delete from public.jobs;

-- ---- closing a placement, merging contacts, history
select pg_temp.act_as('rita');
select pg_temp.refused($$select public.close_placement(pg_temp.v('placement'), 'ended', current_date, ' ')$$, 'Enter a reason');
select pg_temp.refused($$select public.close_placement(pg_temp.v('placement'), 'ended', current_date - 1, 'Done')$$, 'on or after');
select public.close_placement(pg_temp.v('placement'), 'cancelled', null, 'Client froze hiring');
insert into t values ('placement2', public.create_placement(pg_temp.v('sub'), current_date, null));
select public.close_placement(pg_temp.v('placement2'), 'ended', current_date + 90, 'Contract ended');
select pg_temp.refused($$select public.merge_contacts(pg_temp.v('cara_contact'), pg_temp.v('dan_contact'))$$, 'Both contacts are candidates');
with c as (insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), auth.uid(), 'Daniel') returning id) insert into t select 'daniel', id from c;
select public.merge_contacts(pg_temp.v('daniel'), pg_temp.v('dan_contact'));
do $$ begin assert (select contact_id = pg_temp.v('daniel') from public.candidates where id = pg_temp.v('dan')), 'the candidate moves to the kept contact'; end $$;
delete from public.submissions where id = pg_temp.v('sub2');
delete from public.candidates where id = pg_temp.v('dan');
select pg_temp.act_as('ann');
do $$ declare a text[]; begin
  select array_agg(distinct action) into a from public.audit_logs where workspace_id = pg_temp.v('acme');
  assert a @> array['candidate.checked', 'candidate.approved', 'candidate.deleted', 'submission.moved', 'submission.checked', 'submission.rate_changed',
    'offer.open', 'offer.declined', 'offer.accepted', 'placement.created', 'placement.cancelled', 'placement.ended'], 'decisions are logged: ' || a::text;
  assert (select details ->> 'name' = 'Daniel' from public.audit_logs where action = 'candidate.deleted'), 'with the name';
end $$;
reset role;
delete from auth.users where email = 'rita@test.invalid';
do $$ begin assert (select approved_at is not null and approved_by is null from public.candidates where id = pg_temp.v('cara')), 'records outlive the recruiter'; end $$;
delete from public.workspaces where id = pg_temp.v('acme');
do $$ begin assert not exists (select 1 from public.candidates) and not exists (select 1 from public.placements), 'a workspace takes its records with it'; end $$;
rollback;
select 'Recruiting test passed.' as status;
