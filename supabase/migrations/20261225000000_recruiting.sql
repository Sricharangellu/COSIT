-- Recruiting for organizations: candidates and their checks, submissions, interviews, offers and placements.
-- Run once, after 20261224000000_workspace_crm.sql. It is one transaction: if anything fails, nothing changes.
-- Adds tables, columns and rules. No record is changed or deleted. Personal job searches work as before.
begin;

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
commit;
