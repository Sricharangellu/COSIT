-- One search over everything, flat lists for filters and sorting, and saved views.
-- Run once, after 20261230100000_submission_workflow.sql. One transaction. No record changes.
-- Way back: put the previous version of the app back, then drop saved_views, the four views and the functions.
begin;

-- ---------- 1. flat lists ----------
-- security_invoker: the rows a person sees are decided by the access rules of the tables below, never by the view.
create view public.submission_list with (security_invoker = true) as
  select s.id, s.workspace_id, s.job_id, s.vendor_id, s.recruiter_id, s.status, s.pipeline_stage, s.rate, s.rate_unit, s.rtr, s.rtr_expires_on,
    s.contacted_at, s.submitted_at, s.follow_up_on, s.next_step, s.notes, s.duplicate_of, s.duplicate_reason, s.created_at, s.updated_at,
    j.title as job_title, j.reference_id, j.source_url, j.location, j.work_mode, j.employment_type, j.source, j.status as job_status,
    j.end_client_id, public.site_key(j.source_url) as platform,
    e.name as company_name, v.name as vendor_name, v.relationship as vendor_relationship,
    r.full_name as recruiter_name, r.email as recruiter_email, r.phone as recruiter_phone,
    a.kinds as activity_kinds, greatest(s.updated_at, a.last_at) as last_activity_at,
    -- 1, 2, 3 among all submissions of this job on the same route, closed ones too. Empty in an organization, where each has its own candidate.
    case when s.candidate_id is null then (select count(*)::int from public.submissions n where n.job_id = s.job_id and n.vendor_id is not distinct from s.vendor_id
      and n.candidate_id is null and (n.created_at, n.id) <= (s.created_at, s.id)) end as submission_number
  from public.submissions s
  join public.jobs j on j.id = s.job_id
  left join public.companies e on e.id = j.end_client_id
  left join public.companies v on v.id = s.vendor_id
  left join public.contacts r on r.id = s.recruiter_id
  left join lateral (select array_agg(distinct x.kind::text) as kinds, max(x.occurred_at) as last_at from public.activities x where x.submission_id = s.id) a on true;

create view public.job_list with (security_invoker = true) as
  select j.id, j.workspace_id, j.title, j.reference_id, j.source_url, j.location, j.work_mode, j.employment_type, j.source, j.status, j.stage,
    j.end_client_id, j.posted_on, j.created_at, j.updated_at, public.site_key(j.source_url) as platform, e.name as company_name,
    s.total as submission_count, s.sent as sent_count, j.description
  from public.jobs j
  left join public.companies e on e.id = j.end_client_id
  left join lateral (select count(*)::int as total, count(x.submitted_at)::int as sent from public.submissions x where x.job_id = j.id) s on true;

-- Open: sent or not, and neither hired, rejected nor withdrawn. Last activity: logged on the company or on a submission through it, or a change of
-- such a submission. Empty when there was none.
create view public.company_list with (security_invoker = true) as
  select c.id, c.workspace_id, c.name, c.kind, c.website, c.email, c.phone, c.address, c.location, c.notes, c.relationship, c.archived_at, c.created_at, c.updated_at,
    coalesce(p.total, 0) as recruiter_count, coalesce(s.total, 0) as submission_count, coalesce(s.open, 0) as open_submission_count,
    greatest(a.last_at, s.last_at) as last_activity_at
  from public.companies c
  left join (select company_id, count(*)::int as total from public.contacts where archived_at is null group by company_id) p on p.company_id = c.id
  left join (select x.vendor_id, count(*)::int as total, (count(*) filter (where x.status not in ('accepted', 'rejected', 'withdrawn')))::int as open,
      greatest(max(x.updated_at), max(y.last_at)) as last_at
    from public.submissions x left join (select submission_id, max(occurred_at) as last_at from public.activities group by submission_id) y on y.submission_id = x.id
    group by x.vendor_id) s on s.vendor_id = c.id
  left join (select company_id, max(occurred_at) as last_at from public.activities group by company_id) a on a.company_id = c.id;

-- updated_at does not count as activity: each check of Gmail changes it.
create view public.contact_list with (security_invoker = true) as
  select p.id, p.workspace_id, p.company_id, p.full_name, p.title, p.email, p.phone, p.linkedin_url, p.notes, p.last_contacted_at, p.archived_at, p.created_at, p.updated_at,
    c.name as company_name, c.kind as company_kind, coalesce(s.total, 0) as submission_count, greatest(p.last_contacted_at, a.last_at, s.last_at) as last_activity_at
  from public.contacts p
  left join public.companies c on c.id = p.company_id
  left join (select x.recruiter_id, count(*)::int as total, greatest(max(x.updated_at), max(y.last_at)) as last_at
    from public.submissions x left join (select submission_id, max(occurred_at) as last_at from public.activities group by submission_id) y on y.submission_id = x.id
    group by x.recruiter_id) s on s.recruiter_id = p.id
  left join (select contact_id, max(occurred_at) as last_at from public.activities group by contact_id) a on a.contact_id = p.id;

