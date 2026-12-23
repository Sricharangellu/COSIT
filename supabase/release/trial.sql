-- TRIAL RUN: applies everything, then stops on purpose so that nothing is saved.
begin;
-- ===== 20261222000000_gmail_last_scanned
-- When Gmail was last scanned for contact suggestions. Kept apart from last_synced_at,
-- which is the starting point for the next email sync.
alter table public.gmail_connections add column last_scanned_at timestamptz;
-- ===== 20261223000000_workspaces
-- Workspaces, members, roles, invitations and their audit log. Safe to re-run.
-- Adds tables and functions only. Existing tables, data and access rules are not changed.
--
-- Browsers can only READ these tables, and only for workspaces they belong to. Every change goes through a
-- function below, which checks who is calling, their role in that workspace and the input.

-- ---------- 1. tables ----------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('personal', 'organization')),
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists workspaces_one_personal on public.workspaces (created_by) where type = 'personal';

create table if not exists public.roles (
  key text primary key,
  name text not null,
  description text not null,
  sort int not null
);
create table if not exists public.permissions (
  key text primary key,
  description text not null
);
create table if not exists public.role_permissions (
  role text not null references public.roles(key) on delete cascade,
  permission text not null references public.permissions(key) on delete cascade,
  primary key (role, permission)
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null references public.roles(key),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists workspace_members_user_idx on public.workspace_members (user_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  role text not null references public.roles(key),
  token_hash text not null unique,          -- the link itself is never stored
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz
);
create unique index if not exists invitations_one_open on public.invitations (workspace_id, email)
  where accepted_at is null and revoked_at is null;

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  details jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists audit_logs_workspace_idx on public.audit_logs (workspace_id, at desc);

-- ---------- 2. roles and what each may do ----------
insert into public.roles (key, name, description, sort) values
  ('owner',     'Owner',     'Everything, including billing and choosing admins and owners', 1),
  ('admin',     'Admin',     'Everything except billing and choosing admins and owners', 2),
  ('recruiter', 'Recruiter', 'Contacts, candidates and jobs. No finance', 3),
  ('finance',   'Finance',   'Finance records and contacts. No candidate details', 4),
  ('member',    'Member',    'Contacts and tasks only', 5)
on conflict (key) do update set name = excluded.name, description = excluded.description, sort = excluded.sort;

insert into public.permissions (key, description) values
  ('workspace.manage', 'Rename the workspace'),
  ('members.manage',   'Invite, change and remove people'),
  ('audit.read',       'See the audit log'),
  ('billing.manage',   'Manage the subscription'),
  ('crm.read',         'See contacts, companies and tasks'),
  ('crm.write',        'Change contacts, companies and tasks'),
  ('recruiting.read',  'See candidates, jobs and submissions'),
  ('recruiting.write', 'Change candidates, jobs and submissions'),
  ('finance.read',     'See invoices, payments and commissions'),
  ('finance.write',    'Change invoices, payments and commissions')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role, permission)
  select 'owner', key from public.permissions
  union all select 'admin', key from public.permissions where key <> 'billing.manage'
  union all select 'recruiter', unnest(array['crm.read', 'crm.write', 'recruiting.read', 'recruiting.write'])
  union all select 'finance', unnest(array['crm.read', 'finance.read', 'finance.write'])
  union all select 'member', unnest(array['crm.read', 'crm.write'])
on conflict do nothing;

-- ---------- 3. access checks, used by every tenant table's policies ----------
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.workspace_members where workspace_id = ws and user_id = auth.uid()) $$;

create or replace function public.has_permission(ws uuid, perm text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.workspace_members m
     join public.role_permissions p on p.role = m.role
     where m.workspace_id = ws and m.user_id = auth.uid() and p.permission = perm) $$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_logs enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;

drop policy if exists workspaces_read on public.workspaces;
create policy workspaces_read on public.workspaces for select to authenticated using (public.is_member(id));
drop policy if exists workspace_members_read on public.workspace_members;
create policy workspace_members_read on public.workspace_members for select to authenticated
  using (public.is_member(workspace_id));
drop policy if exists invitations_read on public.invitations;
create policy invitations_read on public.invitations for select to authenticated
  using (public.has_permission(workspace_id, 'members.manage'));
drop policy if exists audit_logs_read on public.audit_logs;
create policy audit_logs_read on public.audit_logs for select to authenticated
  using (public.has_permission(workspace_id, 'audit.read'));
drop policy if exists roles_read on public.roles;
create policy roles_read on public.roles for select to authenticated using (true);
drop policy if exists permissions_read on public.permissions;
create policy permissions_read on public.permissions for select to authenticated using (true);
drop policy if exists role_permissions_read on public.role_permissions;
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

-- Supabase grants every new table to anon and authenticated, so take that away first.
revoke all on public.workspaces, public.workspace_members, public.invitations, public.audit_logs,
  public.roles, public.permissions, public.role_permissions from anon, authenticated;
grant select on public.workspaces, public.workspace_members, public.audit_logs,
  public.roles, public.permissions, public.role_permissions to authenticated;
grant select (id, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, revoked_at)
  on public.invitations to authenticated;   -- not token_hash

-- ---------- 4. changes ----------
-- Messages raised with errcode P0001 (the default) are written for the person using the app.

-- Internal: the caller's role, after checking a permission. Locks the workspace so that two simultaneous
-- changes cannot, for example, each remove the other's last owner.
create or replace function public.require_permission(ws uuid, perm text) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.workspaces where id = ws for update;
  if not public.has_permission(ws, perm) then raise exception 'You do not have access to do this.'; end if;
  return (select role from public.workspace_members where workspace_id = ws and user_id = auth.uid());
end $$;

create or replace function public.write_audit(ws uuid, p_action text, p_details jsonb) returns void
language sql security definer set search_path = public as
$$ insert into public.audit_logs (workspace_id, actor_id, action, details) values (ws, auth.uid(), p_action, p_details) $$;

