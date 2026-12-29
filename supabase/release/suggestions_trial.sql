-- TRIAL RUN: adds the table for contacts suggested from Gmail, then stops on purpose so that nothing is saved.
begin;
-- ===== 20261226300000_gmail_suggestions
-- What the checks of a mailbox found: who wrote, whether a person or a program, and where each detail comes from. Never the text or
-- the subject of an email. Adds one table and one trigger; changes no existing record.
-- One row per person. A row that no check updated for 90 days is deleted. Disconnecting Gmail or connecting another mailbox deletes them.
-- Way back: put the previous version of the app back, then drop the trigger, its function and the table.

create table public.gmail_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.gmail_connections (user_id) on delete cascade,
  -- As it came.
  email text not null check (char_length(email) between 3 and 254),
  sender_name text check (char_length(sender_name) <= 200),
  -- As understood.
  kind text not null check (kind in ('recruiter', 'potential', 'unknown', 'automated', 'transactional', 'google_voice')),
  exclusion_reason text check (exclusion_reason in ('known_sender', 'address', 'auto_submitted', 'bulk', 'transactional', 'content', 'google_voice', 'duplicate', 'contact')),
  confidence smallint not null check (confidence between 0 and 100),
  full_name text check (char_length(full_name) between 1 and 120),
  title text check (char_length(title) between 1 and 120),
  title_source text check (title_source in ('signature', 'text', 'sender_name')),
  company text check (char_length(company) between 1 and 160),
  company_source text check (company_source in ('signature', 'text', 'known_domain', 'saved_company')),
  phone text check (char_length(phone) between 1 and 40),
  processed_at timestamptz not null default now(),
  unique (user_id, email),
  constraint gmail_suggestions_title_source check ((title is null) = (title_source is null)),
  constraint gmail_suggestions_company_source check ((company is null) = (company_source is null)),
  -- A program is never suggested.
  constraint gmail_suggestions_programs check (kind in ('recruiter', 'potential', 'unknown') or exclusion_reason is not null)
);
comment on table public.gmail_suggestions is 'Results of the checks for contacts in Gmail. No text and no subject of an email.';

alter table public.gmail_suggestions enable row level security;
create policy "own suggestions: select" on public.gmail_suggestions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own suggestions: insert" on public.gmail_suggestions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own suggestions: update" on public.gmail_suggestions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own suggestions: delete" on public.gmail_suggestions for delete to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.gmail_suggestions from public, anon, authenticated;
grant select, insert, update, delete on public.gmail_suggestions to authenticated;

create function public.forget_gmail_suggestions() returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.gmail_suggestions where user_id = new.user_id;
  return null;
end $$;
create trigger gmail_connections_forget_suggestions after update on public.gmail_connections
  for each row when (new.google_email is distinct from old.google_email) execute function public.forget_gmail_suggestions();
revoke all on function public.forget_gmail_suggestions() from public, anon, authenticated;

do $$ begin
  raise exception 'TRIAL OK, nothing saved. suggestions=% gmail=%', (select count(*) from public.gmail_suggestions), (select count(*) from public.gmail_connections);
end $$;
commit;
