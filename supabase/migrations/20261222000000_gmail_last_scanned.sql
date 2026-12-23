-- When Gmail was last scanned for contact suggestions. Kept apart from last_synced_at,
-- which is the starting point for the next email sync.
alter table public.gmail_connections add column last_scanned_at timestamptz;