create or replace function public.create_workspace(p_type text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare ws uuid; n text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_type is null or p_type not in ('personal', 'organization') then raise exception 'Choose a personal or an organization workspace.'; end if;
  if char_length(n) not between 1 and 120 then raise exception 'Enter a name of up to 120 characters.'; end if;
  begin
    insert into public.workspaces (type, name, created_by) values (p_type, n, auth.uid()) returning id into ws;
  exception when unique_violation then raise exception 'You already have a personal workspace.'; end;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  perform public.write_audit(ws, 'workspace.created', jsonb_build_object('type', p_type, 'name', n));
  return ws;
end $$;

create or replace function public.rename_workspace(ws uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(p_name, '')); old text;
begin
  perform public.require_permission(ws, 'workspace.manage');
  if char_length(n) not between 1 and 120 then raise exception 'Enter a name of up to 120 characters.'; end if;
  select name into old from public.workspaces where id = ws;
  if old = n then return; end if;
  update public.workspaces set name = n, updated_at = now() where id = ws;
  perform public.write_audit(ws, 'workspace.renamed', jsonb_build_object('from', old, 'to', n));
end $$;

-- Names and emails of the people in a workspace, for its members only.
create or replace function public.workspace_team(ws uuid)
returns table (user_id uuid, full_name text, email text, role text, joined_at timestamptz)
language sql stable security definer set search_path = public as
$$ select m.user_id, p.full_name, u.email::text, m.role, m.created_at
   from public.workspace_members m
   join auth.users u on u.id = m.user_id
   left join public.profiles p on p.id = m.user_id
   join public.roles r on r.key = m.role
   where m.workspace_id = ws and public.is_member(ws)
   order by r.sort, m.created_at $$;

-- Returns the secret for the invitation link. It is shown once; only its hash is kept.
create or replace function public.invite_member(ws uuid, p_email text, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare mine text; e text := lower(btrim(coalesce(p_email, '')));
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  mine := public.require_permission(ws, 'members.manage');
  if (select type from public.workspaces where id = ws) = 'personal' then
    raise exception 'A personal workspace is only for you. Create an organization to work with others.';
  end if;
  if char_length(e) > 254 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if p_role = 'owner' or not exists (select 1 from public.roles where key = p_role) then raise exception 'Choose a role.'; end if;
  if p_role = 'admin' and mine <> 'owner' then raise exception 'Only an owner can add an admin.'; end if;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id
             where m.workspace_id = ws and lower(u.email) = e) then
    raise exception 'This person is already in the workspace.';
  end if;
  -- An admin may not replace an invitation that an owner made for an admin.
  if mine <> 'owner' and exists (select 1 from public.invitations where workspace_id = ws and email = e
       and role = 'admin' and accepted_at is null and revoked_at is null and expires_at > now()) then
    raise exception 'Only an owner can change this invitation.';
  end if;
  update public.invitations set revoked_at = now()
   where workspace_id = ws and email = e and accepted_at is null and revoked_at is null;
  insert into public.invitations (workspace_id, email, role, token_hash, invited_by)
  values (ws, e, p_role, encode(sha256(convert_to(token, 'UTF8')), 'hex'), auth.uid());
  perform public.write_audit(ws, 'member.invited', jsonb_build_object('email', e, 'role', p_role));
  return token;
end $$;

create or replace function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i public.invitations; mine text;
begin
  select * into i from public.invitations where id = p_id;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if i.id is null then raise exception 'You do not have access to do this.'; end if;
  mine := public.require_permission(i.workspace_id, 'members.manage');
  if i.role = 'admin' and mine <> 'owner' then raise exception 'Only an owner can change this invitation.'; end if;
  update public.invitations set revoked_at = now() where id = p_id and accepted_at is null and revoked_at is null;
  if found then perform public.write_audit(i.workspace_id, 'invitation.cancelled', jsonb_build_object('email', i.email)); end if;
end $$;

-- What the invitation page shows. Needs the secret link, and says nothing about other people's invitations.
create or replace function public.invitation_preview(p_token text)
returns table (workspace_name text, role_name text, email text, usable boolean)
language sql stable security definer set search_path = public as
$$ select w.name, r.name, i.email, i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
   from public.invitations i join public.workspaces w on w.id = i.workspace_id join public.roles r on r.key = i.role
   where auth.uid() is not null and i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') $$;

create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.invitations; mail text;
begin
  -- Only a confirmed address proves that the caller is the person who was invited.
  select lower(email) into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then raise exception 'Sign in and confirm your email first.'; end if;
  select * into i from public.invitations
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if i.id is null or i.accepted_at is not null or i.revoked_at is not null or i.expires_at <= now() then
    raise exception 'This invitation is no longer valid. Ask for a new one.';
  end if;
  if i.email <> mail then raise exception 'This invitation is for a different email address. Sign in with that address.'; end if;
  update public.invitations set accepted_at = now() where id = i.id;
  insert into public.workspace_members (workspace_id, user_id, role) values (i.workspace_id, auth.uid(), i.role)
    on conflict do nothing;
  perform public.write_audit(i.workspace_id, 'member.joined', jsonb_build_object('email', mail, 'role', i.role));
  return i.workspace_id;
end $$;

create or replace function public.set_member_role(ws uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare mine text; old text;
begin
  mine := public.require_permission(ws, 'members.manage');
  select role into old from public.workspace_members where workspace_id = ws and user_id = p_user;
  if old is null then raise exception 'This person is not in the workspace.'; end if;
  if not exists (select 1 from public.roles where key = p_role) then raise exception 'Choose a role.'; end if;
  if (select type from public.workspaces where id = ws) = 'personal' then raise exception 'A personal workspace always has one owner.'; end if;
  if old = p_role then return; end if;
  if mine <> 'owner' and (old in ('owner', 'admin') or p_role in ('owner', 'admin')) then
    raise exception 'Only an owner can change admins and owners.';
  end if;
  if old = 'owner' and (select count(*) from public.workspace_members where workspace_id = ws and role = 'owner') = 1 then
    raise exception 'A workspace needs at least one owner. Make someone else an owner first.';
  end if;
  update public.workspace_members set role = p_role where workspace_id = ws and user_id = p_user;
  perform public.write_audit(ws, 'member.role_changed', jsonb_build_object(
    'email', (select email from auth.users where id = p_user), 'from', old, 'to', p_role));
end $$;

-- Removes someone, or lets the caller leave.
create or replace function public.remove_member(ws uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mine text; old text;
begin
  if not public.is_member(ws) then raise exception 'You do not have access to do this.'; end if;
  if p_user is distinct from auth.uid() then
    mine := public.require_permission(ws, 'members.manage');
  else
    perform 1 from public.workspaces where id = ws for update;
  end if;
  select role into old from public.workspace_members where workspace_id = ws and user_id = p_user;
  if old is null then raise exception 'This person is not in the workspace.'; end if;
  if p_user <> auth.uid() and old in ('owner', 'admin') and mine <> 'owner' then
    raise exception 'Only an owner can change admins and owners.';
  end if;
  if old = 'owner' and (select count(*) from public.workspace_members where workspace_id = ws and role = 'owner') = 1 then
    raise exception 'A workspace needs at least one owner. Make someone else an owner first.';
  end if;
  delete from public.workspace_members where workspace_id = ws and user_id = p_user;
  perform public.write_audit(ws, case when p_user = auth.uid() then 'member.left' else 'member.removed' end,
    jsonb_build_object('email', (select email from auth.users where id = p_user), 'role', old));
end $$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
revoke all on function public.is_member(uuid), public.has_permission(uuid, text), public.require_permission(uuid, text),
  public.write_audit(uuid, text, jsonb), public.create_workspace(text, text), public.rename_workspace(uuid, text),
  public.workspace_team(uuid), public.invite_member(uuid, text, text), public.revoke_invitation(uuid),
  public.invitation_preview(text), public.accept_invitation(text), public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_member(uuid), public.has_permission(uuid, text),
  public.create_workspace(text, text), public.rename_workspace(uuid, text), public.workspace_team(uuid),
  public.invite_member(uuid, text, text), public.revoke_invitation(uuid), public.invitation_preview(text),
  public.accept_invitation(text), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid)
  to authenticated;
-- ===== 20261224000000_workspace_crm
-- Contacts, companies, tasks, activities, jobs and submissions now belong to a workspace, not to one person.
-- Existing records move to their owner's personal workspace. No record is deleted and no column is removed.
-- Run once, after 20261223000000_workspaces.sql. It is one transaction: if anything fails, nothing changes.
-- The app version before this one keeps working after it has run.

-- ---------- 1. everyone has a personal workspace ----------
create function public.add_personal_workspace(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  insert into public.workspaces (type, name, created_by) values ('personal', 'Personal', p_user)
    on conflict (created_by) where type = 'personal' do nothing returning id into ws;
  if ws is not null then
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, p_user, 'owner');
  end if;
end $$;

select public.add_personal_workspace(id) from auth.users;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  perform public.add_personal_workspace(new.id);
  return new;
end;
$$;

-- Deleting an account deletes its personal workspace and everything in it, as before.
create function public.drop_empty_personal_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.workspaces where id = old.workspace_id and type = 'personal';
  return null;
end $$;
create trigger workspace_members_drop_personal after delete on public.workspace_members
  for each row execute function public.drop_empty_personal_workspace();

-- ---------- 2. which workspaces a query may touch ----------
-- The app server sends the workspace that the page is about in the x-workspace header ('personal' or an id), so a
-- page can never mix in another workspace's records. The header only narrows: membership and role always decide.
create function public.workspaces_with(perm text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with asked as (select nullif(current_setting('request.headers', true), '')::json ->> 'x-workspace' as ws)
  select m.workspace_id
  from public.workspace_members m
  join public.role_permissions p on p.role = m.role and p.permission = perm
  join public.workspaces w on w.id = m.workspace_id
  cross join asked
  where m.user_id = auth.uid()
    and (asked.ws is null or asked.ws = w.id::text or (asked.ws = 'personal' and w.type = 'personal'))
$$;

create function public.personal_workspace() returns uuid
language sql stable security definer set search_path = '' as
$$ select id from public.workspaces where type = 'personal' and created_by = auth.uid() $$;

-- ---------- 3. move the records ----------
do $$
declare
  t text;
  c record;
  tables constant text[] := array['companies', 'contacts', 'jobs', 'submissions', 'tasks', 'activities'];
  area text;
  n bigint;
begin
  foreach t in array tables loop
    execute format('alter table public.%I add column workspace_id uuid references public.workspaces (id) on delete cascade', t);
    -- Without this, every record's "last updated" time would change.
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I r set workspace_id = w.id from public.workspaces w where w.type = ''personal'' and w.created_by = r.user_id', t);
    execute format('alter table public.%I enable trigger user', t);
    execute format('select count(*) from public.%I where workspace_id is null', t) into n;
    if n > 0 then raise exception '% rows in % have no workspace', n, t; end if;
    execute format('alter table public.%I alter column workspace_id set not null, alter column workspace_id set default public.personal_workspace()', t);
  end loop;

  -- Links between records must stay inside one workspace (they had to stay with one person).
  foreach t in array array['companies', 'contacts', 'jobs', 'submissions'] loop
    execute format('alter table public.%I add unique (id, workspace_id)', t);
  end loop;
  for c in
    select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint
    where contype = 'f' and conrelid = any (select ('public.' || x)::regclass from unnest(tables) x)
      and confrelid = any (select ('public.' || x)::regclass from unnest(tables) x)
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    execute format('alter table %s add constraint %I %s', c.tbl, replace(c.conname, 'user_id', 'workspace_id'), replace(c.def, 'user_id', 'workspace_id'));
  end loop;

  -- user_id now means "added by". A company's records outlive the account of the colleague who added them.
  foreach t in array tables loop
    execute format('alter table public.%I drop constraint %I, alter column user_id drop not null, add foreign key (user_id) references auth.users (id) on delete set null', t, t || '_user_id_fkey');

    area := case when t in ('jobs', 'submissions') then 'recruiting' else 'crm' end;
    execute format('drop policy "own rows: select" on public.%I', t);
    execute format('drop policy "own rows: insert" on public.%I', t);
    execute format('drop policy "own rows: update" on public.%I', t);
    execute format('drop policy "own rows: delete" on public.%I', t);
    execute format('create policy "workspace: select" on public.%I for select to authenticated using (workspace_id in (select public.workspaces_with(%L)))', t, area || '.read');
    execute format('create policy "workspace: insert" on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and workspace_id in (select public.workspaces_with(%L)))', t, area || '.write');
    execute format('create policy "workspace: update" on public.%I for update to authenticated using (workspace_id in (select public.workspaces_with(%L)))', t, area || '.write');
    execute format('create policy "workspace: delete" on public.%I for delete to authenticated using (workspace_id in (select public.workspaces_with(%L)))', t, area || '.write');
  end loop;
end $$;

-- A record keeps its workspace and the person who added it.
create function public.keep_origin() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and (new.workspace_id, new.user_id) is distinct from (old.workspace_id, old.user_id) then
    raise exception 'A record cannot be moved to another workspace or person.';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['companies', 'contacts', 'jobs', 'submissions', 'tasks', 'activities'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.keep_origin()', t || '_keep_origin', t);
  end loop;
end $$;

drop index public.companies_user_name_kind_uniq;
create unique index companies_workspace_name_kind_uniq on public.companies (workspace_id, kind, lower(name));
-- Pull request 9 adds a rule of one contact per email and person. If it is in place, make it per workspace.
do $$ begin
  if to_regclass('public.contacts_user_email_uniq') is not null then
    drop index public.contacts_user_email_uniq;
    create unique index contacts_workspace_email_uniq on public.contacts (workspace_id, lower(email)) where email is not null;
  end if;
end $$;
create index contacts_workspace_idx on public.contacts (workspace_id, full_name);
create index contacts_workspace_email_idx on public.contacts (workspace_id, lower(email));
create index jobs_workspace_idx on public.jobs (workspace_id, status, created_at desc);
create index submissions_workspace_idx on public.submissions (workspace_id, status);
create index tasks_workspace_open_idx on public.tasks (workspace_id, completed_at, due_at);
create index activities_workspace_idx on public.activities (workspace_id, occurred_at desc);

create or replace function public.touch_contact_last_contacted() returns trigger
language plpgsql as $$
begin
  if new.contact_id is not null and new.kind <> 'note' then
    update public.contacts
      set last_contacted_at = greatest(coalesce(last_contacted_at, new.occurred_at), new.occurred_at)
      where id = new.contact_id and workspace_id = new.workspace_id;
  end if;
  return new;
end;
$$;

-- ---------- 4. new contact and task details ----------
alter table public.contacts
  add column contact_type text check (contact_type in
    ('recruiter', 'vendor', 'employer', 'client', 'candidate', 'consultant', 'partner', 'other')),
  add column source text check (char_length(source) <= 120),
  add column tags text[] not null default '{}' check (cardinality(tags) <= 20),
  add column next_follow_up date,
  add column owner_id uuid,
  -- Only someone in the workspace can look after a contact. If they leave, the contact stays without an owner.
  add foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete set null (owner_id);
create index contacts_follow_up_idx on public.contacts (workspace_id, next_follow_up) where next_follow_up is not null;
create index contacts_tags_idx on public.contacts using gin (tags);
alter table public.tasks
  add column assignee_id uuid,
  add foreign key (workspace_id, assignee_id) references public.workspace_members (workspace_id, user_id) on delete set null (assignee_id);

-- ---------- 5. duplicates ----------
create function public.phone_key(p text) returns text language sql immutable set search_path = '' as
$$ select case when length(d) >= 7 then right(d, 10) end from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x $$;

-- Contacts that look like the one described: same email, phone or name. Runs with the caller's own access.
create function public.similar_contacts(ws uuid, p_name text, p_email text, p_phone text)
returns table (id uuid, full_name text, email text, phone text)
language sql stable set search_path = '' as $$
  select c.id, c.full_name, c.email, c.phone from public.contacts c
  where c.workspace_id = ws and (lower(c.email) = lower(btrim(p_email)) or public.phone_key(c.phone) = public.phone_key(p_phone)
    or lower(btrim(c.full_name)) = lower(btrim(p_name)))
  order by c.full_name limit 5
$$;

create function public.duplicate_contacts(ws uuid)
returns table (a_id uuid, a_name text, a_email text, a_phone text, b_id uuid, b_name text, b_email text, b_phone text, reason text)
language sql stable set search_path = '' as $$
  with c as (select id, full_name, email, phone, lower(email) as e, public.phone_key(phone) as p, lower(btrim(full_name)) as n
             from public.contacts where workspace_id = ws),
  pairs as (
    select a.id as a, b.id as b, 'Same email' as reason, 1 as rank from c a join c b on a.e = b.e and a.id < b.id
    union all select a.id, b.id, 'Same phone', 2 from c a join c b on a.p = b.p and a.id < b.id
    union all select a.id, b.id, 'Same name', 3 from c a join c b on a.n = b.n and a.id < b.id),
  best as (select distinct on (a, b) a, b, reason, rank from pairs order by a, b, rank)
  select x.id, x.full_name, x.email, x.phone, y.id, y.full_name, y.email, y.phone, best.reason
  from best join c x on x.id = best.a join c y on y.id = best.b
  order by best.rank, x.full_name, x.id, y.id limit 100
$$;

-- Which of these emails and phone numbers are already saved. Used by the import.
create function public.known_contacts(ws uuid, p_emails text[], p_phones text[]) returns table (email text, phone text)
language sql stable set search_path = '' as $$
  select lower(c.email), public.phone_key(c.phone) from public.contacts c
  where c.workspace_id = ws and (lower(c.email) = any (p_emails) or public.phone_key(c.phone) = any (p_phones))
$$;

-- Moves everything from one contact to another and deletes the emptied one. Details that both have and that differ
-- are kept in the notes, so nothing is lost.
create function public.merge_contacts(p_keep uuid, p_remove uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.contacts; r public.contacts; extra text; merged text;
begin
  perform 1 from public.contacts where id in (p_keep, p_remove) order by id for update;
  select * into k from public.contacts where id = p_keep;
  select * into r from public.contacts where id = p_remove;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if k.id is null or r.id is null or k.id = r.id or k.workspace_id <> r.workspace_id
     or k.workspace_id not in (select public.workspaces_with('crm.write')) then
    raise exception 'These contacts cannot be merged.';
  end if;
  select string_agg(label || ': ' || old, E'\n') into extra from (values
      ('Name', r.full_name, k.full_name), ('Title', r.title, k.title), ('Email', r.email, k.email), ('Phone', r.phone, k.phone),
      ('LinkedIn', r.linkedin_url, k.linkedin_url), ('Source', r.source, k.source), ('Type', r.contact_type, k.contact_type),
      ('Company', (select name from public.companies where id = r.company_id), (select name from public.companies where id = k.company_id)),
      ('Follow-up', r.next_follow_up::text, k.next_follow_up::text)
    ) x(label, old, kept) where old <> kept;
  merged := nullif(concat_ws(E'\n\n', k.notes, r.notes, 'Merged from ' || r.full_name || E':\n' || extra), '');
  if char_length(merged) > 5000 then raise exception 'The notes of these contacts are too long to combine. Shorten them first.'; end if;
  if (select count(distinct t) from unnest(k.tags || r.tags) t) > 20 then raise exception 'These contacts have more than 20 tags together. Remove some first.'; end if;

  update public.activities set contact_id = k.id where contact_id = r.id;
  update public.tasks set contact_id = k.id where contact_id = r.id;
  update public.submissions set recruiter_id = k.id where recruiter_id = r.id;
  delete from public.contacts where id = r.id;
  update public.contacts set
    title = coalesce(k.title, r.title), email = coalesce(k.email, r.email), phone = coalesce(k.phone, r.phone),
    linkedin_url = coalesce(k.linkedin_url, r.linkedin_url), source = coalesce(k.source, r.source),
    contact_type = coalesce(k.contact_type, r.contact_type), company_id = coalesce(k.company_id, r.company_id),
    owner_id = coalesce(k.owner_id, r.owner_id), next_follow_up = coalesce(k.next_follow_up, r.next_follow_up),
    last_contacted_at = greatest(k.last_contacted_at, r.last_contacted_at), notes = merged,
    tags = (select coalesce(array_agg(distinct t order by t), '{}') from unnest(k.tags || r.tags) t)
  where id = k.id;
  perform public.write_audit(k.workspace_id, 'contact.merged', jsonb_build_object('from', r.full_name, 'to', k.full_name));
end $$;

-- ---------- 6. deletions are logged ----------
create function public.log_crm_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Nothing to log when the whole workspace is being deleted.
  if exists (select 1 from public.workspaces where id = old.workspace_id) then
    perform public.write_audit(old.workspace_id, tg_argv[0], jsonb_build_object('name', to_jsonb(old) ->> tg_argv[1]));
  end if;
  return null;
end $$;
create trigger contacts_log_delete after delete on public.contacts
  for each row execute function public.log_crm_delete('contact.deleted', 'full_name');
create trigger companies_log_delete after delete on public.companies
  for each row execute function public.log_crm_delete('company.deleted', 'name');

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
revoke all on function public.add_personal_workspace(uuid), public.drop_empty_personal_workspace(), public.workspaces_with(text),
  public.personal_workspace(), public.keep_origin(), public.phone_key(text), public.similar_contacts(uuid, text, text, text),
  public.duplicate_contacts(uuid), public.known_contacts(uuid, text[], text[]), public.merge_contacts(uuid, uuid), public.log_crm_delete() from public, anon, authenticated;
grant execute on function public.workspaces_with(text), public.personal_workspace(), public.phone_key(text),
  public.similar_contacts(uuid, text, text, text), public.duplicate_contacts(uuid),
  public.known_contacts(uuid, text[], text[]), public.merge_contacts(uuid, uuid) to authenticated;
-- ===== 20261225000000_recruiting
-- Recruiting for organizations: candidates and their checks, submissions, interviews, offers and placements.
-- Run once, after 20261224000000_workspace_crm.sql. It is one transaction: if anything fails, nothing changes.
-- Adds tables, columns and rules. No record is changed or deleted. Personal job searches work as before.

-- ---------- 1. candidates ----------
-- A candidate is a contact plus details that only recruiting roles may see. Everyone with contacts sees the contact.
create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,          -- who added it
  contact_id uuid not null,
  owner_id uuid,
  status text not null default 'active' check (status in ('active', 'inactive')),
  arrangement text not null check (arrangement in ('w2', 'c2c', 'subcontract', '1099', 'direct_hire')),
  employer_id uuid,                                                    -- the company that employs them, if any
  skills text[] not null default '{}' check (cardinality(skills) <= 40),
  location text check (char_length(location) <= 120),
  availability text check (char_length(availability) <= 120),
  desired_rate numeric(10, 2) check (desired_rate >= 0),
  rate_unit public.rate_unit not null default 'hourly',
  work_status text check (char_length(work_status) <= 120),            -- what they told us. Never counts as verified.
  notes text check (char_length(notes) <= 5000),
  approved_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (contact_id, workspace_id),
  foreign key (contact_id, workspace_id) references public.contacts (id, workspace_id),
  foreign key (employer_id, workspace_id) references public.companies (id, workspace_id) on delete set null (employer_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete set null (owner_id)
);
create index candidates_workspace_idx on public.candidates (workspace_id, status, created_at desc);
create index candidates_skills_idx on public.candidates using gin (skills);
create trigger candidates_updated_at before update on public.candidates for each row execute function public.set_updated_at();

-- What was verified, by whom, on what evidence and until when. Written only by set_candidate_check.
create table public.candidate_checks (
  candidate_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('consent', 'work_authorization', 'outside_work', 'employer_authorization', 'transfer')),
  status text not null check (status in ('verified', 'not_required')),
  evidence text not null check (char_length(btrim(evidence)) between 3 and 500),
  expires_on date,
  checked_by uuid references auth.users (id) on delete set null,
  checked_at timestamptz not null default now(),
  primary key (candidate_id, kind),
  foreign key (candidate_id, workspace_id) references public.candidates (id, workspace_id) on delete cascade,
  check (status = 'verified' or kind not in ('consent', 'work_authorization'))
);
create index candidate_checks_expiry_idx on public.candidate_checks (workspace_id, expires_on) where expires_on is not null;

-- ---------- 2. jobs and submissions ----------
alter table public.jobs
  add column skills text[] not null default '{}' check (cardinality(skills) <= 40),
  add column openings int not null default 1 check (openings between 1 and 999);

alter table public.submissions
  add column candidate_id uuid,
  add column candidate_agreed_on date,                                 -- the candidate agreed to this job and rate
  add column eligibility_note text check (char_length(eligibility_note) <= 500),
  add column eligibility_confirmed_at timestamptz,
  add column eligibility_confirmed_by uuid references auth.users (id) on delete set null,
  add foreign key (candidate_id, workspace_id) references public.candidates (id, workspace_id);
-- In a personal workspace the job seeker is the candidate, so the old rules stay for those records.
drop index public.submissions_job_vendor_uniq;
drop index public.submissions_job_direct_uniq;
create unique index submissions_job_vendor_uniq on public.submissions (job_id, vendor_id) where vendor_id is not null and candidate_id is null;
create unique index submissions_job_direct_uniq on public.submissions (job_id) where vendor_id is null and candidate_id is null;
-- A candidate can be put forward for a job once.
create unique index submissions_job_candidate_uniq on public.submissions (job_id, candidate_id) where candidate_id is not null;
create index submissions_candidate_idx on public.submissions (candidate_id);

-- ---------- 3. interviews, offers, placements ----------
create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  submission_id uuid not null,
  starts_at timestamptz not null,
  kind text not null default 'video' check (kind in ('phone', 'video', 'onsite')),
  interviewer text check (char_length(interviewer) <= 200),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (submission_id, workspace_id) references public.submissions (id, workspace_id) on delete cascade
);
create index interviews_workspace_idx on public.interviews (workspace_id, starts_at);
create index interviews_submission_idx on public.interviews (submission_id);
create trigger interviews_updated_at before update on public.interviews for each row execute function public.set_updated_at();

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  submission_id uuid not null,
  rate numeric(10, 2) not null check (rate >= 0),
  rate_unit public.rate_unit not null default 'hourly',
  start_date date,
  respond_by date,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn')),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (submission_id, workspace_id) references public.submissions (id, workspace_id) on delete cascade
);
create unique index offers_one_live on public.offers (submission_id) where status in ('open', 'accepted');
create index offers_submission_idx on public.offers (submission_id);
create trigger offers_updated_at before update on public.offers for each row execute function public.set_updated_at();

create table public.placements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  submission_id uuid not null,
  candidate_id uuid not null,
  arrangement text not null,                                           -- as it was when the placement was made
  start_date date not null,
  end_date date,
  status text not null default 'active' check (status in ('active', 'ended', 'cancelled')),
  end_reason text check (char_length(end_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (end_date >= start_date),
  foreign key (submission_id, workspace_id) references public.submissions (id, workspace_id),
  foreign key (candidate_id, workspace_id) references public.candidates (id, workspace_id)
);
create unique index placements_one_per_submission on public.placements (submission_id) where status <> 'cancelled';
create index placements_workspace_idx on public.placements (workspace_id, status, start_date desc);
create index placements_candidate_idx on public.placements (candidate_id);
create trigger placements_updated_at before update on public.placements for each row execute function public.set_updated_at();

-- ---------- 4. who may read and write ----------
do $$ declare t text; begin
  foreach t in array array['candidates', 'candidate_checks', 'interviews', 'offers', 'placements'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants every new table to anon and authenticated, so take that away first.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "workspace: select" on public.%I for select to authenticated using (workspace_id in (select public.workspaces_with(''recruiting.read'')))', t);
  end loop;
  foreach t in array array['candidates', 'interviews', 'offers'] loop
    execute format('grant insert on public.%I to authenticated', t);
    execute format('create policy "workspace: insert" on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and workspace_id in (select public.workspaces_with(''recruiting.write'')))', t);
    execute format('create policy "workspace: update" on public.%I for update to authenticated using (workspace_id in (select public.workspaces_with(''recruiting.write'')))', t);
  end loop;
end $$;
grant update, delete on public.candidates to authenticated;
create policy "workspace: delete" on public.candidates for delete to authenticated using (workspace_id in (select public.workspaces_with('recruiting.write')));
create trigger candidates_keep_origin before update on public.candidates for each row execute function public.keep_origin();
-- What was offered never changes: decline or withdraw the offer and make a new one.
grant update (status, notes) on public.offers to authenticated;
grant update (starts_at, kind, interviewer, status, notes) on public.interviews to authenticated;

-- ---------- 5. what is still missing ----------
-- Both read as "missing_checks" from the API. A check that cannot be seen counts as missing.
create function public.missing_checks(c public.candidates) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(k.label order by k.sort), '{}') from (values
      (1, 'consent', 'Candidate consent'), (2, 'work_authorization', 'Work authorization documents'),
      (3, 'outside_work', 'Outside-work permission'), (4, 'employer_authorization', 'Written employer or vendor authorization'),
      (5, 'transfer', 'Transfer eligibility')) k(sort, kind, label)
  where not exists (
    select 1 from public.candidate_checks x where x.candidate_id = c.id and x.kind = k.kind
      and (x.expires_on is null or x.expires_on >= current_date)
      -- Someone who works through another company always needs that company's written authorization.
      and (x.status = 'verified' or not (k.kind = 'employer_authorization' and c.arrangement in ('c2c', 'subcontract'))))
$$;

create function public.missing_checks(s public.submissions) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(coalesce((
      select case when c.status = 'active' then '{}'::text[] else array['Candidate is inactive'] end
        || public.missing_checks(c) || case when c.approved_at is null then array['Approval of the candidate'] else '{}' end
      from public.candidates c where c.id = s.candidate_id), array['Candidate'])
    || array[case when s.rtr <> 'signed' then 'Signed right to represent' end,
             case when s.candidate_agreed_on is null then 'Candidate''s agreement to this job and rate' end,
             case when s.eligibility_confirmed_at is null then 'Eligibility for this job' end], null)
$$;

-- ---------- 6. rules that hold however a record is changed ----------
-- Messages raised with errcode P0001 (the default) are written for the person using the app.
-- "current_user = 'authenticated'" means a direct change, not one made by a function below.
create function public.guard_candidate() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then
    raise exception 'Candidates belong to an organization workspace.';
  end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and (new.approved_at is not null or new.approved_by is not null)
       or tg_op = 'UPDATE' and (new.approved_at, new.approved_by) is distinct from (old.approved_at, old.approved_by) then
      raise exception 'Candidates are approved with the Approve button, after every check.';
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.arrangement, new.contact_id) is distinct from (old.arrangement, old.contact_id) and new.approved_at is not null
     and current_user = 'authenticated' then
    new.approved_at := null;      -- a different arrangement needs different checks
    new.approved_by := null;
  end if;
  return new;
end $$;
create trigger candidates_guard before insert or update on public.candidates for each row execute function public.guard_candidate();

create function public.guard_submission() returns trigger language plpgsql set search_path = '' as $$
declare
  sent constant public.submission_status[] := array['submitted', 'screening', 'interviewing', 'offer', 'accepted'];
  direct constant boolean := current_user = 'authenticated';
  gaps text[];
begin
  if exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then
    if new.candidate_id is not null then raise exception 'Candidates belong to an organization workspace.'; end if;
    return new;
  end if;
  if new.candidate_id is null then raise exception 'Choose a candidate.'; end if;

  if tg_op = 'INSERT' then
    if new.status <> 'prospect' or new.rtr <> 'not_requested' or new.submitted_at is not null or new.candidate_agreed_on is not null
       or new.eligibility_note is not null or new.eligibility_confirmed_at is not null or new.eligibility_confirmed_by is not null then
      raise exception 'A new submission starts as a prospect, before any check.';
    end if;
    return new;
  end if;

  if (new.candidate_id, new.job_id) is distinct from (old.candidate_id, old.job_id) then
    raise exception 'The candidate and job of a submission cannot change. Add a new submission.';
  end if;
  if direct then
    if (new.rtr, new.candidate_agreed_on, new.eligibility_note, new.eligibility_confirmed_at)
       is distinct from (old.rtr, old.candidate_agreed_on, old.eligibility_note, old.eligibility_confirmed_at)
       or (new.eligibility_confirmed_by is distinct from old.eligibility_confirmed_by) then
      raise exception 'Record these checks under Before sending.';
    end if;
    new.submitted_at := old.submitted_at;
  end if;
  if exists (select 1 from public.placements where submission_id = new.id and status <> 'cancelled') and new.status <> 'accepted' then
    raise exception 'This submission led to a placement, so its stage cannot change.';
  end if;

  if not old.status = any (sent) and (new.rate, new.rate_unit, new.vendor_id) is distinct from (old.rate, old.rate_unit, old.vendor_id) then
    -- They agreed to the old rate and route, so ask again.
    new.candidate_agreed_on := null;
    if new.rtr = 'signed' then new.rtr := 'pending'; end if;
  end if;

  if new.status = any (sent) then
    if not old.status = any (sent) then
      perform 1 from public.candidates where id = new.candidate_id for share;   -- nobody withdraws the approval meanwhile
      gaps := public.missing_checks(new);
      if cardinality(gaps) > 0 then raise exception 'Not ready to send. Still missing: %.', array_to_string(gaps, ', '); end if;
      new.submitted_at := coalesce(new.submitted_at, now());
    elsif new.rtr <> 'signed' or new.candidate_agreed_on is null or new.eligibility_confirmed_at is null then
      raise exception 'This was already sent to the client. Withdraw it first.';
    elsif direct and (new.rate, new.rate_unit, new.vendor_id) is distinct from (old.rate, old.rate_unit, old.vendor_id) then
      raise exception 'This was already sent with these terms. Put a new rate in the offer, or withdraw the submission first.';
    end if;
    if new.status is distinct from old.status then
      if new.status = 'offer' and not exists (select 1 from public.offers where submission_id = new.id) then
        raise exception 'Add the offer first.';
      elsif new.status = 'accepted' and not exists (select 1 from public.offers where submission_id = new.id and status = 'accepted') then
        raise exception 'Mark the offer as accepted first.';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger submissions_guard before insert or update on public.submissions for each row execute function public.guard_submission();

-- What went to a client stays on record. Deleting the whole workspace still works.
create function public.keep_sent_submission() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.submitted_at is not null and exists (select 1 from public.workspaces where id = old.workspace_id and type = 'organization') then
    raise exception 'A submission that was sent cannot be deleted. Withdraw it instead.';
  end if;
  return old;
end $$;
create trigger submissions_keep_sent before delete on public.submissions for each row execute function public.keep_sent_submission();

-- Interviews and offers move the submission along.
create function public.guard_step() returns trigger language plpgsql set search_path = '' as $$
declare s public.submissions;
begin
  select * into s from public.submissions where id = new.submission_id for update;
  if s.id is null then raise exception 'This submission no longer exists.'; end if;
  if tg_op = 'INSERT' and s.status not in ('submitted', 'screening', 'interviewing', 'offer') then
    raise exception 'This submission is not with the client, so it cannot have a new interview or offer.';
  end if;
  if tg_table_name = 'offers' then
    if tg_op = 'INSERT' and new.status <> 'open' then raise exception 'A new offer starts as open.'; end if;
    if tg_op = 'UPDATE' and new.status <> old.status then
      if not (old.status = 'open' or (old.status = 'accepted' and new.status = 'withdrawn')) then
        raise exception 'This offer is already closed. Add a new one.';
      end if;
      if exists (select 1 from public.placements where submission_id = s.id and status <> 'cancelled') then
        raise exception 'This offer led to a placement, so it cannot change.';
      end if;
      if new.status = 'accepted' and s.status in ('rejected', 'withdrawn') then
        raise exception 'This submission is closed. Reopen it first.';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger interviews_guard before insert on public.interviews for each row execute function public.guard_step();
create trigger offers_guard before insert or update on public.offers for each row execute function public.guard_step();

create function public.advance_submission() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'interviews' then
    update public.submissions set status = 'interviewing' where id = new.submission_id and status in ('submitted', 'screening');
  elsif new.status = 'accepted' then
    update public.submissions set status = 'accepted' where id = new.submission_id and status <> 'accepted';
  else
    update public.submissions set status = 'offer' where id = new.submission_id
      and status in ('submitted', 'screening', 'interviewing', 'accepted');
  end if;
  return null;
end $$;
create trigger interviews_advance after insert on public.interviews for each row execute function public.advance_submission();
create trigger offers_advance after insert or update of status on public.offers for each row execute function public.advance_submission();

-- ---------- 7. decisions that are signed with a name ----------
create function public.require_candidate(p_id uuid) returns public.candidates
language plpgsql security definer set search_path = '' as $$
declare c public.candidates;
begin
  select * into c from public.candidates where id = p_id for update;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if c.id is null or c.workspace_id not in (select public.workspaces_with('recruiting.write')) then
    raise exception 'You do not have access to do this.';
  end if;
  return c;
end $$;
create function public.require_submission(p_id uuid) returns public.submissions
language plpgsql security definer set search_path = '' as $$
declare s public.submissions;
begin
  select * into s from public.submissions where id = p_id for update;
  if s.id is null or s.candidate_id is null or s.workspace_id not in (select public.workspaces_with('recruiting.write')) then
    raise exception 'You do not have access to do this.';
  end if;
  return s;
end $$;

-- p_status 'needed' removes the check. Any change withdraws the approval, so a person has to look again.
create function public.set_candidate_check(p_candidate uuid, p_kind text, p_status text, p_evidence text, p_expires date) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.candidates := public.require_candidate(p_candidate);
begin
  if p_kind is null or p_kind not in ('consent', 'work_authorization', 'outside_work', 'employer_authorization', 'transfer')
     or p_status is null or p_status not in ('needed', 'verified', 'not_required') then
    raise exception 'Choose a check and a result.';
  end if;
  if p_status = 'needed' then
    delete from public.candidate_checks where candidate_id = c.id and kind = p_kind;
  else
    if char_length(btrim(coalesce(p_evidence, ''))) not between 3 and 500 then
      raise exception '%', case when p_status = 'verified' then 'Write what you checked, such as the document and its date.' else 'Write why this is not required.' end;
    end if;
    if p_status = 'not_required' and p_kind in ('consent', 'work_authorization') then raise exception 'This check is always required.'; end if;
    if p_status = 'not_required' and p_kind = 'employer_authorization' and c.arrangement in ('c2c', 'subcontract') then
      raise exception 'Someone who works through another company always needs that company''s written authorization.';
    end if;
    if p_status = 'verified' and p_expires < current_date then raise exception 'This has already expired.'; end if;
    insert into public.candidate_checks (candidate_id, workspace_id, kind, status, evidence, expires_on, checked_by)
    values (c.id, c.workspace_id, p_kind, p_status, btrim(p_evidence), case when p_status = 'verified' then p_expires end, auth.uid())
    on conflict (candidate_id, kind) do update set status = excluded.status, evidence = excluded.evidence,
      expires_on = excluded.expires_on, checked_by = excluded.checked_by, checked_at = now();
  end if;
  update public.candidates set approved_at = null, approved_by = null where id = c.id and approved_at is not null;
  perform public.write_audit(c.workspace_id, 'candidate.checked', jsonb_build_object(
    'name', (select full_name from public.contacts where id = c.contact_id), 'check', p_kind, 'result', p_status));
end $$;

create function public.approve_candidate(p_candidate uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.candidates := public.require_candidate(p_candidate); gaps text[] := public.missing_checks(c);
begin
  if p_approve is null then raise exception 'Choose whether to approve.'; end if;
  if p_approve and cardinality(gaps) > 0 then raise exception 'Not ready to approve. Still missing: %.', array_to_string(gaps, ', '); end if;
  if p_approve = (c.approved_at is not null) then return; end if;
  update public.candidates set approved_at = case when p_approve then now() end, approved_by = case when p_approve then auth.uid() end where id = c.id;
  perform public.write_audit(c.workspace_id, case when p_approve then 'candidate.approved' else 'candidate.approval_withdrawn' end,
    jsonb_build_object('name', (select full_name from public.contacts where id = c.contact_id)));
end $$;

-- The checks for one job: signed right to represent, the candidate's agreement, and eligibility for this job.
create function public.set_submission_checks(p_submission uuid, p_rtr public.rtr_status, p_agreed_on date, p_eligible boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.submissions := public.require_submission(p_submission); n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_rtr is null or p_eligible is null then raise exception 'Fill in every check.'; end if;
  if p_agreed_on > current_date + 1 then raise exception 'The day the candidate agreed cannot be in the future.'; end if;
  if p_eligible and char_length(coalesce(n, '')) not between 3 and 500 then
    raise exception 'Write how you confirmed that the candidate may work in this job. A visa type alone is not enough.';
  end if;
  update public.submissions set rtr = p_rtr, candidate_agreed_on = p_agreed_on,
    eligibility_note = case when p_eligible then n end,
    eligibility_confirmed_at = case when not p_eligible then null when eligibility_note is not distinct from n then coalesce(eligibility_confirmed_at, now()) else now() end,
    eligibility_confirmed_by = case when not p_eligible then null when eligibility_note is not distinct from n then coalesce(eligibility_confirmed_by, auth.uid()) else auth.uid() end
  where id = s.id;
  perform public.write_audit(s.workspace_id, 'submission.checked', public.submission_label(s)
    || jsonb_build_object('rtr', p_rtr, 'agreed_on', p_agreed_on, 'eligible', p_eligible));
end $$;

create function public.submission_label(s public.submissions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', (select p.full_name from public.candidates c join public.contacts p on p.id = c.contact_id where c.id = s.candidate_id),
    'job', (select title from public.jobs where id = s.job_id))
$$;

create function public.create_placement(p_submission uuid, p_start date, p_end date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.submissions := public.require_submission(p_submission); gaps text[] := public.missing_checks(s); pid uuid;
begin
  if s.status <> 'accepted' then raise exception 'Mark the offer as accepted first.'; end if;
  if exists (select 1 from public.placements where submission_id = s.id and status <> 'cancelled') then raise exception 'This placement already exists.'; end if;
  if p_start is null then raise exception 'Enter the start date.'; end if;
  if p_end < p_start then raise exception 'The end date must be after the start date.'; end if;
  if cardinality(gaps) > 0 then raise exception 'Not ready to start. Still missing: %.', array_to_string(gaps, ', '); end if;
  insert into public.placements (workspace_id, user_id, submission_id, candidate_id, arrangement, start_date, end_date)
  select s.workspace_id, auth.uid(), s.id, c.id, c.arrangement, p_start, p_end from public.candidates c where c.id = s.candidate_id
  returning id into pid;
  perform public.write_audit(s.workspace_id, 'placement.created', public.submission_label(s) || jsonb_build_object('start', p_start));
  return pid;
end $$;

create function public.close_placement(p_placement uuid, p_status text, p_end date, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.placements; r text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into p from public.placements where id = p_placement for update;
  if p.id is null or p.workspace_id not in (select public.workspaces_with('recruiting.write')) then
    raise exception 'You do not have access to do this.';
  end if;
  if p.status <> 'active' then raise exception 'This placement is already closed.'; end if;
  if p_status is null or p_status not in ('ended', 'cancelled') then raise exception 'Choose ended or cancelled.'; end if;
  if r is null or char_length(r) > 500 then raise exception 'Enter a reason of up to 500 characters.'; end if;
  if p_status = 'ended' and (p_end is null or p_end < p.start_date) then raise exception 'Enter an end date on or after the start date.'; end if;
  update public.placements set status = p_status, end_reason = r, end_date = case when p_status = 'ended' then p_end else end_date end where id = p.id;
  perform public.write_audit(p.workspace_id, 'placement.' || p_status,
    (select public.submission_label(s) from public.submissions s where s.id = p.submission_id) || jsonb_build_object('reason', r));
end $$;

-- ---------- 8. matching ----------
-- Active candidates who share skills with a job and are not on it yet. Runs with the caller's own access.
create function public.match_candidates(p_job uuid) returns table (candidate_id uuid, full_name text, title text, shared text[], approved boolean)
language sql stable set search_path = '' as $$
  select c.id, p.full_name, p.title, x.shared, c.approved_at is not null and cardinality(public.missing_checks(c)) = 0
  from public.jobs j join public.candidates c on c.workspace_id = j.workspace_id and c.skills && j.skills
  join public.contacts p on p.id = c.contact_id
  cross join lateral (select array_agg(s order by s) as shared from unnest(c.skills) s where s = any (j.skills)) x
  where j.id = p_job and c.status = 'active' and not exists (select 1 from public.submissions s where s.job_id = j.id and s.candidate_id = c.id)
  order by cardinality(x.shared) desc, p.full_name limit 20
$$;

-- ---------- 9. history ----------
create function public.log_recruiting() returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.submissions;
begin
  if tg_table_name = 'submissions' then
    if new.candidate_id is null then return null; end if;
    if new.status is distinct from old.status then
      perform public.write_audit(new.workspace_id, 'submission.moved', public.submission_label(new) || jsonb_build_object('from', old.status, 'to', new.status));
    end if;
    if (new.rate, new.rate_unit) is distinct from (old.rate, old.rate_unit) then
      perform public.write_audit(new.workspace_id, 'submission.rate_changed', public.submission_label(new) || jsonb_build_object('from', old.rate, 'to', new.rate));
    end if;
  else
    select * into s from public.submissions where id = new.submission_id;
    if s.candidate_id is not null then
      perform public.write_audit(new.workspace_id, 'offer.' || new.status, public.submission_label(s) || jsonb_build_object('rate', new.rate, 'unit', new.rate_unit));
    end if;
  end if;
  return null;
end $$;
create trigger submissions_log after update on public.submissions for each row execute function public.log_recruiting();
create trigger offers_log after insert or update of status on public.offers for each row execute function public.log_recruiting();

create function public.log_candidate_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces where id = old.workspace_id) then
    perform public.write_audit(old.workspace_id, 'candidate.deleted', jsonb_build_object('name', (select full_name from public.contacts where id = old.contact_id)));
  end if;
  return null;
end $$;
create trigger candidates_log_delete after delete on public.candidates for each row execute function public.log_candidate_delete();

-- ---------- 10. merging contacts keeps the candidate ----------
create function public.move_candidate(p_from uuid, p_to uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.candidates where contact_id in (p_from, p_to)) > 1 then
    raise exception 'Both contacts are candidates, so they cannot be merged. Delete one of the candidates first.';
  end if;
  update public.candidates set contact_id = p_to where contact_id = p_from;
end $$;
-- As in 20261224000000_workspace_crm.sql, plus the line that calls move_candidate.
create or replace function public.merge_contacts(p_keep uuid, p_remove uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.contacts; r public.contacts; extra text; merged text;
begin
  perform 1 from public.contacts where id in (p_keep, p_remove) order by id for update;
  select * into k from public.contacts where id = p_keep;
  select * into r from public.contacts where id = p_remove;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if k.id is null or r.id is null or k.id = r.id or k.workspace_id <> r.workspace_id
     or k.workspace_id not in (select public.workspaces_with('crm.write')) then
    raise exception 'These contacts cannot be merged.';
  end if;
  select string_agg(label || ': ' || old, E'\n') into extra from (values
      ('Name', r.full_name, k.full_name), ('Title', r.title, k.title), ('Email', r.email, k.email), ('Phone', r.phone, k.phone),
      ('LinkedIn', r.linkedin_url, k.linkedin_url), ('Source', r.source, k.source), ('Type', r.contact_type, k.contact_type),
      ('Company', (select name from public.companies where id = r.company_id), (select name from public.companies where id = k.company_id)),
      ('Follow-up', r.next_follow_up::text, k.next_follow_up::text)
    ) x(label, old, kept) where old <> kept;
  merged := nullif(concat_ws(E'\n\n', k.notes, r.notes, 'Merged from ' || r.full_name || E':\n' || extra), '');
  if char_length(merged) > 5000 then raise exception 'The notes of these contacts are too long to combine. Shorten them first.'; end if;
  if (select count(distinct t) from unnest(k.tags || r.tags) t) > 20 then raise exception 'These contacts have more than 20 tags together. Remove some first.'; end if;

  update public.activities set contact_id = k.id where contact_id = r.id;
  update public.tasks set contact_id = k.id where contact_id = r.id;
  update public.submissions set recruiter_id = k.id where recruiter_id = r.id;
  perform public.move_candidate(r.id, k.id);
  delete from public.contacts where id = r.id;
  update public.contacts set
    title = coalesce(k.title, r.title), email = coalesce(k.email, r.email), phone = coalesce(k.phone, r.phone),
    linkedin_url = coalesce(k.linkedin_url, r.linkedin_url), source = coalesce(k.source, r.source),
    contact_type = coalesce(k.contact_type, r.contact_type), company_id = coalesce(k.company_id, r.company_id),
    owner_id = coalesce(k.owner_id, r.owner_id), next_follow_up = coalesce(k.next_follow_up, r.next_follow_up),
    last_contacted_at = greatest(k.last_contacted_at, r.last_contacted_at), notes = merged,
    tags = (select coalesce(array_agg(distinct t order by t), '{}') from unnest(k.tags || r.tags) t)
  where id = k.id;
  perform public.write_audit(k.workspace_id, 'contact.merged', jsonb_build_object('from', r.full_name, 'to', k.full_name));
end $$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
do $$ declare f text; begin
  foreach f in array array['missing_checks(public.candidates)', 'missing_checks(public.submissions)', 'match_candidates(uuid)',
    'set_candidate_check(uuid, text, text, text, date)', 'approve_candidate(uuid, boolean)',
    'set_submission_checks(uuid, public.rtr_status, date, boolean, text)', 'create_placement(uuid, date, date)',
    'close_placement(uuid, text, date, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['guard_candidate()', 'guard_submission()', 'keep_sent_submission()', 'guard_step()', 'advance_submission()',
    'require_candidate(uuid)', 'require_submission(uuid)', 'submission_label(public.submissions)', 'log_recruiting()',
    'log_candidate_delete()', 'move_candidate(uuid, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $$;
-- ===== 20261226000000_finance
-- Finance for organizations: rates, hours and fees, invoices, payments, commissions, expenses and revenue splits.
-- Run once, after 20261225000000_recruiting.sql. It is one transaction: if anything fails, nothing changes.
-- Adds tables and functions. No existing record is changed or deleted.
--
-- Amounts are whole cents (bigint) and percentages are hundredths of a percent (765 = 7.65%). Nothing is a float.
-- Browsers can only READ these tables, and only with the finance.read permission. Every change goes through a function
-- below. Amounts are fixed when hours are approved, so a later rate never rewrites the past. A mistake is cancelled with
-- a reason and entered again; nothing is overwritten or deleted.

-- ---------- 1. tables ----------
create table public.placement_terms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  placement_id uuid not null,
  effective_from date not null,
  bill_cents bigint not null check (bill_cents between 1 and 10000000),            -- per hour
  pay_cents bigint not null check (pay_cents between 0 and 10000000),
  ot_bill_cents bigint check (ot_bill_cents between 1 and 10000000),               -- empty: no overtime
  ot_pay_cents bigint check (ot_pay_cents between 0 and 10000000),
  vendor_cents bigint not null default 0 check (vendor_cents between 0 and 10000000),
  burden_bp int not null default 0 check (burden_bp between 0 and 10000),          -- of pay: payroll tax, insurance
  commission_bp int not null default 0 check (commission_bp between 0 and 10000),  -- of bill minus pay
  commission_to uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (placement_id, effective_from),
  check (pay_cents <= bill_cents),
  check ((ot_bill_cents is null) = (ot_pay_cents is null) and ot_pay_cents <= ot_bill_cents),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  number int not null,
  bill_to uuid not null,
  bill_to_name text not null,                                                      -- as it was on the day
  issued_on date not null,
  due_on date not null,
  total_cents bigint not null check (total_cents > 0),
  status text not null default 'open' check (status in ('open', 'void')),
  void_reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, number),
  check (due_on >= issued_on),
  foreign key (bill_to, workspace_id) references public.companies (id, workspace_id)
);

-- Hours worked in a period, or a one-time fee. The *_cents columns are filled in when it is approved.
create table public.work_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  placement_id uuid not null,
  kind text not null check (kind in ('hours', 'fee')),
  period_start date not null,
  period_end date not null,
  hours numeric(6, 2) not null default 0 check (hours >= 0),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  fee_cents bigint check (fee_cents between 1 and 100000000),
  note text check (char_length(note) <= 500),
  status text not null default 'entered' check (status in ('entered', 'approved', 'void')),
  void_reason text,
  term_id uuid references public.placement_terms (id),
  bill_cents bigint, pay_cents bigint, burden_cents bigint, vendor_cents bigint, commission_cents bigint,
  commission_to uuid references auth.users (id) on delete set null,
  commission_paid_on date,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  invoice_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (period_end >= period_start),
  check ((kind = 'fee') = (fee_cents is not null)),
  check (status <> 'approved' or num_nonnulls(bill_cents, pay_cents, burden_cents, vendor_cents, commission_cents) = 5),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id)
);
create index work_entries_workspace_idx on public.work_entries (workspace_id, status, period_end desc);
create index work_entries_placement_idx on public.work_entries (placement_id, period_start);
create index work_entries_invoice_idx on public.work_entries (invoice_id);

create table public.invoice_lines (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  entry_id uuid not null,
  description text not null,
  hours numeric(6, 2),
  rate_cents bigint,
  amount_cents bigint not null,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id),
  foreign key (entry_id, workspace_id) references public.work_entries (id, workspace_id)
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents <> 0),                          -- negative: refund or correction
  received_on date not null,
  note text check (char_length(note) <= 500),
  request_key uuid not null,                                                       -- the same request twice saves once
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, request_key),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id)
);
create index payments_invoice_idx on public.payments (invoice_id, seq);
create index payments_workspace_idx on public.payments (workspace_id, received_on);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  spent_on date not null,
  category text not null check (char_length(category) between 1 and 60),
  description text check (char_length(description) <= 300),
  amount_cents bigint not null check (amount_cents between 1 and 10000000000),
  request_key uuid not null,
  voided_at timestamptz,
  void_reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, request_key)
);
create index expenses_workspace_idx on public.expenses (workspace_id, spent_on desc);

