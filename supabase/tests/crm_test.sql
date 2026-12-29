-- Who can see and change contacts, companies, tasks and activities. Run with scripts/test-db.sh (local Postgres only).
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
create function pg_temp.names() returns text[] language sql as $$ select array_agg(full_name order by full_name) from public.contacts $$;

insert into auth.users (email) select n || '@test.invalid' from unnest(array['ann', 'mia', 'fred', 'omar']) n;
select pg_temp.act_as('ann');
insert into t values ('acme', public.create_workspace('organization', 'Acme')), ('annme', public.personal_workspace());
select pg_temp.act_as('omar');
insert into t values ('other', public.create_workspace('organization', 'Other'));
reset role;
insert into public.workspace_members values (pg_temp.v('acme'), pg_temp.id_of('mia'), 'member'), (pg_temp.v('acme'), pg_temp.id_of('fred'), 'finance');

-- ---- colleagues share records; nobody else sees them
select pg_temp.act_as('ann');
with c as (insert into public.companies (workspace_id, user_id, name) values (pg_temp.v('acme'), auth.uid(), 'Vendor') returning id) insert into t select 'vendor', id from c;
with c as (insert into public.contacts (workspace_id, user_id, company_id, full_name, email, owner_id)
  values (pg_temp.v('acme'), auth.uid(), pg_temp.v('vendor'), 'Rick', 'rick@x.test', pg_temp.id_of('mia')) returning id) insert into t select 'rick', id from c;
insert into public.contacts (user_id, full_name) values (auth.uid(), 'Private friend');
select pg_temp.act_as('mia');
do $$ begin assert pg_temp.names() = array['Rick'], 'a colleague sees the shared contact and not the private one'; end $$;
insert into public.activities (workspace_id, user_id, kind, summary, contact_id) values (pg_temp.v('acme'), auth.uid(), 'call', 'Called', pg_temp.v('rick'));
insert into public.tasks (workspace_id, user_id, title, contact_id, assignee_id) values (pg_temp.v('acme'), auth.uid(), 'Call back', pg_temp.v('rick'), pg_temp.id_of('ann'));
update public.contacts set title = 'Recruiter' where id = pg_temp.v('rick');
do $$ begin
  assert (select title = 'Recruiter' and last_contacted_at is not null from public.contacts), 'a colleague can work on a contact someone else added';
end $$;
select pg_temp.act_as('omar');
do $$ begin
  assert pg_temp.names() is null and not exists (select 1 from public.tasks) and not exists (select 1 from public.activities)
    and not exists (select 1 from public.companies), 'another company sees nothing';
  assert not exists (select 1 from public.similar_contacts(pg_temp.v('acme'), 'Rick', null, null)), 'nor through the duplicate check';
end $$;
update public.contacts set full_name = 'hacked';
delete from public.contacts;
select pg_temp.refused($$insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), auth.uid(), 'x')$$, 'row-level security');
select pg_temp.refused($$insert into public.contacts (workspace_id, user_id, company_id, full_name) values (pg_temp.v('other'), auth.uid(), pg_temp.v('vendor'), 'x')$$, 'foreign key');
select pg_temp.refused($$insert into public.contacts (workspace_id, user_id, owner_id, full_name) values (pg_temp.v('other'), auth.uid(), pg_temp.id_of('ann'), 'x')$$, 'foreign key');
select pg_temp.refused($$select public.merge_contacts(pg_temp.v('rick'), pg_temp.v('rick'))$$, 'cannot be merged');

-- ---- the workspace of the page narrows what a query touches, and never widens it
select pg_temp.act_as('ann', 'personal');
do $$ begin assert pg_temp.names() = array['Private friend'], 'personal pages show personal contacts only'; end $$;
select pg_temp.refused($$insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), auth.uid(), 'x')$$, 'row-level security');
select pg_temp.act_as('ann', (select v::text from t where k = 'acme'));
do $$ begin assert pg_temp.names() = array['Rick'], 'company pages show company contacts only'; end $$;
select pg_temp.act_as('omar', (select v::text from t where k = 'acme'));
do $$ begin assert pg_temp.names() is null, 'naming a workspace gives no access'; end $$;
select pg_temp.act_as('ann', 'nonsense');
do $$ begin assert pg_temp.names() is null, 'an unknown workspace shows nothing'; end $$;

-- ---- roles
select pg_temp.act_as('fred');
do $$ declare n int; begin
  assert pg_temp.names() = array['Rick'], 'finance can read contacts';
  update public.contacts set title = 'x'; get diagnostics n = row_count; assert n = 0, 'but not change them';
  delete from public.companies; get diagnostics n = row_count; assert n = 0, 'or delete companies';
end $$;
select pg_temp.refused($$insert into public.tasks (workspace_id, user_id, title) values (pg_temp.v('acme'), auth.uid(), 'x')$$, 'row-level security');
select pg_temp.act_as('mia');
select pg_temp.refused($$insert into public.jobs (workspace_id, user_id, title) values (pg_temp.v('acme'), auth.uid(), 'x')$$, 'row-level security');
select pg_temp.refused($$insert into public.contacts (workspace_id, user_id, full_name) values (pg_temp.v('acme'), pg_temp.id_of('ann'), 'x')$$, 'row-level security');
select pg_temp.refused($$update public.contacts set workspace_id = public.personal_workspace()$$, 'cannot be moved');
select pg_temp.refused($$update public.contacts set user_id = auth.uid()$$, 'cannot be moved');

-- ---- duplicates and merging
select pg_temp.act_as('ann');
with c as (insert into public.contacts (workspace_id, user_id, full_name, email, phone, notes, tags) values
  (pg_temp.v('acme'), auth.uid(), 'Richard', 'RICK@x.test', '+1 (555) 010-2030', 'Likes golf', '{java}') returning id) insert into t select 'richard', id from c;
