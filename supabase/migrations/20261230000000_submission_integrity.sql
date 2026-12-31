-- One ACTIVE submission per job and vendor, exceptions with a reason, a full history per submission, and weighted matching of jobs.
-- Run once, after 20261229000000_resume_files.sql: it extends job_events and uses jobs.more_links. One transaction. No record changes.
-- The version of the app before this one keeps working: it still gets 23505 for a second active submission.
-- Way back: put the previous version of the app back and leave this in place. The two old indexes cannot return once a job has a
-- withdrawn and a new submission through the same vendor.
begin;

-- ---------- 1. columns ----------
alter table public.jobs add column reference_id text check (char_length(reference_id) <= 120);
alter table public.submissions
  add column duplicate_of uuid,
  add column duplicate_reason text check (char_length(btrim(duplicate_reason)) between 3 and 500),
  add constraint submissions_duplicate_needs_reason check (duplicate_of is null or duplicate_reason is not null),
  add constraint submissions_duplicate_not_itself check (duplicate_of <> id),
  add constraint submissions_duplicate_of_fkey foreign key (duplicate_of, workspace_id)
    references public.submissions (id, workspace_id) on delete set null (duplicate_of);
comment on column public.submissions.duplicate_reason is
  'Set only for an exception: why this job went through the same vendor again. Stays when the submission it refers to is deleted.';

-- ---------- 2. one active submission ----------
-- Closed ones (rejected, withdrawn) and exceptions do not count. The new indexes come first, so that no moment is without a rule.
-- workspace_id is in them only so that the id of someone else's job never gives a different answer than an id that does not exist.
create unique index submissions_active_vendor_uniq on public.submissions (job_id, vendor_id, workspace_id)
  where vendor_id is not null and candidate_id is null and duplicate_reason is null and status not in ('rejected', 'withdrawn');
create unique index submissions_active_direct_uniq on public.submissions (job_id, workspace_id)
  where vendor_id is null and candidate_id is null and duplicate_reason is null and status not in ('rejected', 'withdrawn');
-- A second click on "add anyway" is not a second exception. Also covers the foreign key.
create unique index submissions_active_exception_uniq on public.submissions (duplicate_of)
  where duplicate_of is not null and status not in ('rejected', 'withdrawn');
create index submissions_duplicate_of_idx on public.submissions (duplicate_of) where duplicate_of is not null;
drop index public.submissions_job_vendor_uniq;
drop index public.submissions_job_direct_uniq;

-- The indexes do not see an exception that is still active after the first one was closed. This does.
create function public.guard_active_submission() returns trigger language plpgsql set search_path = '' as $$
declare
  closed constant public.submission_status[] := array['rejected', 'withdrawn'];
  moved boolean := tg_op = 'INSERT';
begin
  if new.candidate_id is not null then                                  -- organizations: one per candidate, see submissions_job_candidate_uniq
    if new.duplicate_of is not null or new.duplicate_reason is not null then raise exception 'An organization has no exceptions: a candidate is put forward for a job once.'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Its history belongs to the job as well and would go with it. guard_submission() says the same for organizations.
    if new.job_id <> old.job_id then raise exception 'The job of a submission cannot change. Add a new submission to the other job.'; end if;
    -- Without its date a sent submission could be deleted, with its history. Going back to Prospect says that it was never sent.
    if old.submitted_at is not null and new.submitted_at is null and new.status <> 'prospect' then
      raise exception 'The date sent stays while the submission counts as sent. Set the status back to Prospect to remove it.';
    end if;
    moved := new.vendor_id is distinct from old.vendor_id;
    if moved then
      new.duplicate_of := null;                                         -- another vendor: no longer an exception
      new.duplicate_reason := null;
    elsif (new.duplicate_of, new.duplicate_reason) is distinct from (old.duplicate_of, old.duplicate_reason) and current_user = 'authenticated' then
      raise exception 'The reason for an exception cannot change.';
    end if;
    if new.status = any (closed) or not (moved or old.status = any (closed)) then return new; end if;
  end if;
  -- One at a time per job. Each statement after this sees what the one before saved. Locks the job itself, as far as the person may change it:
  -- someone else's job stays free, and many jobs at once do not fill the lock table of the server. Foreign keys to the job do not wait for it.
  perform 1 from public.jobs where id = new.job_id for no key update;
  if new.duplicate_reason is not null then
    if tg_op = 'INSERT' and not exists (
      select 1 from public.submissions s where s.id = new.duplicate_of and s.job_id = new.job_id
        and s.vendor_id is not distinct from new.vendor_id and s.candidate_id is null and not s.status = any (closed)) then
      raise exception 'The submission this is an exception to has changed. Check it, then save again.';
    end if;
  elsif not new.status = any (closed) and exists (
      select 1 from public.submissions s where s.job_id = new.job_id and s.vendor_id is not distinct from new.vendor_id
        and s.candidate_id is null and s.id <> new.id and not s.status = any (closed)) then
    raise exception 'duplicate key: this job already has an active submission through this vendor' using errcode = 'unique_violation', constraint = 'submissions_active_vendor_uniq';
  end if;
  return new;
