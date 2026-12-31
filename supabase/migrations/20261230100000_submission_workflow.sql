-- The ten stages, the expiry of a right to represent, more about vendors, a recruiter who changes company, interviews in the history,
-- and a limit for reading links. Run once, after 20261230000000_submission_integrity.sql. One transaction. No record changes.
-- Rewrites public.submissions once for the generated column: moments at today's size.
-- Way back: put the previous version of the app back. Nothing here stops it; the new columns stay unused.
begin;

-- ---------- 1. stages ----------
alter table public.submissions
  add column contacted_at timestamptz,
  add column rtr_expires_on date;
comment on column public.submissions.contacted_at is 'When the vendor was first contacted about this job.';
-- Worked out from status, rtr and contacted_at, so that the board, the list and the RTR field never differ. Nobody writes it.
alter table public.submissions add column pipeline_stage text not null generated always as (
  case status
    when 'submitted' then 'submitted' when 'screening' then 'submitted' when 'interviewing' then 'interview' when 'offer' then 'offer'
    when 'accepted' then 'hired' when 'rejected' then 'rejected' when 'withdrawn' then 'withdrawn'
    else case when rtr = 'signed' then 'rtr_signed' when rtr = 'pending' then 'rtr_pending'
              when rtr = 'declined' or contacted_at is not null then 'vendor_contacted' else 'new' end
  end) stored
  check (pipeline_stage in ('new', 'vendor_contacted', 'rtr_pending', 'rtr_signed', 'submitted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'));
create index submissions_stage_idx on public.submissions (workspace_id, pipeline_stage, updated_at desc);
create index activities_submission_idx on public.activities (submission_id) where submission_id is not null;
create index submissions_recruiter_idx on public.submissions (recruiter_id) where recruiter_id is not null;   -- also for deleting a contact

-- ---------- 2. history ----------
alter table public.job_events drop constraint job_events_kind_check;
alter table public.job_events add constraint job_events_kind_check check (kind in
  ('stage', 'status', 'resume', 'rate', 'rtr', 'rtr_expiry', 'contacted', 'sent_on', 'vendor', 'recruiter', 'follow_up', 'notes', 'override', 'deleted', 'interview'));

-- 'sent_on' holds the time as "2026-12-30T15:00:00Z", for a person who corrects the date.
create function public.log_submission_details() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  at_utc constant text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
  sent_before text;
  sent_now constant text := to_char(new.submitted_at at time zone 'UTC', at_utc);
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  if tg_op = 'UPDATE' then sent_before := to_char(old.submitted_at at time zone 'UTC', at_utc); end if;
  if sent_now is distinct from sent_before then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'sent_on', sent_before, sent_now);
  end if;
  if tg_op = 'INSERT' then
    if new.contacted_at is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'contacted', null, 'yes'); end if;
    if new.rtr_expires_on is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr_expiry', null, new.rtr_expires_on::text); end if;
    return null;
  end if;
  if (new.contacted_at is null) <> (old.contacted_at is null) then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'contacted', case when old.contacted_at is not null then 'yes' end, case when new.contacted_at is not null then 'yes' end);
  end if;
  if new.rtr_expires_on is distinct from old.rtr_expires_on then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr_expiry', old.rtr_expires_on::text, new.rtr_expires_on::text);
  end if;
  return null;
end $$;
create trigger submissions_history_details after insert or update of contacted_at, rtr_expires_on, submitted_at on public.submissions
  for each row execute function public.log_submission_details();

-- As in the other personal tables. Organizations name their workspace themselves.
alter table public.interviews alter column workspace_id set default public.personal_workspace();

-- "scheduled 2026-12-30T15:00:00Z": the state and the time of the interview.
create function public.log_interview() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
  at_utc constant text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  if tg_op = 'UPDATE' and (new.status, new.starts_at) is not distinct from (old.status, old.starts_at) then return null; end if;
  select s.job_id into job from public.submissions s join public.workspaces w on w.id = s.workspace_id and w.type = 'personal' where s.id = new.submission_id;
  if job is null then return null; end if;
  perform public.add_job_event(new.workspace_id, job, new.submission_id, 'interview',
    case when tg_op = 'UPDATE' then old.status || ' ' || to_char(old.starts_at at time zone 'UTC', at_utc) end,
    new.status || ' ' || to_char(new.starts_at at time zone 'UTC', at_utc));
  return null;
end $$;
create trigger interviews_history after insert or update on public.interviews for each row execute function public.log_interview();

-- ---------- 3. vendors and recruiters ----------
alter table public.companies
  add column relationship text check (relationship in ('active', 'preferred', 'paused', 'avoid')),   -- empty: not set
  add column address text check (char_length(address) <= 300),
  add column email text check (char_length(email) <= 254),
  add column phone text check (char_length(phone) <= 40),
  add column archived_at timestamptz;
