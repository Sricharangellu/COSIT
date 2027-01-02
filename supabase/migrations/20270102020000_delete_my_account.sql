-- A person deletes their own account, with everything in their personal workspace, at once and for good. Settings calls this function.
-- Why it works like this: docs/engineering/decisions/2027-01-02-delete-my-account.md.
-- Run once, after 20270102010000_auth_limits.sql. One transaction. No record changes. The app works with and without it: without it, the
-- button says that nothing was deleted.
-- Way back: drop function public.delete_my_account(); an account that was deleted returns only from a backup.
begin;

/* Deletes the caller's account, never another one, and returns the sealed Gmail token, so that the app can end the access at Google.
   Everything or nothing: each refusal raises an error, which also undoes what was deleted before it.
     28000  the password was not typed in the last two minutes, or the session has ended
     CD001  the person belongs, or once belonged, to a company, or is named in a commission. Company records keep who did what
     CD002  a second sign-in step is on and was not passed
     CD003  the account is gone already
   It may run for 20 seconds. The data API applies that limit; a call in plain SQL ignores it. */
create function public.delete_my_account() returns text
language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' set statement_timeout = '20s' as $$
declare
  me constant uuid := auth.uid();
  token constant jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  moment constant numeric := extract(epoch from clock_timestamp());
  mail text;
  gmail text;
begin
  -- Renewing a session keeps the time of the password, so an open browser alone is not enough. A link from an email is not a password.
  if me is null
    or not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(token -> 'amr') = 'array' then token -> 'amr' else '[]' end) way
        where way ->> 'method' = 'password'
          and case when jsonb_typeof(way -> 'timestamp') = 'number' then (way ->> 'timestamp')::numeric end between moment - 120 and moment + 30)
    or not exists (select 1 from auth.sessions s where s.user_id = me and s.id::text = token ->> 'session_id')
  then raise exception 'Type your password again.' using errcode = '28000'; end if;
  if token ->> 'aal' is distinct from 'aal2' and exists (select 1 from auth.mfa_factors f where f.user_id = me and f.status = 'verified') then
    raise exception 'A second sign-in step is on.' using errcode = 'CD002';
  end if;

  -- Invitations to this address that nobody accepted, also old ones. First, as accept_invitation() locks them first. This order is only safe
  -- because people with a company are refused below: other functions lock a company before its invitations.
  select lower(email) into mail from auth.users where id = me and email_confirmed_at is not null;
  perform 1 from public.invitations where email = mail and accepted_at is null order by id for update;
  delete from public.invitations where email = mail and accepted_at is null;

  -- The workspace before the person, as a new record locks them. A change of a record that logs its history can still meet this the other way
  -- round. Postgres then stops one of the two as a whole (40P01).
  perform 1 from public.workspaces where type = 'personal' and created_by = me for update;
  perform 1 from auth.users where id = me for update;
  if not found then raise exception 'This account is already deleted.' using errcode = 'CD003'; end if;

  -- Only now, in a new statement: nobody can add this person to a company or a commission any more, and what was added before is visible.
  if exists (select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id where m.user_id = me and w.type <> 'personal')
    or exists (select 1 from public.audit_logs a join public.workspaces w on w.id = a.workspace_id where a.actor_id = me and w.type <> 'personal')
    or exists (select 1 from public.placement_terms where commission_to = me)
    or exists (select 1 from public.work_entries where commission_to = me)
  then raise exception 'This account is part of a company.' using errcode = 'CD001'; end if;

  delete from public.gmail_connections where user_id = me returning refresh_token_enc into gmail;
  delete from public.workspaces where type = 'personal' and created_by = me;
  delete from auth.users where id = me;
  if not found then raise exception 'The account could not be deleted.' using errcode = 'P0001'; end if;
  return gmail;
end $$;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- As in 20270102010000_auth_limits.sql, with the place "account deletion".
create or replace function public.record_error(p_place text, p_code text, p_reference text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- src/lib/record-error.test.ts compares the first two lists with the code. Anything else is stored as "other" or "unknown", and is
  -- still in the server's log with its name.
  places constant text[] := array['account deletion', 'contact export', 'export', 'gmail', 'gmail connect', 'gmail connection save', 'gmail disconnect', 'gmail new contact',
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