end $$;
create trigger submissions_one_active before insert or update on public.submissions
  for each row execute function public.guard_active_submission();

-- ---------- 3. history ----------
alter table public.job_events add column actor_id uuid references auth.users (id) on delete set null;
create index job_events_actor_idx on public.job_events (actor_id);        -- for deleting an account
comment on column public.job_events.actor_id is 'Who did it. Empty: recorded before this column existed, or the account is gone.';
alter table public.job_events drop constraint job_events_kind_check;
-- 'contacted', 'rtr_expiry' and 'interview' are written from 20261230100000 on.
alter table public.job_events add constraint job_events_kind_check check (kind in
  ('stage', 'status', 'resume', 'rate', 'rtr', 'rtr_expiry', 'contacted', 'vendor', 'recruiter', 'follow_up', 'notes', 'override', 'deleted', 'interview'));

create function public.add_job_event(ws uuid, p_job uuid, p_submission uuid, p_kind text, p_old text, p_new text) returns void
language sql security definer set search_path = '' as $$
  insert into public.job_events (workspace_id, job_id, submission_id, kind, old_value, new_value, actor_id)
  values (ws, p_job, p_submission, p_kind, p_old, p_new, auth.uid())
$$;

-- Replaces the one of 20261227000000. Same events for stage, status and resume. Vendor and recruiter are kept by name, as they were then.
-- Deleting a company or a contact empties it in its submissions when the record, and so its name, is already gone.
create or replace function public.log_job_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  if tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      perform public.add_job_event(new.workspace_id, new.id, null, 'stage', null, new.stage);
    elsif new.stage <> old.stage then
      perform public.add_job_event(new.workspace_id, new.id, null, 'stage', old.stage, new.stage);
    end if;
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'status', null, new.status::text);
    if new.duplicate_reason is not null then
      perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'override', null, new.duplicate_reason);
    end if;
    if new.rate is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rate', null, new.rate || ' ' || new.rate_unit); end if;
    if new.rtr <> 'not_requested' then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr', null, new.rtr::text); end if;
    if new.resume_version_id is not null then
      perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'resume', null, new.resume_version_id::text);
    end if;
    return null;
  end if;
  if new.status <> old.status then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'status', old.status::text, new.status::text); end if;
  if new.rtr <> old.rtr then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr', old.rtr::text, new.rtr::text); end if;
  -- "65.00 hourly". A change of the unit alone, without a rate, is no event.
  if (old.rate || ' ' || old.rate_unit) is distinct from (new.rate || ' ' || new.rate_unit) then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rate', old.rate || ' ' || old.rate_unit, new.rate || ' ' || new.rate_unit);
  end if;
  if new.vendor_id is distinct from old.vendor_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'vendor',
      coalesce((select name from public.companies where id = old.vendor_id), case when old.vendor_id is not null then 'a deleted company' end), (select name from public.companies where id = new.vendor_id));
  end if;
  if new.recruiter_id is distinct from old.recruiter_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'recruiter',
      coalesce((select full_name from public.contacts where id = old.recruiter_id), case when old.recruiter_id is not null then 'a deleted contact' end), (select full_name from public.contacts where id = new.recruiter_id));
  end if;
  if new.follow_up_on is distinct from old.follow_up_on then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'follow_up', old.follow_up_on::text, new.follow_up_on::text);
  end if;
  if new.notes is distinct from old.notes then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'notes', null, null); end if;
  if new.resume_version_id is distinct from old.resume_version_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'resume', old.resume_version_id::text, new.resume_version_id::text);
  end if;
  return null;
end $$;

-- A removed submission takes its own history with it. One line stays in the history of the job.
create function public.log_submission_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.candidate_id is null and exists (select 1 from public.workspaces where id = old.workspace_id and type = 'personal')
     and exists (select 1 from public.jobs where id = old.job_id) then       -- not while the job itself is being deleted
    perform public.add_job_event(old.workspace_id, old.job_id, null, 'deleted',
      coalesce((select name from public.companies where id = old.vendor_id), 'Direct application'), old.status::text);
  end if;
  return null;