-- Who shares what, for example 90/10. Approved agreements never change: end one and add another.
create table public.split_agreements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  placement_id uuid,                                                               -- empty: every placement
  basis text not null check (basis in ('revenue', 'margin')),
  counted_on text not null check (counted_on in ('invoiced', 'collected')),
  effective_from date not null,
  effective_to date,
  status text not null default 'draft' check (status in ('draft', 'approved', 'ended', 'discarded')),
  notes text check (char_length(notes) <= 2000),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (effective_to >= effective_from),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id)
);
create table public.split_shares (
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  share_bp int not null check (share_bp between 1 and 10000),
  primary key (agreement_id, position),
  foreign key (agreement_id, workspace_id) references public.split_agreements (id, workspace_id) on delete cascade
);
create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null,
  through date not null,
  base_cents bigint not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'void')),
  void_reason text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (agreement_id, workspace_id) references public.split_agreements (id, workspace_id)
);
create index allocations_agreement_idx on public.allocations (agreement_id);
create table public.allocation_lines (
  allocation_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null,
  name text not null,
  share_bp int not null,
  amount_cents bigint not null,
  primary key (allocation_id, position),
  foreign key (allocation_id, workspace_id) references public.allocations (id, workspace_id)
);
-- Which invoice or payment an allocation covers, so that no money is shared twice.
create table public.allocation_items (
  id bigint generated always as identity primary key,
  allocation_id uuid not null,
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  payment_id uuid,
  base_cents bigint not null,
  live boolean not null default true,
  foreign key (allocation_id, workspace_id) references public.allocations (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id),
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id)
);
create unique index allocation_items_once on public.allocation_items (agreement_id, invoice_id, payment_id) nulls not distinct where live;