revoke all on public.submission_list, public.job_list, public.company_list, public.contact_list from public, anon, authenticated;
grant select on public.submission_list, public.job_list, public.company_list, public.contact_list to authenticated;

-- ---------- 2. saved views ----------
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page text not null check (page in ('submissions', 'jobs', 'companies', 'contacts')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  query text not null check (char_length(query) <= 4000),               -- the part of the address after "?": filters, sorting, columns
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index saved_views_name_uniq on public.saved_views (user_id, page, lower(btrim(name)));
create unique index saved_views_one_default on public.saved_views (user_id, page) where is_default;
create trigger saved_views_updated_at before update on public.saved_views for each row execute function public.set_updated_at();
alter table public.saved_views enable row level security;
create policy "own views: select" on public.saved_views for select to authenticated using (user_id = (select auth.uid()));
create policy "own views: insert" on public.saved_views for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own views: update" on public.saved_views for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own views: delete" on public.saved_views for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.saved_views from public, anon, authenticated;
grant select, delete on public.saved_views to authenticated;
grant insert (page, name, query) on public.saved_views to authenticated;
grant update (name, query, is_default) on public.saved_views to authenticated;

-- Two steps, because an index checks row by row. Null: the page has no default any more. Returns whether the view exists.
create function public.set_default_view(p_page text, p_view uuid) returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('saved_views:' || auth.uid()::text, 0));
  update public.saved_views set is_default = false where user_id = auth.uid() and page = p_page and is_default;
  if p_view is null then return true; end if;
  update public.saved_views set is_default = true where user_id = auth.uid() and page = p_page and id = p_view;
  if not found then raise exception 'This view no longer exists.'; end if;
  return true;
end $$;

-- ---------- 3. search over everything ----------
-- Every word must appear somewhere in the record; the first six words and 100 characters count. Letters count as typed, capitals do not. `p_stages`: stages whose label fits the search,
-- worked out by the app. `total` counts the whole group; vendors (kind 'company', stage 'vendor') and other companies are two groups.
-- Runs with the caller's own access. The index on workspace_id finds the person's records; only those are read.
create function public.search_all(p_query text, p_stages text[] default '{}', p_limit int default 5)
returns table (kind text, id uuid, title text, detail text, found_in text, stage text, total int)
language sql stable set search_path = '' as $$
  with q as materialized (
    select ws, words, first, digits from (
      select (select public.personal_workspace()) as ws,
        array(select '%' || regexp_replace(w, '([\\%_])', '\\\1', 'g') || '%' from regexp_split_to_table(btrim(left(p_query, 100)), '\s+') w where w <> '' limit 6) as words,
        regexp_replace(btrim(left(p_query, 100)), '([\\%_])', '\\\1', 'g') || '%' as first,
        -- A phone number: only when nothing but a number was typed.
        case when p_query ~ '^[\s\d().+-]+$' and length(regexp_replace(p_query, '\D', '', 'g')) >= 4 then '%' || regexp_replace(p_query, '\D', '', 'g') || '%' end as digits) x
    where char_length(btrim(p_query)) >= 2 and cardinality(words) > 0
  ), hits as (
    select 'job'::text as kind, j.id, j.title, concat_ws(' · ', c.name, j.reference_id, j.location) as detail,
      case when concat_ws(E'\n', j.title, c.name) ilike all (q.words) then null when j.reference_id ilike all (q.words) then 'Reference ID'
           when j.location ilike all (q.words) then 'Location' when concat_ws(E'\n', j.source_url, array_to_string(j.more_links, E'\n')) ilike all (q.words) then 'Link'
           when j.description ilike all (q.words) then 'Description' else 'Details' end as found_in,
      null::text as stage, j.title ilike q.first as starts, j.updated_at as at
    from q join public.jobs j on j.workspace_id = q.ws left join public.companies c on c.id = j.end_client_id
    where concat_ws(E'\n', j.title, c.name, j.reference_id, j.source_url, array_to_string(j.more_links, E'\n'), j.location, j.description) ilike all (q.words)
    union all
    select 'company', c.id, c.name, concat_ws(' · ', c.location, case when c.archived_at is not null then 'Archived' end),
      case when c.name ilike all (q.words) then null when c.email ilike all (q.words) then 'Email'
           when regexp_replace(c.phone, '\D', '', 'g') like q.digits then 'Phone' else 'Details' end, c.kind::text, c.name ilike q.first, c.updated_at
    from q join public.companies c on c.workspace_id = q.ws
    where concat_ws(E'\n', c.name, c.website, c.email, c.location, c.notes) ilike all (q.words) or regexp_replace(c.phone, '\D', '', 'g') like q.digits
    union all
    select 'contact', p.id, p.full_name, concat_ws(' · ', p.title, c.name, case when p.archived_at is not null then 'Archived' end),
      case when p.full_name ilike all (q.words) then null when p.email ilike all (q.words) then 'Email'
           when regexp_replace(p.phone, '\D', '', 'g') like q.digits then 'Phone' else 'Details' end, null, p.full_name ilike q.first, p.updated_at
    from q join public.contacts p on p.workspace_id = q.ws left join public.companies c on c.id = p.company_id
    where concat_ws(E'\n', p.full_name, p.email, p.title, c.name, p.linkedin_url, p.notes) ilike all (q.words) or regexp_replace(p.phone, '\D', '', 'g') like q.digits
    union all
    select 'submission', s.id, j.title, concat_ws(' · ', coalesce('via ' || v.name, 'Direct application'), e.name, case when s.duplicate_reason is not null then 'Exception' end),
      case when concat_ws(E'\n', j.title, v.name, e.name, r.full_name) ilike all (q.words) then null when s.pipeline_stage = any (p_stages) then 'Stage'
           when s.confirmation_ref ilike all (q.words) then 'Confirmation' when concat_ws(E'\n', s.next_step, s.notes) ilike all (q.words) then 'Notes' else 'Details' end,
      s.pipeline_stage, j.title ilike q.first, s.updated_at
    from q join public.submissions s on s.workspace_id = q.ws join public.jobs j on j.id = s.job_id
      left join public.companies v on v.id = s.vendor_id left join public.companies e on e.id = j.end_client_id left join public.contacts r on r.id = s.recruiter_id
    where concat_ws(E'\n', j.title, v.name, e.name, r.full_name, s.confirmation_ref, s.next_step, s.notes) ilike all (q.words) or s.pipeline_stage = any (p_stages)
  ), ranked as (
    select h.*, count(*) over (partition by h.kind, h.vendor)::int as total,
      row_number() over (partition by h.kind, h.vendor order by h.starts desc nulls last, (h.found_in is null) desc, h.at desc, h.id) as n
    from (select x.*, x.kind = 'company' and x.stage = 'vendor' as vendor from hits x) h
  )
  select r.kind, r.id, r.title, r.detail, r.found_in, r.stage, r.total from ranked r
  where r.n <= least(greatest(p_limit, 1), 50) order by r.kind, r.vendor desc, r.n
