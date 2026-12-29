-- TRIAL RUN: adds the table for the date filter of each page, then stops on purpose so that nothing is saved.
begin;
-- ===== 20261226400000_page_filters
-- The date filter that each page remembers for a person, such as "contacts created this month". Adds one table; changes no existing record.
-- Way back: put the previous version of the app back, then drop the table.

create table public.page_filters (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page text not null,
  -- "last:30", "preset:this_month", "month:2026-12-01", "custom:2026-12-01:2026-12-31" or "all"
  period text not null check (period ~ '^(all|last:(7|14|30|60|90)|preset:(this_week|this_month|last_month|this_quarter|this_year)|(day|week|month|year):\d{4}-\d{2}-\d{2}|custom:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2})$'),
  -- Which date of the page's records the period is about.
  date_field text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, page),
  constraint page_filters_date_field check (
    (page = 'gmail_suggestions' and date_field = 'last_email')
    or (page = 'contacts' and date_field in ('created', 'last_contacted', 'not_contacted'))
  )
);
comment on table public.page_filters is 'The date filter that each page remembers for a person.';

alter table public.page_filters enable row level security;
create policy "own filters: select" on public.page_filters for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own filters: insert" on public.page_filters for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own filters: update" on public.page_filters for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own filters: delete" on public.page_filters for delete to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.page_filters from public, anon, authenticated;
grant select, insert, update, delete on public.page_filters to authenticated;

do $$ begin
  raise exception 'TRIAL OK, nothing saved. filters=% contacts=%', (select count(*) from public.page_filters), (select count(*) from public.contacts);
end $$;
commit;
