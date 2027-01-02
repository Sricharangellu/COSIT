-- Counts tries to sign in, sign up, reset and change a password, so that COSIT can refuse too many of them. src/lib/auth-limit.ts asks before
-- each try. Nothing is counted until the owner stores the digest of AUTH_LIMIT_KEY (docs/engineering/RUNBOOK.md).
-- Run once, after 20270102000000_keep_sent_companies.sql. One transaction. No record changes. The app works with and without it.
-- Switch off in an emergency: delete from public.auth_limit_key;
-- Way back: drop function public.take_auth_try(text, text, text, text), public.auth_limits(text, text, text); drop table public.auth_tries, public.auth_limit_key;
begin;

-- One row: the SHA-256 digest of the proof that COSIT's server sends. The key itself is never in the database.
create table public.auth_limit_key (
  only_one boolean primary key default true check (only_one),
  digest text not null check (digest ~ '^[0-9a-f]{64}$')
);
-- Keyed codes only: no address, no email. Rows older than a day are deleted by later tries.
create table public.auth_tries (
  bucket text primary key,
  started_at timestamptz not null,
  tries integer not null
);
create index auth_tries_started_idx on public.auth_tries (started_at);
-- No policies and no rights: the function is the only way in.
alter table public.auth_limit_key enable row level security;
alter table public.auth_tries enable row level security;
revoke all on public.auth_limit_key, public.auth_tries from public, anon, authenticated;

-- The numbers. `both`: one account from one place.
create function public.auth_limits(p_kind text, p_visitor text, p_account text)
returns table (turn integer, most integer, per interval, refuse boolean, bucket text) language sql immutable set search_path = '' as $$
  select r.turn, r.most, r.per, r.refuse, p_kind || ' ' || r.part || ' ' || r.who
    from (values
      ('sign_in',    1, 'visitor', p_visitor,                     30, interval '15 minutes', true),
      ('sign_in',    2, 'both',    p_visitor || ' ' || p_account, 10, interval '15 minutes', true),
      ('sign_in',    3, 'account', p_account,                    100, interval '1 hour',     false),
      ('sign_up',    1, 'visitor', p_visitor,                     30, interval '1 hour',     true),
      ('sign_up',    2, 'both',    p_visitor || ' ' || p_account,  5, interval '1 hour',     true),
      ('reset',      1, 'visitor', p_visitor,                     10, interval '1 hour',     true),
      ('reset',      2, 'both',    p_visitor || ' ' || p_account,  5, interval '1 hour',     true),
      ('reset_link', 1, 'visitor', p_visitor,                     20, interval '1 hour',     true),
      ('password',   1, 'account', p_account,                     10, interval '15 minutes', true)
    ) r (kind, turn, part, who, most, per, refuse)
    where r.kind = p_kind and r.who is not null
$$;
revoke all on function public.auth_limits(text, text, text) from public, anon, authenticated;

/* Counts one try and says whether it may go on.
   null: not switched on. 0: go on. Above 0: wait so many seconds. -1: go on, and this account has just passed 100 tries in an hour. That is
   only reported, never refused, or anyone could lock a person out by guessing at their account.
   p_visitor can be null, when the server does not know where the try came from. Then only the limits without it count. */
create function public.take_auth_try(p_proof text, p_kind text, p_visitor text, p_account text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  code constant text := '^[0-9a-f]{64}$';
  moment constant timestamptz := clock_timestamp();
  stored text;
  rule record;
  used integer;
  since timestamptz;
  answer integer := 0;
begin
  select digest into stored from public.auth_limit_key;
  if not found then return null; end if;
  -- Otherwise anyone could fill the counters of someone else.
  if stored is distinct from encode(sha256(convert_to(coalesce(p_proof, ''), 'UTF8')), 'hex') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('sign_in', 'sign_up', 'reset', 'reset_link', 'password')
     or (p_account is null and p_kind <> 'reset_link') or p_account !~ code or p_visitor !~ code then
    raise exception 'This try is not described as expected.' using errcode = '22023';
  end if;

  -- First only look, so that a flood stays cheap, and someone who is refused uses up nothing that others behind the same address share.
  select ceil(extract(epoch from t.started_at + r.per - moment))::integer into answer
    from public.auth_limits(p_kind, p_visitor, p_account) r join public.auth_tries t on t.bucket = r.bucket
    where r.refuse and t.tries >= r.most and t.started_at > moment - r.per order by r.turn limit 1;
  if found then return greatest(1, answer); end if;
  answer := 0;

  -- Then count, always in this order, so that two tries do not wait for each other. Tries at the same moment are refused here.
  for rule in select * from public.auth_limits(p_kind, p_visitor, p_account) order by turn loop
    insert into public.auth_tries as t (bucket, started_at, tries) values (rule.bucket, moment, 1)
      on conflict (bucket) do update set
        tries = case when t.started_at > moment - rule.per then least(t.tries, 1000000) + 1 else 1 end,
        started_at = case when t.started_at > moment - rule.per then t.started_at else moment end
      returning t.tries, t.started_at into used, since;
    if used > rule.most and rule.refuse then return greatest(1, ceil(extract(epoch from since + rule.per - moment)))::integer; end if;
    if used = rule.most + 1 then answer := -1; end if;
  end loop;

  -- Last, and never waiting for a row that another try is using.
  with old as materialized (select bucket from public.auth_tries where started_at < moment - interval '1 day' order by started_at limit 100 for update skip locked)
    delete from public.auth_tries t using old where t.bucket = old.bucket;
  return answer;
end $$;
revoke all on function public.take_auth_try(text, text, text, text) from public, anon, authenticated;
-- As a visitor, because nobody is signed in yet. The proof is what protects it.
grant execute on function public.take_auth_try(text, text, text, text) to anon;

-- As in 20261230200000_search_and_views.sql, with the three codes that src/lib/auth-limit.ts logs.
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
    'AbortError', 'auth_limit_not_set_up', 'AuthApiError', 'AuthRetryableFetchError', 'AuthSessionMissingError', 'AuthUnknownError', 'Error', 'GmailAuthError',
    'RangeError', 'ReadError', 'ReferenceError', 'SyntaxError', 'TimeoutError', 'TypeError', 'URIError', 'ZodError',
    'email_address_invalid', 'email_address_not_authorized', 'many_tries_for_one_account', 'no_visitor_address', 'over_email_send_rate_limit', 'over_request_rate_limit', 'request_timeout',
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