insert into public.contacts (workspace_id, user_id, full_name, phone) values (pg_temp.v('acme'), auth.uid(), 'Someone', '555-010-2030');
insert into public.tasks (workspace_id, user_id, title, contact_id) values (pg_temp.v('acme'), auth.uid(), 'From Richard', pg_temp.v('richard'));
do $$ begin
  assert (select array_agg(reason order by reason) from public.duplicate_contacts(pg_temp.v('acme'))) = array['Same email', 'Same phone'], 'finds both pairs once';
  assert (select count(*) from public.similar_contacts(pg_temp.v('acme'), 'rick ', null, null)) = 1, 'finds the same name';
  assert not exists (select 1 from public.similar_contacts(pg_temp.v('acme'), 'New', '', '')), 'empty details match nobody';
end $$;
select pg_temp.act_as('fred');
select pg_temp.refused($$select public.merge_contacts(pg_temp.v('rick'), pg_temp.v('richard'))$$, 'cannot be merged');
select pg_temp.act_as('mia');
select public.merge_contacts(pg_temp.v('rick'), pg_temp.v('richard'));
do $$ declare c public.contacts; begin
  select * into c from public.contacts where id = pg_temp.v('rick');
  assert c.full_name = 'Rick' and c.phone = '+1 (555) 010-2030' and c.tags = '{java}', 'empty details are filled in';
  assert c.notes like '%Likes golf%' and c.notes like '%Name: Richard%' and c.notes like '%RICK@x.test%', 'different details are kept in the notes';
  assert not exists (select 1 from public.contacts where id = pg_temp.v('richard')), 'the duplicate is gone';
  assert (select count(*) from public.tasks where contact_id = c.id) = 2, 'its tasks moved over';
end $$;
select pg_temp.act_as('ann');
do $$ begin
  assert (select array_agg(action order by action) from public.audit_logs where action like 'contact%') = array['contact.deleted', 'contact.merged'], 'merging is logged';
end $$;

-- ---- up to when Gmail was read: forgotten with another address or mailbox, kept otherwise
insert into t select 'friend', id from public.contacts where full_name = 'Private friend';
update public.contacts set email = 'pat@x.test' where id = pg_temp.v('friend');
create function pg_temp.read_again() returns boolean language sql as $$ select gmail_read_at is null from public.contacts where id = pg_temp.v('friend') $$;
update public.contacts set gmail_read_at = now() where id in (pg_temp.v('friend'), pg_temp.v('rick'));
update public.contacts set title = 'Friend', email = ' PAT@x.test' where id = pg_temp.v('friend');
insert into public.activities (user_id, kind, summary, contact_id) values (auth.uid(), 'call', 'Called Pat', pg_temp.v('friend'));
do $$ begin assert not pg_temp.read_again(), 'a call, a title or capitals change nothing'; end $$;
update public.contacts set email = 'pat@y.test' where id = pg_temp.v('friend');
do $$ begin assert pg_temp.read_again(), 'another address is read from the beginning'; end $$;
update public.contacts set gmail_read_at = now() where id = pg_temp.v('friend');
update public.contacts set email = null where id = pg_temp.v('friend');
do $$ begin assert pg_temp.read_again(), 'so is a removed address'; end $$;
update public.contacts set gmail_read_at = now() where id = pg_temp.v('friend');
insert into public.gmail_connections (google_email, refresh_token_enc) values ('a@x.test', 'x');
do $$ begin assert pg_temp.read_again(), 'a new connection starts from the beginning'; end $$;
update public.contacts set gmail_read_at = now() where id = pg_temp.v('friend');
update public.gmail_connections set last_synced_at = now(), refresh_token_enc = 'y';
do $$ begin assert not pg_temp.read_again(), 'a sync or a new token for the same mailbox changes nothing'; end $$;
update public.gmail_connections set google_email = 'b@x.test';
do $$ begin assert pg_temp.read_again(), 'another mailbox starts from the beginning'; end $$;
-- Merging fills in an address, so it is read from the beginning too. The one that is kept keeps its time.
update public.contacts set gmail_read_at = now() where id in (pg_temp.v('friend'), pg_temp.v('rick'));
with c as (insert into public.contacts (user_id, full_name, email) values (auth.uid(), 'Pat', 'pat@x.test') returning id) insert into t select 'pat', id from c;
select public.merge_contacts(pg_temp.v('friend'), pg_temp.v('pat'));
do $$ begin
  assert pg_temp.read_again(), 'an address from a merged contact is read from the beginning';
  assert (select gmail_read_at is not null from public.contacts where id = pg_temp.v('rick')), 'the others keep theirs';
end $$;
select pg_temp.refused('select public.forget_gmail_read()', 'permission denied');
select pg_temp.act_as('omar');
insert into public.gmail_connections (google_email, refresh_token_enc) values ('o@x.test', 'x');
select pg_temp.act_as('ann');
do $$ begin assert (select gmail_read_at is not null from public.contacts where id = pg_temp.v('rick')), 'another person connecting Gmail changes nothing here'; end $$;

-- ---- when a colleague leaves, their work stays
reset role;
delete from auth.users where email = 'mia@test.invalid';
do $$ begin
  assert (select owner_id is null from public.contacts where id = pg_temp.v('rick')), 'the contact has no owner now';
  assert (select user_id is null from public.activities where summary = 'Called'), 'the call log stays';
end $$;
delete from public.workspaces where id = pg_temp.v('acme');
do $$ begin assert not exists (select 1 from public.companies where name = 'Vendor' and workspace_id = pg_temp.v('acme')), 'a workspace takes its records with it'; end $$;
rollback;
select 'CRM test passed.' as status;
