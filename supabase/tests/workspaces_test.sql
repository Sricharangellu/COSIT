-- Who can see and change what across workspaces. Run with scripts/test-db.sh (local Postgres only).
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(who text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', coalesce((select id::text from auth.users where email = who || '@test.invalid'), ''), true);
  execute case when who = 'anon' then 'set local role anon' else 'set local role authenticated' end;
end $$;
create function pg_temp.id_of(who text) returns uuid language sql security definer as
$$ select id from auth.users where email = who || '@test.invalid' $$;
-- Runs a statement that must be refused, and checks the reason.
create function pg_temp.refused(sql text, reason text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like '%' || reason || '%' then raise exception 'Wrong refusal for [%]: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
create temp table t (k text primary key, v text);
grant all on t to anon, authenticated;
create function pg_temp.v(key text) returns text language sql as $$ select v from t where k = key $$;

insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
select n || '@test.invalid', case when n <> 'unconfirmed' then now() end, jsonb_build_object('full_name', n)
from unnest(array['ann', 'adam', 'rita', 'fred', 'omar', 'unconfirmed']) n;

-- ---- creating workspaces
select pg_temp.act_as('ann');
insert into t values ('acme', public.create_workspace('organization', '  Acme  ')), ('annme', public.personal_workspace());
select pg_temp.refused($$select public.create_workspace('personal', 'Again')$$, 'already have a personal');
select pg_temp.refused($$select public.create_workspace('team', 'X')$$, 'Choose a personal');
select pg_temp.refused($$select public.create_workspace('organization', '  ')$$, 'Enter a name');
select pg_temp.act_as('omar');
insert into t values ('other', public.create_workspace('organization', 'Other Co'));
do $$ begin
  assert (select array_agg(name order by type desc) from public.workspaces) = array['Personal', 'Other Co'], 'omar sees only his own workspaces';
end $$;

-- ---- invitations
select pg_temp.act_as('ann');
insert into t select n, public.invite_member(pg_temp.v('acme')::uuid, upper(n) || '@test.invalid', r)
  from (values ('adam', 'admin'), ('rita', 'recruiter'), ('fred', 'finance'), ('unconfirmed', 'member')) x(n, r);
select pg_temp.refused(format('select public.invite_member(%L, %L, %L)', pg_temp.v('acme'), 'x@test.invalid', 'owner'), 'Choose a role');
select pg_temp.refused(format('select public.invite_member(%L, %L, %L)', pg_temp.v('acme'), 'nope', 'member'), 'valid email');
select pg_temp.refused(format('select public.invite_member(%L, %L, %L)', pg_temp.v('annme'), 'x@test.invalid', 'member'), 'only for you');
select pg_temp.refused('select token_hash from public.invitations', 'permission denied');

select pg_temp.act_as('omar');
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('rita')), 'different email');
select pg_temp.refused($$select public.accept_invitation('guess')$$, 'no longer valid');
select pg_temp.act_as('unconfirmed');
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('unconfirmed')), 'confirm your email');
do $$ declare n text; begin foreach n in array array['adam', 'rita', 'fred'] loop
  perform pg_temp.act_as(n);
  assert (select usable from public.invitation_preview(pg_temp.v(n))), 'invitation can be used';
  perform public.accept_invitation(pg_temp.v(n));
  assert not (select usable from public.invitation_preview(pg_temp.v(n))), 'invitation works once';
end loop; end $$;
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('fred')), 'no longer valid');

-- An invitation stops working when it is cancelled, replaced or 7 days old.
select pg_temp.act_as('ann');
select public.revoke_invitation(id) from public.invitations where email = 'unconfirmed@test.invalid';
insert into t values ('omar1', public.invite_member(pg_temp.v('acme')::uuid, 'omar@test.invalid', 'member'));
insert into t values ('omar2', public.invite_member(pg_temp.v('acme')::uuid, 'omar@test.invalid', 'member'));
reset role;
update auth.users set email_confirmed_at = now() where email = 'unconfirmed@test.invalid';
update public.invitations set expires_at = now() - interval '1 second' where email = 'omar@test.invalid' and revoked_at is null;
select pg_temp.act_as('unconfirmed');
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('unconfirmed')), 'no longer valid');
select pg_temp.act_as('omar');
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('omar1')), 'no longer valid');
select pg_temp.refused(format('select public.accept_invitation(%L)', pg_temp.v('omar2')), 'no longer valid');

-- ---- another organization's owner sees and changes nothing
do $$ declare a uuid := pg_temp.v('acme'); begin
  assert not exists (select 1 from public.workspaces where id = a), 'no workspace';
  assert not exists (select 1 from public.workspace_members where workspace_id = a), 'no members';
  assert not exists (select 1 from public.invitations where workspace_id = a), 'no invitations';
  assert not exists (select 1 from public.audit_logs where workspace_id = a), 'no audit log';
  assert not exists (select 1 from public.workspace_team(a)), 'no team list';
  assert not public.is_member(a) and not public.has_permission(a, 'crm.read'), 'no permissions';
