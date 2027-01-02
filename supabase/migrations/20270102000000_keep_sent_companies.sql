-- The vendor and the client of a submission that was sent stay on record, as its recruiter does (keep_sent_recruiter).
-- Before this, deleting such a company emptied the field, and the submission no longer said who sent the person, or where to.
-- Run once, after 20261230200000_search_and_views.sql. One transaction. No record changes. The app works with and without it.
-- Way back: drop trigger companies_keep_sent on public.companies; drop function public.keep_sent_company(); drop index public.jobs_end_client_idx, public.submissions_vendor_idx;
begin;

-- Finds the jobs at a company. Also used when a company is deleted, to empty the field of its jobs.
create index jobs_end_client_idx on public.jobs (end_client_id) where end_client_id is not null;
-- The same for the submissions through a vendor. Without it, deleting any company reads every submission of everybody.
create index submissions_vendor_idx on public.submissions (vendor_id) where vendor_id is not null;

-- All workspaces. Deleting the whole workspace or account still works: then the workspace is already gone.
create function public.keep_sent_company() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  at_client uuid[];
begin
  select type::text into kind from public.workspaces where id = old.workspace_id;
  if not found then return old; end if;
  -- Waits for a save at the same moment that sends one of them, or that links a job. The question after it sees the result.
  select array_agg(id) into at_client from (select id from public.jobs where end_client_id = old.id order by id for update) j;
  perform 1 from public.submissions where vendor_id = old.id or job_id = any (at_client) order by id for no key update;
  if exists (select 1 from public.submissions where vendor_id = old.id and submitted_at is not null)
     or exists (select 1 from public.jobs j join public.submissions s on s.job_id = j.id where j.end_client_id = old.id and s.submitted_at is not null) then
    -- In an organization, someone who may delete companies may not be allowed to know about submissions.
    raise exception '%', case when kind = 'personal'
      then 'Nothing was deleted. This company is the vendor or the client of a submission that was sent, so it stays on record. Archive it instead.'
      else 'Nothing was deleted. This company is in use, so it stays on record.' end;
  end if;
  return old;
end $$;
create trigger companies_keep_sent before delete on public.companies for each row execute function public.keep_sent_company();
revoke all on function public.keep_sent_company() from public, anon, authenticated;

commit;
