-- TRIAL RUN: applies the database changes for monitoring and Gmail, then stops on purpose so that nothing is saved.
begin;
-- ===== 20261226100000_monitoring
-- Errors the server noticed, and one yes/no question for the hourly check. Adds one table and two functions; changes nothing else.
--
-- Errors also happen before anyone is signed in, so record_error() accepts calls from everyone who has the public key. It therefore
-- stores only places and codes from fixed lists, and stops at about 200 rows an hour. An outsider can cause a false alarm and use up that
-- limit, but can read nothing here and leave no words. A number of up to ten digits fits, because the numbers of Next.js look the same.

create table public.app_errors (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  place text not null check (char_length(place) <= 130),
  code text not null check (char_length(code) <= 50),
  reference text check (char_length(reference) <= 30)
);
create index app_errors_happened_at on public.app_errors (happened_at);
comment on table public.app_errors is 'Errors of the last 30 days, without names, addresses or messages. Read it in the Supabase dashboard; the app cannot.';
-- No policies and no rights: only the functions below and the owner in the dashboard get in.
alter table public.app_errors enable row level security;

create function public.record_error(p_place text, p_code text, p_reference text default null) returns void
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
    '/app/profile-facts', '/app/resumes', '/app/resumes/[id]', '/app/resumes/file/[id]', '/app/settings', '/app/tasks', '/app/today',
    '/auth/confirm', '/auth/google/callback', '/auth/google/start', '/auth/signout', '/forgot-password', '/invite/[token]', '/login',
    '/onboarding', '/privacy', '/reset-password', '/signup', '/terms', '/w/[id]', '/w/[id]/candidates', '/w/[id]/candidates/[candidateId]',
    '/w/[id]/companies', '/w/[id]/companies/[companyId]', '/w/[id]/contacts', '/w/[id]/contacts/[contactId]',
    '/w/[id]/contacts/duplicates', '/w/[id]/contacts/import', '/w/[id]/finance', '/w/[id]/finance/commissions', '/w/[id]/finance/expenses',
    '/w/[id]/finance/hours', '/w/[id]/finance/invoices', '/w/[id]/finance/invoices/[invoiceId]',
    '/w/[id]/finance/placements/[placementId]', '/w/[id]/finance/splits', '/w/[id]/interviews', '/w/[id]/jobs', '/w/[id]/jobs/[jobId]',
    '/w/[id]/placements', '/w/[id]/settings', '/w/[id]/submissions', '/w/[id]/submissions/[submissionId]', '/w/[id]/tasks', '/w/[id]/team',
    '/workspaces', '/_not-found', '/proxy'];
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

-- Below 10 errors in the last two hours. That the question is answered at all shows that the database works.
create function public.health() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 10 from public.app_errors where happened_at > now() - interval '2 hours'
$$;

revoke all on public.app_errors from public, anon, authenticated;
revoke all on sequence public.app_errors_id_seq from public, anon, authenticated;
revoke all on function public.record_error(text, text, text), public.health() from public, anon, authenticated;
grant execute on function public.record_error(text, text, text), public.health() to anon, authenticated;
-- ===== 20261226200000_gmail_contact_reads
-- Up to when Gmail was read for each contact. Adds one column and two triggers; changes no existing record.
-- The column starts empty, so the first sync after this looks back 90 days for every contact.
-- Way back: first put the previous version of the app back, because this one reads the column. Then drop the two triggers, the two
-- functions and the column.

alter table public.contacts add column gmail_read_at timestamptz;
comment on column public.contacts.gmail_read_at is
  'Every email with this address up to this time was read from the Gmail of the person who added the contact. Empty: not read yet, look back 90 days.';

-- Another address has other emails. Capitals and spaces around it make no difference to Gmail.
create function public.forget_gmail_read() returns trigger language plpgsql set search_path = '' as $$
begin
  if lower(btrim(new.email)) is distinct from lower(btrim(old.email)) then new.gmail_read_at := null; end if;
  return new;
end $$;
create trigger contacts_forget_gmail_read before update on public.contacts
  for each row execute function public.forget_gmail_read();

-- So has another mailbox. A new connection starts from the beginning.
create function public.forget_gmail_reads() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.google_email is distinct from old.google_email then
    update public.contacts set gmail_read_at = null where user_id = new.user_id and gmail_read_at is not null;
  end if;
  return null;
end $$;
create trigger gmail_connections_forget_reads after insert or update on public.gmail_connections
  for each row execute function public.forget_gmail_reads();

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both. Triggers still run.
revoke all on function public.forget_gmail_read(), public.forget_gmail_reads() from public, anon, authenticated;
do $$ begin
  raise exception 'TRIAL OK, nothing saved. healthy=% errors=% contacts=% gmail=%', public.health(), (select count(*) from public.app_errors), (select count(*) from public.contacts), (select count(*) from public.gmail_connections);
end $$;
commit;
