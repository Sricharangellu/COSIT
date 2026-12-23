-- Contacts, companies, tasks, activities, jobs and submissions now belong to a workspace, not to one person.
-- Existing records move to their owner's personal workspace. No record is deleted and no column is removed.
-- Run once, after 20261223000000_workspaces.sql. It is one transaction: if anything fails, nothing changes.
-- The app version before this one keeps working after it has run.
begin;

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
commit;
