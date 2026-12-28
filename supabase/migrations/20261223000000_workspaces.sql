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