$$;

revoke all on function public.set_default_view(text, uuid), public.search_all(text, text[], int) from public, anon, authenticated;
grant execute on function public.set_default_view(text, uuid), public.search_all(text, text[], int) to authenticated;

-- ---------- 4. errors on the new pages ----------
-- As in 20261230100000_submission_workflow.sql, with '/app/jobs/export', '/app/search', '/app/submissions' and '/app/submissions/export'.
-- src/lib/record-error.test.ts compares the list with the pages, so it fails until they are there.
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
    '/app/contacts/suggestions', '/app/export', '/app/jobs', '/app/jobs/[id]', '/app/jobs/export', '/app/jobs/import', '/app/jobs/new',
    '/app/pipeline', '/app/profile-facts', '/app/resumes', '/app/resumes/[id]', '/app/resumes/file/[id]', '/app/search', '/app/settings',
    '/app/submissions', '/app/submissions/[id]', '/app/submissions/export', '/app/tasks', '/app/today', '/auth/confirm',
    '/auth/google/callback', '/auth/google/start', '/auth/signout', '/forgot-password', '/invite/[token]', '/login', '/onboarding',
    '/privacy', '/reset-password', '/signup', '/terms', '/w/[id]', '/w/[id]/candidates', '/w/[id]/candidates/[candidateId]',
    '/w/[id]/companies', '/w/[id]/companies/[companyId]', '/w/[id]/contacts', '/w/[id]/contacts/[contactId]',
    '/w/[id]/contacts/duplicates', '/w/[id]/contacts/import', '/w/[id]/finance', '/w/[id]/finance/commissions',
    '/w/[id]/finance/expenses', '/w/[id]/finance/hours', '/w/[id]/finance/invoices', '/w/[id]/finance/invoices/[invoiceId]',
    '/w/[id]/finance/placements/[placementId]', '/w/[id]/finance/splits', '/w/[id]/interviews', '/w/[id]/jobs', '/w/[id]/jobs/[jobId]',
    '/w/[id]/placements', '/w/[id]/settings', '/w/[id]/submissions', '/w/[id]/submissions/[submissionId]', '/w/[id]/tasks',
    '/w/[id]/team', '/workspaces', '/_not-found', '/proxy'];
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