end $$;
create trigger submissions_log_delete after delete on public.submissions for each row execute function public.log_submission_delete();
-- Deleted jobs go where deleted contacts and companies already go.
create trigger jobs_log_delete after delete on public.jobs for each row execute function public.log_crm_delete('job.deleted', 'title');

-- ---------- 4. jobs that look alike ----------
create function public.reference_key(p text) returns text language sql immutable set search_path = '' as $$
  select case when length(k) >= 3 then k end from (select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') as k) x
$$;
-- The share of the words of four letters or more that two texts have in common, 0 to 1. Looks at the first 6,000 characters.
create function public.text_overlap(a text, b text) returns numeric language sql immutable set search_path = '' as $$
  with x as (select distinct w from regexp_split_to_table(lower(left(coalesce(a, ''), 6000)), '[^[:alnum:]]+') w where length(w) > 3),
       y as (select distinct w from regexp_split_to_table(lower(left(coalesce(b, ''), 6000)), '[^[:alnum:]]+') w where length(w) > 3)
  select case when least((select count(*) from x), (select count(*) from y)) < 20 then 0
    else (select count(*) from x join y using (w))::numeric / (select count(*) from (select w from x union select w from y) u) end
$$;
-- A warning, never a block. Runs with the caller's own access. Weights:
--   same link 100 · same reference 60 (25 if both companies are known and differ) · same company 30
--   same title 35, one title contains the other 25 · same description 35 (80% of the words), similar 20 (50%). Shown from 55 on, at most 100.
create function public.match_jobs(p_link text, p_reference text, p_title text, p_company text, p_description text, p_except uuid default null)
returns table (id uuid, title text, company text, status public.job_status, score int, reasons text[])
language sql stable set search_path = '' as $$
  with asked as materialized (
    select public.job_link_key(p_link) as link, public.reference_key(p_reference) as ref, public.title_words(p_title) as words, public.company_key(p_company) as company
  ), first_look as materialized (
    select j.id, j.title, c.name as company, j.status, j.created_at, j.description,
      coalesce(a.link = any (array(select public.job_link_key(l) from unnest(array_append(j.more_links, j.source_url)) l)), false) as same_link,
      coalesce(public.reference_key(j.reference_id) = a.ref, false) as same_ref,
      coalesce(k.company = a.company, false) as same_company,
      coalesce(k.company <> a.company, false) as other_company,
      case when cardinality(a.words) = 0 or cardinality(k.words) = 0 then 0
           when k.words <@ a.words and a.words <@ k.words then 35 when k.words <@ a.words or a.words <@ k.words then 25 else 0 end as title_points
    from public.jobs j left join public.companies c on c.id = j.end_client_id cross join asked a
    cross join lateral (select public.company_key(c.name) as company, public.title_words(j.title) as words) k
    where j.workspace_id = (select public.personal_workspace()) and j.id is distinct from p_except
  ), looked as (
    -- Descriptions are long, so only the 20 most likely jobs are read. The order follows the weights.
    select f.*, case when f.description is null or p_description is null then 0 else public.text_overlap(f.description, p_description) end as overlap
    from (select * from first_look where same_link or same_ref or same_company or title_points > 0
          order by same_link desc, same_ref desc, case when same_company then 30 else 0 end + title_points desc, created_at desc limit 20) f
  ), scored as (
    select l.*, least(100, case when same_link then 100 else 0 end + case when same_ref and other_company then 25 when same_ref then 60 else 0 end
      + case when same_company then 30 else 0 end + title_points + case when overlap >= 0.8 then 35 when overlap >= 0.5 then 20 else 0 end)::int as score
    from looked l
  )
  select s.id, s.title, s.company, s.status, s.score, array_remove(array[
      case when same_link then 'Same link' end, case when same_ref then 'Same reference ID' end, case when same_company then 'Same company' end,
      case title_points when 35 then 'Same title' when 25 then 'Similar title' end,
      case when overlap >= 0.8 then 'Same description' when overlap >= 0.5 then 'Similar description' end], null)
  from scored s where s.score >= 55 order by s.score desc, s.created_at desc limit 5
$$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
revoke all on function public.guard_active_submission(), public.add_job_event(uuid, uuid, uuid, text, text, text), public.log_submission_delete(),
  public.reference_key(text), public.text_overlap(text, text), public.match_jobs(text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.reference_key(text), public.text_overlap(text, text), public.match_jobs(text, text, text, text, text, uuid) to authenticated;
commit;
