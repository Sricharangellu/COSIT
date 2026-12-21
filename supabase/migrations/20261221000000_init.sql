-- CareerOS initial schema
-- Every row belongs to exactly one user (user_id = auth.uid()).
-- Child rows reference parents through composite (id, user_id) foreign keys,
-- so a user can never link their record to another user's record, even by guessing an id.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.company_kind as enum ('vendor', 'client', 'employer');
create type public.employment_type as enum ('contract', 'contract_to_hire', 'full_time', 'part_time');
create type public.work_mode as enum ('onsite', 'hybrid', 'remote');
create type public.job_status as enum ('open', 'on_hold', 'closed');
create type public.submission_status as enum (
  'prospect', 'submitted', 'screening', 'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn'
);
create type public.rate_unit as enum ('hourly', 'annual');
create type public.rtr_status as enum ('not_requested', 'pending', 'signed', 'declined');
create type public.activity_kind as enum ('note', 'call', 'email', 'meeting');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 120),
  headline text check (char_length(headline) <= 200),
  location text check (char_length(location) <= 120),
  work_authorization text check (char_length(work_authorization) <= 80),
  target_rate numeric(10, 2) check (target_rate >= 0),
  target_rate_unit public.rate_unit not null default 'hourly',
  plan text not null default 'free' check (plan in ('free', 'pro', 'premium')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile row automatically on sign up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users may not upgrade their own plan; only the service role (billing webhook) may.
create or replace function public.protect_profile_plan() returns trigger
language plpgsql as $$
begin
  if new.plan is distinct from old.plan and current_user = 'authenticated' then
    raise exception 'plan can only be changed by billing';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_plan before update on public.profiles
  for each row execute function public.protect_profile_plan();

-- ---------------------------------------------------------------------------
-- Companies: staffing vendors, end clients, direct employers
-- ---------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  kind public.company_kind not null default 'vendor',
  website text check (char_length(website) <= 300),
  location text check (char_length(location) <= 120),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index companies_user_idx on public.companies (user_id, kind, name);
create unique index companies_user_name_kind_uniq on public.companies (user_id, kind, lower(name));
create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Contacts: recruiters, account managers, hiring managers
-- ---------------------------------------------------------------------------
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id uuid,
  full_name text not null check (char_length(full_name) between 1 and 120),
  title text check (char_length(title) <= 120),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 40),
  linkedin_url text check (char_length(linkedin_url) <= 300),
  notes text check (char_length(notes) <= 5000),
  last_contacted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (company_id, user_id) references public.companies (id, user_id) on delete set null (company_id)
);
create index contacts_user_idx on public.contacts (user_id, full_name);
create index contacts_company_idx on public.contacts (company_id);
create trigger contacts_updated_at before update on public.contacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Jobs: one real role at one end client (shared across vendors)
-- ---------------------------------------------------------------------------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  end_client_id uuid,
  location text check (char_length(location) <= 120),
  work_mode public.work_mode,
  employment_type public.employment_type not null default 'contract',
  duration text check (char_length(duration) <= 80),
  description text check (char_length(description) <= 20000),
  source_url text check (char_length(source_url) <= 500),
  status public.job_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (end_client_id, user_id) references public.companies (id, user_id) on delete set null (end_client_id)
);
create index jobs_user_idx on public.jobs (user_id, status, created_at desc);
create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Submissions: the candidate submitted to a job through a vendor (or directly)
-- One job can have many submissions (Vendor A, Vendor B, ...).
-- ---------------------------------------------------------------------------
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  job_id uuid not null,
  vendor_id uuid,          -- null = applied directly to the employer
  recruiter_id uuid,
  status public.submission_status not null default 'prospect',
  rate numeric(10, 2) check (rate >= 0),
  rate_unit public.rate_unit not null default 'hourly',
  rtr public.rtr_status not null default 'not_requested',
  submitted_at timestamptz,
  next_step text check (char_length(next_step) <= 300),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (job_id, user_id) references public.jobs (id, user_id) on delete cascade,
  foreign key (vendor_id, user_id) references public.companies (id, user_id) on delete set null (vendor_id),
  foreign key (recruiter_id, user_id) references public.contacts (id, user_id) on delete set null (recruiter_id)
);
-- The same vendor can only submit you once to the same job.
create unique index submissions_job_vendor_uniq on public.submissions (job_id, vendor_id) where vendor_id is not null;
-- Only one direct application per job.
create unique index submissions_job_direct_uniq on public.submissions (job_id) where vendor_id is null;
create index submissions_user_status_idx on public.submissions (user_id, status);
create index submissions_job_idx on public.submissions (job_id);
create trigger submissions_updated_at before update on public.submissions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Tasks / reminders
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  due_at timestamptz,
  completed_at timestamptz,
  company_id uuid,
  contact_id uuid,
  job_id uuid,
  submission_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (company_id, user_id) references public.companies (id, user_id) on delete set null (company_id),
  foreign key (contact_id, user_id) references public.contacts (id, user_id) on delete set null (contact_id),
  foreign key (job_id, user_id) references public.jobs (id, user_id) on delete set null (job_id),
  foreign key (submission_id, user_id) references public.submissions (id, user_id) on delete set null (submission_id)
);
create index tasks_user_open_idx on public.tasks (user_id, completed_at, due_at);
create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Activities: notes, call logs, email links, meetings (manually logged)
-- ---------------------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.activity_kind not null default 'note',
  summary text not null check (char_length(summary) between 1 and 5000),
  link_url text check (char_length(link_url) <= 500),
  occurred_at timestamptz not null default now(),
  company_id uuid,
  contact_id uuid,
  job_id uuid,
  submission_id uuid,
  created_at timestamptz not null default now(),
  foreign key (company_id, user_id) references public.companies (id, user_id) on delete cascade,
  foreign key (contact_id, user_id) references public.contacts (id, user_id) on delete cascade,
  foreign key (job_id, user_id) references public.jobs (id, user_id) on delete cascade,
  foreign key (submission_id, user_id) references public.submissions (id, user_id) on delete cascade
);
create index activities_user_idx on public.activities (user_id, occurred_at desc);
create index activities_contact_idx on public.activities (contact_id);
create index activities_company_idx on public.activities (company_id);
create index activities_job_idx on public.activities (job_id);

-- Keep contacts.last_contacted_at current when a call/email/meeting is logged.
create or replace function public.touch_contact_last_contacted() returns trigger
language plpgsql as $$
begin
  if new.contact_id is not null and new.kind <> 'note' then
    update public.contacts
      set last_contacted_at = greatest(coalesce(last_contacted_at, new.occurred_at), new.occurred_at)
      where id = new.contact_id and user_id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger activities_touch_contact after insert on public.activities
  for each row execute function public.touch_contact_last_contacted();

-- ---------------------------------------------------------------------------
-- Row-level security: every table is private to its owner
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.jobs enable row level security;
alter table public.submissions enable row level security;
alter table public.tasks enable row level security;
alter table public.activities enable row level security;

create policy "own profile: select" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "own profile: update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['companies', 'contacts', 'jobs', 'submissions', 'tasks', 'activities'] loop
    execute format('create policy "own rows: select" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "own rows: delete" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Explicit grants: anon gets nothing; authenticated gets CRUD (still filtered by RLS).
revoke all on all tables in schema public from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on
  public.companies, public.contacts, public.jobs, public.submissions, public.tasks, public.activities
  to authenticated;