end $$;
select pg_temp.refused(format(s, pg_temp.v('acme')), 'do not have access') from unnest(array[
  'select public.rename_workspace(%L, ''Mine'')',
  'select public.invite_member(%L, ''x@test.invalid'', ''member'')',
  'select public.set_member_role(%L, auth.uid(), ''owner'')',
  'select public.remove_member(%L, pg_temp.id_of(''ann''))']) s;
do $$ begin
  assert (select count(*) from public.profiles) = 1, 'only his own profile';
end $$;

-- ---- nobody writes the tables directly, not even an owner
select pg_temp.act_as('ann');
select pg_temp.refused(s, 'permission denied') from unnest(array[
  'insert into public.workspaces (type, name) values (''organization'', ''X'')',
  'update public.workspaces set name = ''X''',
  'insert into public.workspace_members select id, auth.uid(), ''owner'' from public.workspaces',
  'update public.workspace_members set role = ''owner''',
  'delete from public.workspace_members',
  'insert into public.role_permissions values (''member'', ''finance.read'')',
  'delete from public.audit_logs',
  'select public.write_audit(null, ''x'', ''{}'')']) s;

-- ---- roles
do $$ declare a uuid := pg_temp.v('acme'); begin
  perform pg_temp.act_as('rita');
  assert public.has_permission(a, 'recruiting.write') and not public.has_permission(a, 'finance.read'), 'recruiter has no finance';
  assert not exists (select 1 from public.invitations) and not exists (select 1 from public.audit_logs), 'recruiter sees no admin data';
  assert (select count(*) from public.workspace_team(a)) = 4, 'members see the team';
  perform pg_temp.act_as('fred');
  assert public.has_permission(a, 'finance.write') and not public.has_permission(a, 'recruiting.read'), 'finance has no candidates';
  perform pg_temp.act_as('adam');
  assert public.has_permission(a, 'members.manage') and not public.has_permission(a, 'billing.manage'), 'admin has no billing';
  assert not exists (select 1 from public.workspaces where id = pg_temp.v('annme')::uuid), 'admin cannot see the owner''s personal workspace';
end $$;
select pg_temp.act_as('rita');
select pg_temp.refused(format('select public.set_member_role(%L, auth.uid(), ''admin'')', pg_temp.v('acme')), 'do not have access');
select pg_temp.refused(format('select public.remove_member(%L, pg_temp.id_of(''fred''))', pg_temp.v('acme')), 'do not have access');
select pg_temp.act_as('adam');
select public.set_member_role(pg_temp.v('acme')::uuid, pg_temp.id_of('fred'), 'member');
select pg_temp.refused(format(s, pg_temp.v('acme')), 'Only an owner') from unnest(array[
  'select public.set_member_role(%L, auth.uid(), ''owner'')',
  'select public.set_member_role(%L, pg_temp.id_of(''rita''), ''admin'')',
  'select public.set_member_role(%L, pg_temp.id_of(''ann''), ''member'')',
  'select public.remove_member(%L, pg_temp.id_of(''ann''))',
  'select public.invite_member(%L, ''x@test.invalid'', ''admin'')']) s;
select public.remove_member(pg_temp.v('acme')::uuid, pg_temp.id_of('fred'));

-- ---- access ends at once, and a workspace always keeps an owner
select pg_temp.act_as('fred');
do $$ begin assert (select array_agg(type) from public.workspaces) = array['personal'], 'a removed member keeps only the personal workspace'; end $$;
select pg_temp.act_as('ann');
select pg_temp.refused(format('select public.remove_member(%L, auth.uid())', pg_temp.v('acme')), 'at least one owner');
select pg_temp.refused(format('select public.set_member_role(%L, auth.uid(), ''member'')', pg_temp.v('acme')), 'at least one owner');
select pg_temp.refused(format('select public.set_member_role(%L, auth.uid(), ''member'')', pg_temp.v('annme')), 'always has one owner');
select public.set_member_role(pg_temp.v('acme')::uuid, pg_temp.id_of('adam'), 'owner');
select public.remove_member(pg_temp.v('acme')::uuid, pg_temp.id_of('ann'));
select pg_temp.act_as('adam');
do $$ begin
  assert (select array_agg(action order by id) from public.audit_logs) = array['workspace.created', 'member.invited', 'member.invited',
    'member.invited', 'member.invited', 'member.joined', 'member.joined', 'member.joined', 'invitation.cancelled', 'member.invited',
    'member.invited', 'member.role_changed', 'member.removed', 'member.role_changed', 'member.left'], 'every change is logged';
end $$;

-- ---- without signing in: nothing
select pg_temp.act_as('anon');
select pg_temp.refused(s, 'permission denied') from unnest(array[
  'select * from public.workspaces', 'select * from public.roles',
  'select public.create_workspace(''organization'', ''X'')', 'select * from public.invitation_preview(''x'')']) s;

rollback;
select 'Workspace test passed.' as status;