alter table public.contacts add column archived_at timestamptz;
comment on column public.companies.archived_at is 'Hidden from lists and choices. Its submissions and history stay.';
comment on column public.contacts.archived_at is 'Hidden from lists and choices. Submissions and history stay.';

-- The recruiter of a submission that was sent stays on record, like the submission itself (keep_sent_submission). Personal workspaces only.
-- merge_contacts() moves the submissions first, so it still works, and so does deleting the whole workspace or account.
create function public.keep_sent_recruiter() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces where id = old.workspace_id and type = 'personal') then return old; end if;
  -- Waits for a save at the same moment that sends one of them. The question after it sees the result.
  perform 1 from public.submissions where recruiter_id = old.id order by id for no key update;
  if exists (select 1 from public.submissions where recruiter_id = old.id and submitted_at is not null) then
    raise exception 'This contact is the recruiter of a submission that was sent, so the record stays. Archive this contact instead.';
  end if;
  return old;
end $$;
create trigger contacts_keep_sent before delete on public.contacts for each row execute function public.keep_sent_recruiter();

-- Submissions keep their own vendor. This keeps the other half: where a recruiter worked before. Personal workspaces only.
create function public.note_company_change() returns trigger language plpgsql set search_path = '' as $$
declare before_name text; after_name text;
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  select name into before_name from public.companies where id = old.company_id;
  if before_name is null then return null; end if;                       -- the company itself was deleted
  select name into after_name from public.companies where id = new.company_id;
  insert into public.activities (workspace_id, user_id, kind, summary, contact_id, company_id)
    values (new.workspace_id, auth.uid(), 'note',
      new.full_name || case when after_name is null then ' no longer works at ' || before_name else ' moved from ' || before_name || ' to ' || after_name end || '.',
      new.id, old.company_id);
  return null;
end $$;
create trigger contacts_company_change after update of company_id on public.contacts for each row
  when (old.company_id is not null and new.company_id is distinct from old.company_id) execute function public.note_company_change();

