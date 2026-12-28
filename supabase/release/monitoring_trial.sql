-- TRIAL RUN: applies the database change for monitoring, then stops on purpose so that nothing is saved.
begin;
-- Errors the server noticed, and one yes/no question for the hourly check. Adds one table and two functions; changes nothing else.
--
-- Errors also happen before anyone is signed in, so record_error() accepts calls from everyone who has the public key. It
-- therefore stores only known places and strict formats, and at most 200 rows an hour. An outsider can cause a false alarm,
-- but can read nothing here and leave no text.

create table public.app_errors (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  place text not null check (char_length(place) <= 130),
  code text not null check (char_length(code) <= 50),
  reference text check (char_length(reference) <= 30),
  count int not null default 1
);
create index app_errors_happened_at on public.app_errors (happened_at);
comment on table public.app_errors is 'Errors of the last 30 days, without names, addresses or messages. Read it in the Supabase dashboard; the app cannot.';
-- No policies and no rights: only the functions below and the owner in the dashboard get in.
alter table public.app_errors enable row level security;

create function public.record_error(p_place text, p_code text, p_reference text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- The same list as PLACES in src/lib/record-error.ts. src/lib/record-error.test.ts compares them.
  places constant text[] := array['contact export', 'export', 'gmail', 'gmail connect', 'gmail connection save', 'gmail disconnect', 'gmail new contact',
    'gmail scan time', 'gmail sync result', 'gmail sync time', 'half-saved candidate', 'job search', 'password reset request', 'password update',
    'personal records', 'resumes', 'sign out other sessions', 'sign up', 'workspace', 'workspace records'];
  -- A page by its pattern, such as "render /app/jobs/[id]". Real addresses contain digits, which this refuses.
  route constant text := '^(render|route|action|proxy) (/|(/[a-z_()\[\]-]{1,30}){1,8})$';
begin
  if p_place is null or not (p_place = any (places) or p_place ~ route) then p_place := 'other'; end if;
  if p_code is null or p_code !~ '^([A-Za-z][A-Za-z0-9_]{1,49}|[0-9A-Z]{5})$' then p_code := 'unknown'; end if;
  if p_reference !~ '^([0-9a-f]{8}|[0-9]{1,12}(@E[0-9]{1,5})?)$' then p_reference := null; end if;

  -- One at a time, so that many calls at once cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtext('public.app_errors'));
  delete from public.app_errors where happened_at < now() - interval '30 days';
  if (select count(*) from public.app_errors where happened_at > now() - interval '1 hour') < 200 then
    insert into public.app_errors (place, code, reference) values (p_place, p_code, p_reference);
  else
    update public.app_errors set count = count + 1
      where id = (select max(id) from public.app_errors where happened_at > now() - interval '1 hour') and count < 1000000;
  end if;
end $$;

-- Below 10 errors in the last two hours. That the question is answered at all shows that the database works.
create function public.health() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(count), 0) < 10 from public.app_errors where happened_at > now() - interval '2 hours'
$$;

revoke all on public.app_errors from public, anon, authenticated;
revoke all on function public.record_error(text, text, text), public.health() from public, anon, authenticated;
grant execute on function public.record_error(text, text, text), public.health() to anon, authenticated;
do $$ begin
  raise exception 'TRIAL OK, nothing saved. healthy=% errors=% profiles=%', public.health(), (select count(*) from public.app_errors), (select count(*) from public.profiles);
end $$;
commit;
