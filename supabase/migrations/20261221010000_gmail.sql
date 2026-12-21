-- Gmail connection (read-only) and de-duplication of synced emails.
-- The refresh token is encrypted by the app server (AES-256-GCM, key in GMAIL_TOKEN_KEY)
-- before it reaches the database, so a database dump alone cannot be used to read anyone's mail.

create table public.gmail_connections (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  google_email text not null check (char_length(google_email) <= 254),
  refresh_token_enc text not null check (char_length(refresh_token_enc) <= 4000),
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  updated_at timestamptz not null default now()
);
create trigger gmail_connections_updated_at before update on public.gmail_connections
  for each row execute function public.set_updated_at();

alter table public.gmail_connections enable row level security;
create policy "own gmail: select" on public.gmail_connections for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own gmail: insert" on public.gmail_connections for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own gmail: update" on public.gmail_connections for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own gmail: delete" on public.gmail_connections for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.gmail_connections from anon;
grant select, insert, update, delete on public.gmail_connections to authenticated;

-- Synced emails carry the Gmail message id so a re-sync never logs the same email twice.
alter table public.activities
  add column external_id text check (char_length(external_id) <= 200);
alter table public.activities
  add constraint activities_user_external_uniq unique (user_id, external_id);