create function public.site_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(lower(btrim(coalesce(p, ''))), '^(https?://)?(www\.)?([^/?#:]*).*$', '\3'), '')
$$;
-- Companies that look like the one described. A warning, never a block. Runs with the caller's own access. A page on a site that many companies
-- share says nothing about being the same company.
create function public.similar_companies(p_name text, p_website text, p_except uuid default null)
returns table (id uuid, name text, kind public.company_kind, archived boolean, reason text)
language sql stable set search_path = '' as $$
  select x.id, x.name, x.kind, x.archived, x.reason from (
    select c.id, c.name, c.kind, c.archived_at is not null as archived, case
        when public.company_key(c.name) = public.company_key(p_name) then 'Same name'
        when public.site_key(c.website) = public.site_key(p_website)
             and public.site_key(p_website) <> all (array['linkedin.com', 'facebook.com', 'instagram.com', 'sites.google.com']) then 'Same website'
        when cardinality(w.a) > 0 and cardinality(w.b) > 0 and (w.a <@ w.b or w.b <@ w.a) then 'Similar name' end as reason
    from public.companies c
    cross join lateral (select array(select unnest(public.title_words(c.name)) except select unnest(array['inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'the', 'group'])) as a,
                               array(select unnest(public.title_words(p_name)) except select unnest(array['inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'the', 'group'])) as b) w
    where c.workspace_id = (select public.personal_workspace()) and c.id is distinct from p_except
  ) x where x.reason is not null order by case x.reason when 'Same name' then 1 when 'Same website' then 2 else 3 end, x.name limit 5
$$;

-- ---------- 4. reading links: a limit per person ----------
-- Only times, never the address of a page. No rights on the table: the function is the only way in.
create table public.link_reads (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index link_reads_user_idx on public.link_reads (user_id, at);
create index link_reads_at_idx on public.link_reads (at);
alter table public.link_reads enable row level security;
revoke all on public.link_reads from public, anon, authenticated;
revoke all on sequence public.link_reads_id_seq from public, anon, authenticated;
create function public.take_link_read() returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('link_reads:' || me::text, 0));
  -- Everyone's, so that no time is kept much longer than a day. Skips what another call is deleting right now.
  delete from public.link_reads where id in (select id from public.link_reads where at < now() - interval '1 day' for update skip locked);
  if (select count(*) from public.link_reads where user_id = me) >= 100
     or (select count(*) from public.link_reads where user_id = me and at > now() - interval '1 hour') >= 20 then return false; end if;
  insert into public.link_reads (user_id) values (me);
  return true;
end $$;

revoke all on function public.log_submission_details(), public.log_interview(), public.note_company_change(), public.keep_sent_recruiter(), public.site_key(text),
  public.similar_companies(text, text, uuid), public.take_link_read() from public, anon, authenticated;
grant execute on function public.site_key(text), public.similar_companies(text, text, uuid), public.take_link_read() to authenticated;

-- ---------- 5. errors on the new page ----------
-- As in 20261226100000_monitoring.sql, with '/app/submissions/[id]'. src/lib/record-error.test.ts compares the list with the pages, so it fails
-- until that page is there.
create or replace function public.record_error(p_place text, p_code text, p_reference text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- src/lib/record-error.test.ts compares the first two lists with the code. Anything else is stored as "other" or "unknown", and is
  -- still in the server's log with its name.
  places constant text[] := array['contact export', 'export', 'gmail', 'gmail connect', 'gmail connection save', 'gmail disconnect', 'gmail new contact',
    'gmail scan time', 'gmail sync result', 'gmail sync time', 'half-saved candidate', 'job search', 'password reset request', 'password update',
    'personal records', 'resumes', 'sign in', 'sign out other sessions', 'sign up', 'workspace', 'workspace records'];
  routes constant text[] := array[
    '/', '/api/health', '/app', '/app/companies', '/app/companies/[id]', '/app/contacts', '/app/contacts/[id]', '/app/contacts/export',
    '/app/contacts/suggestions', '/app/export', '/app/jobs', '/app/jobs/[id]', '/app/jobs/import', '/app/jobs/new', '/app/pipeline',
    '/app/profile-facts', '/app/resumes', '/app/resumes/[id]', '/app/resumes/file/[id]', '/app/settings', '/app/submissions/[id]',
    '/app/tasks', '/app/today', '/auth/confirm', '/auth/google/callback', '/auth/google/start', '/auth/signout', '/forgot-password',
    '/invite/[token]', '/login', '/onboarding', '/privacy', '/reset-password', '/signup', '/terms', '/w/[id]', '/w/[id]/candidates',
    '/w/[id]/candidates/[candidateId]', '/w/[id]/companies', '/w/[id]/companies/[companyId]', '/w/[id]/contacts',
    '/w/[id]/contacts/[contactId]', '/w/[id]/contacts/duplicates', '/w/[id]/contacts/import', '/w/[id]/finance',
    '/w/[id]/finance/commissions', '/w/[id]/finance/expenses', '/w/[id]/finance/hours', '/w/[id]/finance/invoices',
    '/w/[id]/finance/invoices/[invoiceId]', '/w/[id]/finance/placements/[placementId]', '/w/[id]/finance/splits', '/w/[id]/interviews',
    '/w/[id]/jobs', '/w/[id]/jobs/[jobId]', '/w/[id]/placements', '/w/[id]/settings', '/w/[id]/submissions',
    '/w/[id]/submissions/[submissionId]', '/w/[id]/tasks', '/w/[id]/team', '/workspaces', '/_not-found', '/proxy'];
  codes constant text[] := array[
    'AbortError', 'AuthApiError', 'AuthRetryableFetchError', 'AuthSessionMissingError', 'AuthUnknownError', 'Error', 'GmailAuthError',
    'RangeError', 'ReadError', 'ReferenceError', 'SyntaxError', 'TimeoutError', 'TypeError', 'URIError', 'ZodError',
    'email_address_invalid', 'email_address_not_authorized', 'over_email_send_rate_limit', 'over_request_rate_limit', 'request_timeout',
    'same_password', 'session_expired', 'session_not_found', 'signup_disabled', 'unexpected_failure', 'user_already_exists',
    'validation_failed'];
begin
  -- Above the limit a call only reads, so that a flood stays cheap. Calls at the same moment can pass it by a few rows.
  if (select count(*) from public.app_errors where happened_at > now() - interval '1 hour') >= 200 then return; end if;
  -- A page is stored by its pattern, such as "render /app/jobs/[id]".
  if p_place is null or not (p_place = any (places)
    or (split_part(p_place, ' ', 1) = any (array['render', 'route', 'action', 'proxy']) and substr(p_place, strpos(p_place, ' ') + 1) = any (routes)))
  then p_place := 'other'; end if;
  -- Codes of Postgres and of Supabase's data API, or a known name.
  if p_code is null or length(p_code) > 50 or not (p_code ~ '^((?=.*[0-9])[0-9A-Z]{5}|PGRST[0-9]{3})$' or p_code = any (codes)) then p_code := 'unknown'; end if;
  if length(p_reference) > 30 or p_reference !~ '^([0-9a-f]{8}|[0-9]{1,10}(@E[0-9]{1,5})?)$' then p_reference := null; end if;
  delete from public.app_errors where happened_at < now() - interval '30 days';
  insert into public.app_errors (place, code, reference) values (p_place, p_code, p_reference);
end $$;
commit;
