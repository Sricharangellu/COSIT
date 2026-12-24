-- Personal job search: resume files, kept in the database so that a backup, a restore and a deleted account include them.
-- Run once, after 20261228000000_job_intake.sql. It is one transaction: if anything fails, nothing changes.
-- Replaces the file_path column of 20261227000000_job_search.sql, which nothing used.
begin;
do $$ begin
  if exists (select 1 from public.resume_versions where file_path is not null) then raise exception 'Some versions point to stored files. Move those first.'; end if;
end $$;

alter table public.resume_versions
  drop constraint resume_versions_own_folder,
  drop constraint resume_versions_whole_file,
  drop constraint resume_versions_has_content,
  drop column file_path,
  add column file_type text check (file_type in ('pdf', 'docx')),
  add column file_size int check (file_size between 1 and 1048576),
  add constraint resume_versions_whole_file check (num_nonnulls(file_name, file_sha256, file_type, file_size) in (0, 4)),
  add constraint resume_versions_has_content check (content is not null or file_sha256 is not null);

-- Apart from the version, so that a list of versions never loads the files.
create table public.resume_files (
  version_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  data bytea not null check (octet_length(data) between 1 and 1048576),
  foreign key (version_id, workspace_id) references public.resume_versions (id, workspace_id) on delete cascade
);
create index resume_files_workspace_idx on public.resume_files (workspace_id);
alter table public.resume_files alter column data set storage external;     -- PDF and Word files are compressed already

-- The number of a deleted version is never used again, so "version 3" always means the same thing.
alter table public.resumes add column last_number int not null default 0;
alter table public.resumes disable trigger user;
update public.resumes r set last_number = coalesce((select max(number) from public.resume_versions where resume_id = r.id), 0);
alter table public.resumes enable trigger user;
create or replace function public.number_resume_version() returns trigger language plpgsql set search_path = '' as $$
begin
  update public.resumes set last_number = last_number + 1 where id = new.resume_id returning last_number into new.number;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if not found then raise exception 'This resume no longer exists.'; end if;
  new.created_at := now();
  return new;
end $$;

-- The only way to add a version. The database looks at the file itself, so its type, size and fingerprint are never claims.
create function public.add_resume_version(p_resume uuid, p_change_note text, p_based_on uuid default null, p_content text default null,
  p_file_name text default null, p_file text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := public.personal_workspace();
  bytes bytea;
  kind text;
  new_id uuid;
begin
  if ws is null or not exists (select 1 from public.resumes where id = p_resume and workspace_id = ws) then raise exception 'This resume no longer exists.'; end if;
  if p_based_on is not null and not exists (select 1 from public.resume_versions where id = p_based_on and workspace_id = ws) then
    raise exception 'The version it is based on no longer exists.';
  end if;
  if p_file is not null then
    if length(p_file) > 1500000 then raise exception 'This file is larger than 1 MB.'; end if;
    begin bytes := decode(p_file, 'base64');
    exception when others then raise exception 'This file could not be read.'; end;
    if octet_length(bytes) > 1048576 then raise exception 'This file is larger than 1 MB.'; end if;
    kind := case
      when substring(bytes from 1 for 5) = '%PDF-'::bytea then 'pdf'
      when substring(bytes from 1 for 4) = '\x504b0304'::bytea and position('word/document.xml'::bytea in bytes) > 0 and position('vbaProject.bin'::bytea in bytes) = 0 then 'docx' end;
    if kind is null then raise exception 'Use a PDF or a Word file (.docx) without macros.'; end if;
    -- One upload at a time per person, so two at once cannot pass the limit together.
    perform pg_advisory_xact_lock(hashtextextended('resume_files:' || ws::text, 0));
    if octet_length(bytes) + (select coalesce(sum(file_size), 0) from public.resume_versions where workspace_id = ws) > 20971520 then
      raise exception 'Your resume files use the full 20 MB. Delete a version you did not use first.';
    end if;
  end if;
  insert into public.resume_versions (workspace_id, resume_id, number, change_note, based_on, content, file_name, file_type, file_size, file_sha256)
    values (ws, p_resume, 0, p_change_note, p_based_on, p_content, case when bytes is not null then p_file_name end, kind, octet_length(bytes), encode(sha256(bytes), 'hex'))
    returning id into new_id;
  if bytes is not null then insert into public.resume_files (version_id, workspace_id, data) values (new_id, ws, bytes); end if;
  return new_id;
end $$;

-- For a version uploaded by mistake. One that was ever used in an application stays, because it is what an employer received.
create function public.delete_resume_version(p_version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ws uuid := public.personal_workspace();
begin
  perform 1 from public.resume_versions where id = p_version and workspace_id = ws for update;
  if ws is null or not found then raise exception 'This version no longer exists.'; end if;
  if exists (select 1 from public.submissions where resume_version_id = p_version)
     or exists (select 1 from public.job_events where workspace_id = ws and kind = 'resume' and p_version::text in (old_value, new_value)) then
    raise exception 'This version was used in an application, so it stays on record.';
  end if;
  if exists (select 1 from public.resume_versions where based_on = p_version) then raise exception 'Another version is based on this one, so it stays on record.'; end if;
  delete from public.resume_versions where id = p_version;
end $$;

alter table public.resume_files enable row level security;
revoke all on public.resume_files from anon, authenticated;
grant select on public.resume_files to authenticated;
create policy "own workspace: select" on public.resume_files for select to authenticated using (workspace_id = (select public.personal_workspace()));
revoke insert on public.resume_versions from authenticated;
drop policy "own workspace: insert" on public.resume_versions;
revoke insert on public.resumes from authenticated;
grant insert (name, kind, target_role, job_id, reason) on public.resumes to authenticated;   -- not last_number
revoke all on function public.add_resume_version(uuid, text, uuid, text, text, text), public.delete_resume_version(uuid) from public, anon, authenticated;
grant execute on function public.add_resume_version(uuid, text, uuid, text, text, text), public.delete_resume_version(uuid) to authenticated;
commit;