do $$ declare t text; begin
  foreach t in array array['placement_terms', 'invoices', 'work_entries', 'invoice_lines', 'payments', 'expenses', 'split_agreements',
    'split_shares', 'allocations', 'allocation_lines', 'allocation_items'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants every new table to anon and authenticated, so take that away first.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "workspace: select" on public.%I for select to authenticated using (workspace_id in (select public.workspaces_with(''finance.read'')))', t);
  end loop;
end $$;

-- ---------- 2. helpers ----------
-- Messages raised with errcode P0001 (the default) are written for the person using the app.
create function public.require_finance(ws uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if ws is null or ws not in (select public.workspaces_with('finance.write'))
     or not exists (select 1 from public.workspaces where id = ws and type = 'organization') then
    raise exception 'You do not have access to do this.';
  end if;
end $$;
create function public.require_reason(p_reason text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'Enter a reason of 3 to 500 characters.'; end if;
  return btrim(p_reason);
end $$;
create function public.usd(cents bigint) returns text language sql immutable set search_path = '' as
$$ select case when cents < 0 then '-' else '' end || '$' || trim(to_char(abs(cents) / 100.0, 'FM999,999,999,990.00')) $$;

-- What finance may know about a placement: who, where, when and who is billed. No checks, notes or documents.
create function public.finance_placements(ws uuid)
returns table (id uuid, person text, job text, client text, bill_to uuid, bill_to_name text, arrangement text, start_date date, end_date date, status text)
language sql stable security definer set search_path = '' as $$
  select p.id, c.full_name, j.title, cl.name, b.id, b.name, p.arrangement, p.start_date, p.end_date, p.status
  from public.placements p
  join public.submissions s on s.id = p.submission_id
  join public.jobs j on j.id = s.job_id
  join public.candidates k on k.id = p.candidate_id
  join public.contacts c on c.id = k.contact_id
  left join public.companies cl on cl.id = j.end_client_id
  left join public.companies b on b.id = coalesce(s.vendor_id, j.end_client_id)   -- a vendor in between is the one who pays
  where p.workspace_id = ws and ws in (select public.workspaces_with('finance.read'))
  order by p.status = 'active' desc, p.start_date desc
$$;

-- ---------- 3. rates, hours and fees ----------
create function public.lock_placement(p_id uuid) returns public.placements language plpgsql security definer set search_path = '' as $$
declare p public.placements;
begin
  select * into p from public.placements where id = p_id for update;
  perform public.require_finance(p.workspace_id);
  return p;
end $$;

create function public.set_placement_terms(p_placement uuid, p_from date, p_bill bigint, p_pay bigint, p_ot_bill bigint, p_ot_pay bigint,
  p_vendor bigint, p_burden_bp int, p_commission_bp int, p_commission_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); last_day date;
begin
  if p.arrangement = 'direct_hire' then raise exception 'The client pays a direct hire. Add a one-time fee instead.'; end if;
  if p_from is null or p_bill is null or p_pay is null then raise exception 'Enter the start date, bill rate and pay rate.'; end if;
  if p_pay > p_bill then raise exception 'The pay rate is above the bill rate.'; end if;
  if (p_ot_bill is null) <> (p_ot_pay is null) then raise exception 'Enter both overtime rates, or neither.'; end if;
  if p_ot_pay > p_ot_bill then raise exception 'The overtime pay rate is above the overtime bill rate.'; end if;
  if coalesce(p_commission_bp, 0) > 0 and not exists (select 1 from public.workspace_members where workspace_id = p.workspace_id and user_id = p_commission_to) then
    raise exception 'Choose who earns the commission.';
  end if;
  select max(period_end) into last_day from public.work_entries where placement_id = p.id and status = 'approved' and kind = 'hours';
  if p_from <= last_day then
    raise exception 'Hours up to % are already approved. New rates must start after that day.', to_char(last_day, 'FMMon FMDD, YYYY');
  end if;
  insert into public.placement_terms (workspace_id, placement_id, effective_from, bill_cents, pay_cents, ot_bill_cents, ot_pay_cents, vendor_cents, burden_bp, commission_bp, commission_to, created_by)
  values (p.workspace_id, p.id, p_from, p_bill, p_pay, p_ot_bill, p_ot_pay, coalesce(p_vendor, 0), coalesce(p_burden_bp, 0), coalesce(p_commission_bp, 0),
    case when p_commission_bp > 0 then p_commission_to end, auth.uid())
  -- Same first day and nothing approved since: this corrects a typing mistake.
  on conflict (placement_id, effective_from) do update set bill_cents = excluded.bill_cents, pay_cents = excluded.pay_cents,
    ot_bill_cents = excluded.ot_bill_cents, ot_pay_cents = excluded.ot_pay_cents, vendor_cents = excluded.vendor_cents, burden_bp = excluded.burden_bp,
    commission_bp = excluded.commission_bp, commission_to = excluded.commission_to, created_by = excluded.created_by, created_at = now();
  perform public.write_audit(p.workspace_id, 'finance.rates_set', public.placement_label(p.id)
    || jsonb_build_object('from', p_from, 'bill', public.usd(p_bill), 'pay', public.usd(p_pay)));
end $$;

create function public.placement_label(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.submission_label(s) from public.placements p join public.submissions s on s.id = p.submission_id where p.id = p_id
$$;

create function public.add_hours(p_placement uuid, p_start date, p_end date, p_hours numeric, p_ot numeric, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); days int := p_end - p_start + 1; eid uuid; total numeric := coalesce(p_hours, 0) + coalesce(p_ot, 0);
begin
  if p.arrangement = 'direct_hire' then raise exception 'The client pays a direct hire. Add a one-time fee instead.'; end if;
  if p.status = 'cancelled' then raise exception 'This placement never started.'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Enter the first and last day of the period.'; end if;
  if days > 31 then raise exception 'Enter at most one month at a time.'; end if;
  if p_start < p.start_date or p_end > p.end_date then raise exception 'These days are outside the placement.'; end if;
  if coalesce(p_hours, 0) < 0 or coalesce(p_ot, 0) < 0 or total <= 0 or total > days * 24 then raise exception 'Enter hours that fit in these days.'; end if;
  if exists (select 1 from public.work_entries where placement_id = p.id and kind = 'hours' and status <> 'void' and period_start <= p_end and period_end >= p_start) then
    raise exception 'Some of these days already have hours. Cancel that entry first if it is wrong.';
  end if;
  insert into public.work_entries (workspace_id, placement_id, kind, period_start, period_end, hours, ot_hours, note, created_by)
  values (p.workspace_id, p.id, 'hours', p_start, p_end, coalesce(p_hours, 0), coalesce(p_ot, 0), nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into eid;
  return eid;
end $$;

create function public.add_fee(p_placement uuid, p_day date, p_amount bigint, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); eid uuid;
begin
  if p.arrangement <> 'direct_hire' then raise exception 'Fees are for direct hires. Enter hours for this placement.'; end if;
  if p.status = 'cancelled' then raise exception 'This placement never started.'; end if;
  if p_day is null or p_amount is null or p_amount <= 0 then raise exception 'Enter the day and the amount of the fee.'; end if;
  if exists (select 1 from public.work_entries where placement_id = p.id and kind = 'fee' and status <> 'void') then
    raise exception 'This placement already has a fee. Cancel it first if it is wrong.';
  end if;
  insert into public.work_entries (workspace_id, placement_id, kind, period_start, period_end, fee_cents, note, created_by)
  values (p.workspace_id, p.id, 'fee', p_day, p_day, p_amount, nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into eid;
  return eid;
end $$;

create function public.lock_entry(p_id uuid) returns public.work_entries language plpgsql security definer set search_path = '' as $$
declare e public.work_entries;
begin
  select * into e from public.work_entries where id = p_id;
  perform public.require_finance(e.workspace_id);
  perform 1 from public.placements where id = e.placement_id for update;   -- the same lock as new rates and new hours
  select * into e from public.work_entries where id = p_id for update;
  return e;
end $$;

-- Fixes the amounts. Every amount is rounded to the cent once, here.
create function public.approve_entry(p_entry uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); t public.placement_terms; bill bigint; pay bigint;
begin
  if e.status <> 'entered' then raise exception 'This entry is already approved or cancelled.'; end if;
  if e.period_end > current_date + 1 then raise exception 'This period has not ended yet.'; end if;
  if e.kind = 'fee' then
    update public.work_entries set status = 'approved', bill_cents = e.fee_cents, pay_cents = 0, burden_cents = 0, vendor_cents = 0, commission_cents = 0,
      approved_by = auth.uid(), approved_at = now() where id = e.id;
    bill := e.fee_cents;
  else
    select * into t from public.placement_terms where placement_id = e.placement_id and effective_from <= e.period_start order by effective_from desc limit 1;
    if t.id is null then raise exception 'Set the rates of this placement first, starting on or before the first day of these hours.'; end if;
    if exists (select 1 from public.placement_terms where placement_id = e.placement_id and effective_from > e.period_start and effective_from <= e.period_end) then
      raise exception 'The rates change during this period. Cancel it and enter the days before and after the change separately.';
    end if;
    if e.ot_hours > 0 and t.ot_bill_cents is null then raise exception 'This placement has no overtime rates.'; end if;
    bill := round(e.hours * t.bill_cents) + round(e.ot_hours * coalesce(t.ot_bill_cents, 0));
    pay := round(e.hours * t.pay_cents) + round(e.ot_hours * coalesce(t.ot_pay_cents, 0));
    update public.work_entries set status = 'approved', term_id = t.id, bill_cents = bill, pay_cents = pay,
      burden_cents = round(pay * t.burden_bp / 10000.0), vendor_cents = round((e.hours + e.ot_hours) * t.vendor_cents),
      commission_cents = round((bill - pay) * t.commission_bp / 10000.0), commission_to = t.commission_to,
      approved_by = auth.uid(), approved_at = now() where id = e.id;
  end if;
  perform public.write_audit(e.workspace_id, 'finance.entry_approved', public.placement_label(e.placement_id)
    || jsonb_build_object('until', e.period_end, 'amount', public.usd(bill)));
end $$;

create function public.void_entry(p_entry uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); r text := public.require_reason(p_reason);
begin
  if e.status = 'void' then raise exception 'This entry is already cancelled.'; end if;
  if e.invoice_id is not null then raise exception 'These hours are on an invoice. Cancel the invoice first.'; end if;
  if e.commission_paid_on is not null then raise exception 'The commission for these hours is marked as paid. Undo that first.'; end if;
  update public.work_entries set status = 'void', void_reason = r where id = e.id;
  perform public.write_audit(e.workspace_id, 'finance.entry_cancelled', public.placement_label(e.placement_id) || jsonb_build_object('until', e.period_end, 'reason', r));
end $$;

-- A placement cannot be shortened or cancelled past hours that are already entered.
create function public.keep_worked_days() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.work_entries where placement_id = new.id and status <> 'void' and (new.status = 'cancelled' or (kind = 'hours' and period_end > new.end_date))) then
    raise exception 'Finance has hours or a fee for this placement after that date.';
  end if;
  return new;
end $$;
create trigger placements_keep_worked_days before update of status, end_date on public.placements for each row execute function public.keep_worked_days();

-- ---------- 4. invoices and payments ----------
create function public.create_invoice(ws uuid, p_entries uuid[], p_issued date, p_due date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv uuid; n int; company uuid; company_name text; payers int; found_entries int; total bigint;
begin
  perform public.require_finance(ws);
  if p_issued is null or p_due is null or p_due < p_issued then raise exception 'Enter the invoice date and a due date that is not earlier.'; end if;
  perform 1 from public.workspaces where id = ws for update;   -- one invoice at a time, so numbers have no gaps or repeats
  perform 1 from public.work_entries where id = any (p_entries) and workspace_id = ws order by id for update;
  select count(*), sum(bill_cents) into found_entries, total from public.work_entries
    where id = any (p_entries) and workspace_id = ws and status = 'approved' and invoice_id is null;
  if coalesce(cardinality(p_entries), 0) = 0 or found_entries <> (select count(distinct x) from unnest(p_entries) x) then
    raise exception 'Choose approved hours or fees that are not on an invoice yet. Refresh the page if someone else just invoiced them.';
  end if;
  select count(distinct coalesce(s.vendor_id, j.end_client_id)), min(coalesce(s.vendor_id, j.end_client_id)::text)::uuid
    into payers, company
  from public.work_entries e join public.placements p on p.id = e.placement_id join public.submissions s on s.id = p.submission_id join public.jobs j on j.id = s.job_id
  where e.id = any (p_entries);
  if payers > 1 then raise exception 'One invoice can only bill one company.'; end if;
  if company is null then raise exception 'There is no company to bill. Add a client to the job first.'; end if;
  select name into company_name from public.companies where id = company;
  select coalesce(max(number), 0) + 1 into n from public.invoices where workspace_id = ws;
  insert into public.invoices (workspace_id, number, bill_to, bill_to_name, issued_on, due_on, total_cents, created_by)
  values (ws, n, company, company_name, p_issued, p_due, total, auth.uid()) returning id into inv;
  insert into public.invoice_lines (workspace_id, invoice_id, entry_id, description, hours, rate_cents, amount_cents)
  select ws, inv, e.id, l.what || ', ' || (public.placement_label(e.placement_id) ->> 'name') || ', ' || (public.placement_label(e.placement_id) ->> 'job')
      || case when e.kind = 'hours' then ', ' || to_char(e.period_start, 'FMMon FMDD') || ' to ' || to_char(e.period_end, 'FMMon FMDD, YYYY') else '' end,
    l.h, l.rate, l.amount
  from public.work_entries e left join public.placement_terms t on t.id = e.term_id
  cross join lateral (values ('Hours', e.hours, t.bill_cents, round(e.hours * t.bill_cents)::bigint, e.kind = 'hours' and e.hours > 0),
    ('Overtime', e.ot_hours, t.ot_bill_cents, round(e.ot_hours * t.ot_bill_cents)::bigint, e.ot_hours > 0),
    ('Placement fee', null, null, e.fee_cents, e.kind = 'fee')) l(what, h, rate, amount, used)
  where e.id = any (p_entries) and l.used order by e.period_start, e.id;
  if (select sum(amount_cents) from public.invoice_lines where invoice_id = inv) <> total then raise exception 'The invoice lines do not add up. Nothing was saved.'; end if;
  update public.work_entries set invoice_id = inv where id = any (p_entries);
  perform public.write_audit(ws, 'finance.invoice_created', jsonb_build_object('number', n, 'company', company_name, 'amount', public.usd(total)));
  return inv;
end $$;

create function public.lock_invoice(p_id uuid) returns public.invoices language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id for update;
  perform public.require_finance(i.workspace_id);
  return i;
end $$;
create function public.paid_cents(i public.invoices) returns bigint language sql stable set search_path = '' as
$$ select coalesce(sum(amount_cents), 0)::bigint from public.payments where invoice_id = i.id $$;

create function public.void_invoice(p_invoice uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices := public.lock_invoice(p_invoice); r text := public.require_reason(p_reason);
begin
  if i.status = 'void' then raise exception 'This invoice is already cancelled.'; end if;
  if public.paid_cents(i) <> 0 then raise exception 'This invoice has payments. Record a refund for them first.'; end if;
  if exists (select 1 from public.allocation_items where invoice_id = i.id and payment_id is null and live) then
    raise exception 'This invoice is part of a revenue split. Cancel that split first.';
  end if;
  if exists (select 1 from public.work_entries where invoice_id = i.id and commission_paid_on is not null) then
    raise exception 'A commission for this invoice is marked as paid. Undo that first.';
  end if;
  update public.invoices set status = 'void', void_reason = r where id = i.id;
  update public.work_entries set invoice_id = null where invoice_id = i.id;   -- free to go on a new invoice
  perform public.write_audit(i.workspace_id, 'finance.invoice_cancelled', jsonb_build_object('number', i.number, 'reason', r));
end $$;

create function public.record_payment(p_invoice uuid, p_amount bigint, p_received date, p_note text, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices := public.lock_invoice(p_invoice); paid bigint := public.paid_cents(i);
begin
  if p_key is null then raise exception 'Refresh the page and try again.'; end if;
  if exists (select 1 from public.payments where workspace_id = i.workspace_id and request_key = p_key) then return; end if;   -- sent twice
  if i.status = 'void' then raise exception 'This invoice is cancelled.'; end if;
  if coalesce(p_amount, 0) = 0 then raise exception 'Enter an amount.'; end if;
  if p_received is null or p_received > current_date + 1 then raise exception 'Enter the day of the payment. It cannot be in the future.'; end if;
  if paid + p_amount > i.total_cents then raise exception 'That is more than the % still open on this invoice.', public.usd(i.total_cents - paid); end if;
  if p_amount < 0 then
    if paid + p_amount < 0 then raise exception 'You can refund at most the % that was paid.', public.usd(paid); end if;
    perform public.require_reason(p_note);
    if exists (select 1 from public.work_entries where invoice_id = i.id and commission_paid_on is not null) then
      raise exception 'A commission for this invoice is marked as paid. Undo that first.';
    end if;
  end if;
  insert into public.payments (workspace_id, invoice_id, amount_cents, received_on, note, request_key, created_by)
  values (i.workspace_id, i.id, p_amount, p_received, nullif(btrim(coalesce(p_note, '')), ''), p_key, auth.uid());
  perform public.write_audit(i.workspace_id, case when p_amount > 0 then 'finance.payment' else 'finance.refund' end,
    jsonb_build_object('number', i.number, 'amount', public.usd(abs(p_amount))));
end $$;

-- A commission can be paid once the client has paid the whole invoice. The payout itself happens outside the app.
create function public.mark_commission(p_entry uuid, p_paid_on date) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); i public.invoices;
begin
  if coalesce(e.commission_cents, 0) = 0 or e.status <> 'approved' then raise exception 'There is no commission here.'; end if;
  if p_paid_on is not null then
    if e.commission_paid_on is not null then raise exception 'This commission is already marked as paid.'; end if;
    if p_paid_on > current_date + 1 then raise exception 'The day cannot be in the future.'; end if;
    select * into i from public.invoices where id = e.invoice_id for update;
    if i.id is null or public.paid_cents(i) < i.total_cents then raise exception 'The client has not paid this invoice in full yet.'; end if;
  end if;
  update public.work_entries set commission_paid_on = p_paid_on where id = e.id;
  perform public.write_audit(e.workspace_id, case when p_paid_on is null then 'finance.commission_reopened' else 'finance.commission_paid' end,
    public.placement_label(e.placement_id) || jsonb_build_object('amount', public.usd(e.commission_cents)));
end $$;

-- ---------- 5. expenses ----------
create function public.add_expense(ws uuid, p_day date, p_category text, p_description text, p_amount bigint, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_finance(ws);
  if p_key is null then raise exception 'Refresh the page and try again.'; end if;
  if p_day is null or coalesce(p_amount, 0) <= 0 or btrim(coalesce(p_category, '')) = '' then raise exception 'Enter the day, category and amount.'; end if;
  insert into public.expenses (workspace_id, spent_on, category, description, amount_cents, request_key, created_by)
  values (ws, p_day, btrim(p_category), nullif(btrim(coalesce(p_description, '')), ''), p_amount, p_key, auth.uid())
  on conflict (workspace_id, request_key) do nothing;
  if found then perform public.write_audit(ws, 'finance.expense_added', jsonb_build_object('category', btrim(p_category), 'amount', public.usd(p_amount))); end if;
end $$;
create function public.void_expense(p_expense uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare x public.expenses; r text;
begin
  select * into x from public.expenses where id = p_expense for update;
  perform public.require_finance(x.workspace_id);
  r := public.require_reason(p_reason);
  if x.voided_at is not null then raise exception 'This expense is already cancelled.'; end if;
  update public.expenses set voided_at = now(), void_reason = r where id = x.id;
  perform public.write_audit(x.workspace_id, 'finance.expense_cancelled', jsonb_build_object('category', x.category, 'amount', public.usd(x.amount_cents), 'reason', r));
end $$;

-- ---------- 6. revenue splits ----------
create function public.create_split(ws uuid, p_name text, p_placement uuid, p_basis text, p_counted_on text, p_from date, p_notes text, p_names text[], p_shares int[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  perform public.require_finance(ws);
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 160 then raise exception 'Give the agreement a name.'; end if;
  if p_from is null then raise exception 'Enter the first day of the agreement.'; end if;
  if p_basis is null or p_basis not in ('revenue', 'margin') or p_counted_on is null or p_counted_on not in ('invoiced', 'collected') then raise exception 'Choose what is shared and when.'; end if;
  if coalesce(cardinality(p_names), 0) not between 1 and 20 or cardinality(p_names) <> coalesce(cardinality(p_shares), 0)
     or exists (select 1 from unnest(p_names, p_shares) x(n, s) where btrim(coalesce(n, '')) = '' or coalesce(s, 0) <= 0) then
    raise exception 'Give every party a name and a share.';
  end if;
  if (select sum(s) from unnest(p_shares) s) <> 10000 then
    raise exception 'The shares add up to % percent. They must add up to 100.', trim(to_char((select sum(s) from unnest(p_shares) s) / 100.0, 'FM99990.00'));
  end if;
  if p_placement is not null and not exists (select 1 from public.placements where id = p_placement and workspace_id = ws) then raise exception 'Choose a placement from the list.'; end if;
  insert into public.split_agreements (workspace_id, name, placement_id, basis, counted_on, effective_from, notes, created_by)
  values (ws, btrim(p_name), p_placement, p_basis, p_counted_on, p_from, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()) returning id into a;
  insert into public.split_shares (agreement_id, workspace_id, position, name, share_bp)
  select a, ws, x.i, btrim(x.n), x.s from unnest(p_names, p_shares) with ordinality x(n, s, i);
  return a;
end $$;

create function public.lock_split(p_id uuid) returns public.split_agreements language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements;
begin
  select * into a from public.split_agreements where id = p_id;
  perform public.require_finance(a.workspace_id);
  perform 1 from public.workspaces where id = a.workspace_id for update;   -- so two agreements cannot be approved at once
  select * into a from public.split_agreements where id = p_id for update;
  return a;
end $$;

-- p_action: approve, discard (a draft) or end (p_last_day).
create function public.decide_split(p_agreement uuid, p_action text, p_last_day date) returns void language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements := public.lock_split(p_agreement); other text;
begin
  if p_action = 'approve' and a.status = 'draft' then
    -- Every agreement shares out 100%, so two for the same money would share it twice.
    select name into other from public.split_agreements o where o.workspace_id = a.workspace_id and o.id <> a.id and o.status in ('approved', 'ended')
      and (o.placement_id is null or a.placement_id is null or o.placement_id = a.placement_id) and coalesce(o.effective_to, 'infinity') >= a.effective_from limit 1;
    if other is not null then raise exception 'This would share the same money twice, because "%" covers it too. End that agreement first.', other; end if;
    update public.split_agreements set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = a.id;
  elsif p_action = 'discard' and a.status = 'draft' then
    update public.split_agreements set status = 'discarded' where id = a.id;
  elsif p_action = 'end' and a.status = 'approved' then
    if p_last_day is null or p_last_day < a.effective_from then raise exception 'Enter a last day on or after the first day.'; end if;
    if exists (select 1 from public.allocation_items x join public.invoices i on i.id = x.invoice_id left join public.payments p on p.id = x.payment_id
               where x.agreement_id = a.id and x.live and coalesce(p.received_on, i.issued_on) > p_last_day) then
      raise exception 'Money after that day was already shared under this agreement.';
    end if;
    update public.split_agreements set status = 'ended', effective_to = p_last_day where id = a.id;
  else
    raise exception 'This agreement was already decided. Refresh the page.';
  end if;
  perform public.write_audit(a.workspace_id, 'finance.split_' || p_action, jsonb_build_object('name', a.name));
end $$;

-- Collects everything the agreement covers up to a day that was not shared before, and works out each share.
create function public.create_allocation(p_agreement uuid, p_through date) returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements := public.lock_split(p_agreement); aid uuid; base bigint;
begin
  if a.status not in ('approved', 'ended') then raise exception 'Approve the agreement first.'; end if;
  if p_through is null then raise exception 'Enter the day to share up to.'; end if;
  if exists (select 1 from public.allocations where agreement_id = a.id and status = 'draft') then raise exception 'Approve or cancel the open draft first.'; end if;
  insert into public.allocations (workspace_id, agreement_id, through, base_cents, created_by) values (a.workspace_id, a.id, p_through, 0, auth.uid()) returning id into aid;

  with worth as (   -- what each invoice is worth to this agreement
    select i.id, i.total_cents, i.issued_on, i.status, sum(case when a.basis = 'revenue' then e.bill_cents
        else e.bill_cents - e.pay_cents - e.burden_cents - e.vendor_cents - e.commission_cents end) as value
    from public.invoices i
    join (select distinct invoice_id, entry_id from public.invoice_lines) l on l.invoice_id = i.id
    join public.work_entries e on e.id = l.entry_id
    where i.workspace_id = a.workspace_id and (a.placement_id is null or e.placement_id = a.placement_id)
    group by i.id),
  money as (
    select w.id as invoice_id, null::uuid as payment_id, w.issued_on as day, w.value as base from worth w where a.counted_on = 'invoiced' and w.status = 'open'
    union all
    -- A part payment counts for its part. Working from the running total makes the parts add up to the cent.
    select w.id, p.id, p.received_on, (round(w.value * p.after / w.total_cents::numeric) - round(w.value * (p.after - p.amount_cents) / w.total_cents::numeric))::bigint
    from worth w join (select *, sum(amount_cents) over (partition by invoice_id order by seq) as after from public.payments) p on p.invoice_id = w.id
    where a.counted_on = 'collected')
  insert into public.allocation_items (allocation_id, agreement_id, workspace_id, invoice_id, payment_id, base_cents)
  select aid, a.id, a.workspace_id, m.invoice_id, m.payment_id, m.base from money m
  where m.day between a.effective_from and least(p_through, coalesce(a.effective_to, p_through))
    and not exists (select 1 from public.allocation_items x where x.agreement_id = a.id and x.live and x.invoice_id = m.invoice_id and x.payment_id is not distinct from m.payment_id)
    -- An older agreement that counted the invoice itself already shared its payments, and the other way around.
    and not exists (select 1 from public.allocation_items x join public.split_agreements o on o.id = x.agreement_id
      where x.invoice_id = m.invoice_id and x.live and o.id <> a.id and (x.payment_id is null) <> (m.payment_id is null)
        and (o.placement_id is null or a.placement_id is null or o.placement_id = a.placement_id));

  select sum(base_cents) into base from public.allocation_items where allocation_id = aid;
  if base is null then raise exception 'There is nothing new to share up to that day.'; end if;
  update public.allocations set base_cents = base where id = aid;
  insert into public.allocation_lines (allocation_id, workspace_id, position, name, share_bp, amount_cents)
  select aid, a.workspace_id, position, name, share_bp, round(base * upto / 10000.0) - round(base * (upto - share_bp) / 10000.0)
  from (select *, sum(share_bp) over (order by position) as upto from public.split_shares where agreement_id = a.id) s;
  return aid;
end $$;

create function public.decide_allocation(p_allocation uuid, p_approve boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare x public.allocations; r text;
begin
  select * into x from public.allocations where id = p_allocation for update;
  perform public.require_finance(x.workspace_id);
  if p_approve then
    if x.status <> 'draft' then raise exception 'This split was already decided. Refresh the page.'; end if;
    update public.allocations set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = x.id;
  elsif x.status = 'void' or p_approve is null then
    raise exception 'This split was already decided. Refresh the page.';
  else
    r := public.require_reason(p_reason);
    update public.allocations set status = 'void', void_reason = r where id = x.id;
    update public.allocation_items set live = false where allocation_id = x.id;
  end if;
  perform public.write_audit(x.workspace_id, case when p_approve then 'finance.allocation_approved' else 'finance.allocation_cancelled' end,
    jsonb_build_object('name', (select name from public.split_agreements where id = x.agreement_id), 'amount', public.usd(x.base_cents)) || jsonb_strip_nulls(jsonb_build_object('reason', r)));
end $$;

-- ---------- 7. report ----------
-- Work counts on the last day of its period, invoices on their date, payments on the day they arrived.
create function public.finance_summary(ws uuid, p_from date, p_to date)
returns table (revenue bigint, pay bigint, burden bigint, vendor bigint, commission bigint, expenses bigint, invoiced bigint, collected bigint, outstanding bigint, overdue bigint)
language sql stable set search_path = '' as $$
  select w.revenue, w.pay, w.burden, w.vendor, w.commission,
    (select coalesce(sum(amount_cents), 0)::bigint from public.expenses where workspace_id = ws and voided_at is null and spent_on between p_from and p_to),
    (select coalesce(sum(total_cents), 0)::bigint from public.invoices where workspace_id = ws and status = 'open' and issued_on between p_from and p_to),
    (select coalesce(sum(amount_cents), 0)::bigint from public.payments where workspace_id = ws and received_on between p_from and p_to),
    o.outstanding, o.overdue
  from (select coalesce(sum(bill_cents), 0)::bigint as revenue, coalesce(sum(pay_cents), 0)::bigint as pay, coalesce(sum(burden_cents), 0)::bigint as burden,
          coalesce(sum(vendor_cents), 0)::bigint as vendor, coalesce(sum(commission_cents), 0)::bigint as commission
        from public.work_entries where workspace_id = ws and status = 'approved' and period_end between p_from and p_to) w,
    (select coalesce(sum(total_cents - public.paid_cents(i)), 0)::bigint as outstanding,
          coalesce(sum(total_cents - public.paid_cents(i)) filter (where due_on < current_date), 0)::bigint as overdue
        from public.invoices i where workspace_id = ws and status = 'open') o
$$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
do $$ declare f record; open_to_app constant text[] := array['finance_placements', 'set_placement_terms', 'add_hours', 'add_fee', 'approve_entry', 'void_entry',
  'create_invoice', 'paid_cents', 'void_invoice', 'record_payment', 'mark_commission', 'add_expense', 'void_expense', 'create_split', 'decide_split',
  'create_allocation', 'decide_allocation', 'finance_summary'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (open_to_app
    || array['require_finance', 'require_reason', 'usd', 'lock_placement', 'placement_label', 'lock_entry', 'keep_worked_days', 'lock_invoice', 'lock_split']) loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname = any (open_to_app) then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;
do $$ declare r record; begin
  select (select count(*) from auth.users) users, (select count(*) from public.profiles) profiles, (select count(*) from public.gmail_connections) gmail, (select count(*) from public.workspaces) workspaces, (select count(*) from public.workspace_members) members into r;
  raise exception 'TRIAL OK, nothing saved. users=% profiles=% gmail=% workspaces=% members=%', r.users, r.profiles, r.gmail, r.workspaces, r.members;
end $$;
commit;
