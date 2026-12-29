-- Up to when Gmail was read for each contact. Adds one column and two triggers; changes no existing record.
-- The column starts empty, so the first sync after this looks back 90 days for every contact.
-- Way back: first put the previous version of the app back, because this one reads the column. Then drop the two triggers, the two
-- functions and the column.
begin;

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
commit;
