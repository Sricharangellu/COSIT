-- APPLIES THE RELEASE. Only after a backup and a trial run that ended with "TRIAL OK, nothing saved". Made by scripts/release-sql.mjs from the migrations. Do not edit.
begin;
-- Give up instead of making people wait: 5 seconds for a table that someone is using, 60 seconds for one step.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$ declare there text; missing text; n bigint; begin
  if current_setting('server_version_num')::int < 150000 then raise exception 'STOPPED, nothing changed. This needs Postgres 15 or newer.'; end if;
  if to_regclass('public.submissions') is null or to_regclass('public.companies') is null or to_regclass('auth.users') is null then
    raise exception 'STOPPED, nothing changed. This is not the COSIT database. Check the project at the top of the page.';
  end if;
  with v(version, is_new, is_there) as (values
    ('20261221000000', false, to_regclass('public.submissions') is not null),
    ('20261221010000', false, to_regclass('public.gmail_connections') is not null),
    ('20261222000000', false, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'gmail_connections' and column_name = 'last_scanned_at')),
    ('20261223000000', false, to_regclass('public.workspaces') is not null),
    ('20261224000000', false, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contacts' and column_name = 'next_follow_up')),
    ('20261225000000', false, to_regclass('public.interviews') is not null),
    ('20261226000000', false, to_regclass('public.invoices') is not null),
    ('20261226100000', false, to_regclass('public.app_errors') is not null),
    ('20261226200000', false, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contacts' and column_name = 'gmail_read_at')),
    ('20261226300000', false, to_regclass('public.gmail_suggestions') is not null),
    ('20261226400000', false, to_regclass('public.page_filters') is not null),
    ('20261227000000', true, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name = 'stage')),
    ('20261228000000', true, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name = 'more_links')),
    ('20261229000000', true, to_regclass('public.resume_files') is not null),
    ('20261230000000', true, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'submissions' and column_name = 'duplicate_of')),
    ('20261230100000', true, to_regclass('public.link_reads') is not null),
    ('20261230200000', true, to_regclass('public.saved_views') is not null))
  select string_agg(version, ', ' order by version) filter (where is_new and is_there), string_agg(version, ', ' order by version) filter (where not is_new and not is_there) into there, missing from v;
  if there is not null then raise exception 'STOPPED, nothing changed. Already on this database: %. 6 versions belong to this release. Run submissions_check.sql to see the state.', there; end if;
  if missing is not null then raise exception 'STOPPED, nothing changed. Earlier versions are missing: %. Apply those first.', missing; end if;
  -- The only new rule that a saved record could break. All other new rules are on new columns.
  select count(*) into n from (select 1 from public.submissions where candidate_id is null and status not in ('rejected', 'withdrawn') group by job_id, vendor_id having count(*) > 1) x;
  if n > 0 then raise exception 'STOPPED, nothing changed. % job(s) have more than one active submission through the same vendor, or more than one active direct application. Withdraw all but one, then try again.', n; end if;
end $$;
-- All tables at once, records before what they belong to, so that this waits here or not at all.
lock table public.interviews, public.submissions, public.contacts, public.jobs, public.companies in access exclusive mode;
lock table public.activities, public.workspaces in share row exclusive mode;
do $$ declare bad text; begin
  with expected(n, part, before, after) as (values
    (1, 'tables and views', '6 d8e566e91428', '20 e11bfe5e9393'),
    (2, 'columns', '89 b24bff25b4de', '306 293c308a44ba'),
    (3, 'constraints', '71 fe05a532c915', '172 29a8df8889c8'),
    (4, 'indexes', '39 c39f7f093ada', '81 0c8e8c2dca88'),
    (5, 'view definitions', '0', '4 069611478c15'),
    (6, 'policies', '23 fd28276a2af7', '46 0a014ed423f6'),
    (7, 'triggers', '19 9d5b88d23692', '36 d5a3e033cc29'),
    (8, 'functions', '2 0705128059c3', '28 75c579a1062a'),
    (9, 'rights of signed-in people', '267 0aad2953ec62', '661 5b50277ad400'),
    (10, 'rights of visitors (anon)', '1 c6e2bb4053e0', '1 c6e2bb4053e0')
  ), found as (select part, count(*)::int as items, left(md5(string_agg(item, E'\n' order by item collate "C")), 12) as print from (
  select 'tables and views' as part, c.relname::text as object, format('%s %s %s', c.relname, c.relkind, c.relrowsecurity) as item from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'columns', c.relname, format('%s.%s %s %s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity::text || a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid))
    from pg_class c join pg_attribute a on a.attrelid = c.oid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'constraints', c.relname, format('%s %s %s', c.relname, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and k.contype <> 'n' and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'indexes', c.relname, i.indexdef from pg_indexes i join pg_class c on c.relname = i.tablename where i.schemaname = 'public' and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'view definitions', c.relname, format('%s %s %s', c.relname, c.reloptions, pg_get_viewdef(c.oid)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relkind = 'v' and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'policies', c.relname, format('%s %s %s %s %s %s %s', l.tablename, l.policyname, l.permissive, l.roles, l.cmd, l.qual, l.with_check) from pg_policies l join pg_class c on c.relname = l.tablename where l.schemaname = 'public' and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'triggers', c.relname, format('%s %s', t.tgenabled, pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'functions', p.proname, replace(pg_get_functiondef(p.oid), chr(13), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  union all select 'rights of signed-in people', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', c.oid, a.attnum, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of signed-in people', c.relname, format('%s DELETE', c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege('authenticated', c.oid, 'DELETE') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of signed-in people', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE') and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  union all select 'rights of visitors (anon)', c.relname, format('%s %s', c.relname, r) from pg_class c, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege('anon', c.oid, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of visitors (anon)', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and has_column_privilege('anon', c.oid, a.attnum, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of visitors (anon)', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE') and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  ) i group by part
  ), compared as (
    select e.*, coalesce(f.items || ' ' || f.print, '0') as now from expected e left join found f using (part))
  select string_agg(part, ', ' order by n) into bad from compared where now <> before;
  if bad is not null then raise exception 'STOPPED, nothing changed. This database is not as expected before the release: %. Run submissions_check.sql.', bad; end if;
  perform set_config('cosit.records', (select format('users %s, companies %s, contacts %s, jobs %s, submissions %s, tasks %s, activities %s, interviews %s',
    (select count(*) from auth.users), (select count(*) from public.companies), (select count(*) from public.contacts), (select count(*) from public.jobs),
    (select count(*) from public.submissions), (select count(*) from public.tasks), (select count(*) from public.activities), (select count(*) from public.interviews))), true), set_config('cosit.kept', (select md5(concat((select string_agg(id::text || updated_at::text, ',' order by id) from public.companies), (select string_agg(id::text || updated_at::text, ',' order by id) from public.contacts), (select string_agg(id::text || updated_at::text, ',' order by id) from public.jobs), (select string_agg(id::text || updated_at::text, ',' order by id) from public.submissions), (select string_agg(id::text || updated_at::text, ',' order by id) from public.interviews), (select string_agg(id::text || created_at::text, ',' order by id) from public.activities)))), true);
end $$;
-- ===== 20261227000000_job_search
-- Personal job search: stages before applying, resumes with fixed versions, confirmed facts, scores and history.
-- Run once, after 20261226000000_finance.sql. It is one transaction: if anything fails, nothing changes.
-- No record is deleted. Jobs that already have a submission start at the stage 'approved'.
-- New rule: in a personal workspace too, a submission that was sent cannot be deleted.

-- ---------- 1. jobs, companies, contacts ----------
alter table public.jobs
  -- Only for personal workspaces. Once a submission is sent, the submission's status is the stage.
  add column stage text not null default 'discovered' check (stage in ('discovered', 'analyzing', 'qualified', 'approved', 'skipped')),
  add column source text check (char_length(source) <= 120),
  add column posted_on date,
  add column salary_min numeric(12, 2) check (salary_min >= 0),
  add column salary_max numeric(12, 2) check (salary_max >= 0),
  add column salary_unit public.rate_unit not null default 'annual',
  add column preferred_skills text[] not null default '{}' check (cardinality(preferred_skills) <= 40),
  add column min_years numeric(4, 1) check (min_years between 0 and 60),
  add column verified_on date,
  add constraint jobs_salary_order check (salary_min <= salary_max);
alter table public.companies add column verified_on date;
alter table public.contacts add column verified_on date;
create index jobs_stage_idx on public.jobs (workspace_id, stage);

-- Without this, every record's "last updated" time would change.
alter table public.jobs disable trigger user;
update public.jobs j set stage = 'approved' where exists (select 1 from public.submissions s where s.job_id = j.id);
alter table public.jobs enable trigger user;

-- ---------- 2. resumes ----------
-- A resume is a named line of versions: the one master, a variant for a role, or one made for a single job.
create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.personal_workspace() references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('master', 'role', 'job')),
  target_role text check (char_length(target_role) <= 120),
  job_id uuid,
  reason text check (char_length(reason) <= 500),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (job_id, workspace_id) references public.jobs (id, workspace_id) on delete set null (job_id),
  check (kind = 'job' or job_id is null),
  -- A resume for one job needs a reason to exist.
  constraint resumes_job_reason check (kind <> 'job' or char_length(btrim(coalesce(reason, ''))) >= 3),
  constraint resumes_master_stays check (kind <> 'master' or archived_at is null)
);
create unique index resumes_one_master on public.resumes (workspace_id) where kind = 'master';
create index resumes_workspace_idx on public.resumes (workspace_id, kind, name);
create index resumes_job_idx on public.resumes (job_id);
create trigger resumes_updated_at before update on public.resumes for each row execute function public.set_updated_at();

-- What a resume said at one moment. Never changes: a change is a new version.
create table public.resume_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.personal_workspace() references public.workspaces (id) on delete cascade,
  resume_id uuid not null,
  number int not null,                                                  -- set by the database
  based_on uuid,                                                        -- the version it was made from
  change_note text not null check (char_length(btrim(change_note)) between 3 and 2000),
  content text check (char_length(content) between 1 and 100000),       -- the text, for comparing and scoring
  file_path text check (char_length(file_path) <= 300),
  file_name text check (char_length(file_name) between 1 and 200),
  file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (resume_id, number),
  unique (file_path),                                                   -- a file belongs to one version
  foreign key (resume_id, workspace_id) references public.resumes (id, workspace_id) on delete cascade,
  foreign key (based_on, workspace_id) references public.resume_versions (id, workspace_id),
  constraint resume_versions_has_content check (content is not null or file_path is not null),
  constraint resume_versions_whole_file check (num_nonnulls(file_path, file_name, file_sha256) in (0, 3)),
  constraint resume_versions_own_folder check (starts_with(file_path, workspace_id::text || '/'))
);
create index resume_versions_based_on_idx on public.resume_versions (based_on);

create function public.number_resume_version() returns trigger language plpgsql set search_path = '' as $$
begin
  perform 1 from public.resumes where id = new.resume_id for update;    -- two at once get two numbers
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if not found then raise exception 'This resume no longer exists.'; end if;
  select coalesce(max(number), 0) + 1 into new.number from public.resume_versions where resume_id = new.resume_id;
  new.created_at := now();
  return new;
end $$;
create trigger resume_versions_number before insert on public.resume_versions for each row execute function public.number_resume_version();

create function public.keep_resume_version() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'A resume version never changes. Add a new version.';
end $$;
create trigger resume_versions_fixed before update on public.resume_versions for each row execute function public.keep_resume_version();

-- ---------- 3. applications ----------
alter table public.submissions
  add column resume_version_id uuid,
  add column resume_used_on date,
  add column tailoring_notes text check (char_length(tailoring_notes) <= 2000),
  add column portal text check (char_length(portal) <= 300),
  add column confirmed_on date,                                         -- the employer or vendor confirmed they received it
  add column confirmation_ref text check (char_length(confirmation_ref) <= 200),
  add column follow_up_on date,
  add foreign key (resume_version_id, workspace_id) references public.resume_versions (id, workspace_id);
create index submissions_resume_idx on public.submissions (resume_version_id);
create index submissions_follow_up_idx on public.submissions (workspace_id, follow_up_on) where follow_up_on is not null;

-- As in 20261225000000_recruiting.sql, and now for personal workspaces too. Deleting the whole workspace still works.
create or replace function public.keep_sent_submission() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.submitted_at is not null and exists (select 1 from public.workspaces where id = old.workspace_id) then
    raise exception 'A submission that was sent cannot be deleted. Withdraw it instead.';
  end if;
  return old;
end $$;

-- ---------- 4. history ----------
-- Written only by the trigger below. Kept for personal workspaces; organizations have audit_logs.
create table public.job_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  job_id uuid not null,
  submission_id uuid,
  kind text not null check (kind in ('stage', 'status', 'resume')),
  old_value text,
  new_value text,
  created_at timestamptz not null default now(),
  foreign key (job_id, workspace_id) references public.jobs (id, workspace_id) on delete cascade,
  foreign key (submission_id, workspace_id) references public.submissions (id, workspace_id) on delete cascade
);
create index job_events_workspace_idx on public.job_events (workspace_id, created_at);
create index job_events_job_idx on public.job_events (job_id);
create index job_events_submission_idx on public.job_events (submission_id);

create function public.log_job_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  if tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      insert into public.job_events (workspace_id, job_id, kind, new_value) values (new.workspace_id, new.id, 'stage', new.stage);
    elsif new.stage <> old.stage then
      insert into public.job_events (workspace_id, job_id, kind, old_value, new_value) values (new.workspace_id, new.id, 'stage', old.stage, new.stage);
    end if;
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.job_events (workspace_id, job_id, submission_id, kind, new_value) values (new.workspace_id, new.job_id, new.id, 'status', new.status::text);
    if new.resume_version_id is not null then
      insert into public.job_events (workspace_id, job_id, submission_id, kind, new_value) values (new.workspace_id, new.job_id, new.id, 'resume', new.resume_version_id::text);
    end if;
    return null;
  end if;
  if new.status <> old.status then
    insert into public.job_events (workspace_id, job_id, submission_id, kind, old_value, new_value)
      values (new.workspace_id, new.job_id, new.id, 'status', old.status::text, new.status::text);
  end if;
  if new.resume_version_id is distinct from old.resume_version_id then
    insert into public.job_events (workspace_id, job_id, submission_id, kind, old_value, new_value)
      values (new.workspace_id, new.job_id, new.id, 'resume', old.resume_version_id::text, new.resume_version_id::text);
  end if;
  return null;
end $$;
create trigger jobs_history after insert or update on public.jobs for each row execute function public.log_job_event();
create trigger submissions_history after insert or update on public.submissions for each row execute function public.log_job_event();

-- ---------- 5. confirmed facts, preferences, scores ----------
-- A fact counts only once the person confirmed it. What AI proposes starts unconfirmed.
create table public.profile_facts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.personal_workspace() references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('skill', 'experience', 'project', 'education', 'certification', 'achievement', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  details text check (char_length(details) <= 5000),
  skills text[] not null default '{}' check (cardinality(skills) <= 40),    -- the skills it is evidence for
  years numeric(4, 1) check (years between 0 and 60),
  evidence text check (char_length(evidence) <= 1000),                      -- where it can be checked
  origin text not null default 'person' check (origin in ('person', 'ai')),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profile_facts_workspace_idx on public.profile_facts (workspace_id, kind);
create index profile_facts_skills_idx on public.profile_facts using gin (skills);
create trigger profile_facts_updated_at before update on public.profile_facts for each row execute function public.set_updated_at();

create function public.guard_fact() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.origin = 'ai' and new.confirmed_at is not null then raise exception 'Confirm this suggestion yourself first.'; end if;
  elsif new.origin <> old.origin then
    raise exception 'Where a fact came from cannot change.';
  elsif new.confirmed_at is not distinct from old.confirmed_at and (new.kind, new.title, new.details, new.skills, new.years, new.evidence)
        is distinct from (old.kind, old.title, old.details, old.skills, old.years, old.evidence) then
    new.confirmed_at := null;                                               -- different words need a new confirmation
  end if;
  return new;
end $$;
create trigger profile_facts_guard before insert or update on public.profile_facts for each row execute function public.guard_fact();

-- Everything is empty until the person fills it in. Empty means "no preference given", never a guess.
create table public.search_preferences (
  workspace_id uuid primary key default public.personal_workspace() references public.workspaces (id) on delete cascade,
  roles text[] not null default '{}' check (cardinality(roles) <= 20),
  locations text[] not null default '{}' check (cardinality(locations) <= 20),
  work_modes public.work_mode[] not null default '{}',
  employment_types public.employment_type[] not null default '{}',
  min_pay numeric(12, 2) check (min_pay >= 0),
  pay_unit public.rate_unit not null default 'annual',
  minutes_per_day int check (minutes_per_day between 5 and 960),
  follow_up_days int not null default 7 check (follow_up_days between 1 and 90),
  weights jsonb not null default '{}' check (jsonb_typeof(weights) = 'object'),
  updated_at timestamptz not null default now()
);
create trigger search_preferences_updated_at before update on public.search_preferences for each row execute function public.set_updated_at();

-- One row per calculation, so an old score can still be explained.
create table public.job_scores (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.personal_workspace() references public.workspaces (id) on delete cascade,
  job_id uuid not null,
  score int check (score between 0 and 100),                                -- empty when too little is known
  reasons jsonb not null check (jsonb_typeof(reasons) = 'array'),
  rules_version int not null check (rules_version > 0),
  created_at timestamptz not null default now(),
  foreign key (job_id, workspace_id) references public.jobs (id, workspace_id) on delete cascade
);
create index job_scores_job_idx on public.job_scores (job_id, created_at desc);
create index job_scores_workspace_idx on public.job_scores (workspace_id);

-- ---------- 6. interviews ----------
alter table public.interviews
  add column round text check (char_length(round) <= 80),
  add column preparation text check (char_length(preparation) <= 10000),
  add column feedback text check (char_length(feedback) <= 5000),
  add column improve text check (char_length(improve) <= 5000),
  add unique (id, workspace_id);
grant update (round, preparation, feedback, improve) on public.interviews to authenticated;

create table public.interview_questions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.personal_workspace() references public.workspaces (id) on delete cascade,
  interview_id uuid not null,
  kind text not null check (kind in ('technical', 'coding', 'system_design', 'ai_ml', 'llm', 'behavioral', 'other')),
  question text not null check (char_length(btrim(question)) between 1 and 2000),
  answer text check (char_length(answer) <= 10000),
  asked boolean not null default false,                                     -- false: prepared. true: it came up
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (interview_id, workspace_id) references public.interviews (id, workspace_id) on delete cascade
);
create index interview_questions_interview_idx on public.interview_questions (interview_id);
create index interview_questions_workspace_idx on public.interview_questions (workspace_id, kind);
create trigger interview_questions_updated_at before update on public.interview_questions for each row execute function public.set_updated_at();

-- ---------- 7. who may read and write ----------
-- These records belong to one person, so the rule is "my own personal workspace". No organization role reaches them.
do $$ declare t text; begin
  foreach t in array array['resumes', 'resume_versions', 'job_events', 'profile_facts', 'search_preferences', 'job_scores', 'interview_questions'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants every new table to anon and authenticated, so take that away first.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "own workspace: select" on public.%I for select to authenticated using (workspace_id = (select public.personal_workspace()))', t);
  end loop;
  foreach t in array array['resumes', 'resume_versions', 'profile_facts', 'search_preferences', 'job_scores', 'interview_questions'] loop
    execute format('grant insert on public.%I to authenticated', t);
    execute format('create policy "own workspace: insert" on public.%I for insert to authenticated with check (workspace_id = (select public.personal_workspace()))', t);
  end loop;
  foreach t in array array['resumes', 'profile_facts', 'search_preferences', 'interview_questions'] loop
    execute format('create policy "own workspace: update" on public.%I for update to authenticated using (workspace_id = (select public.personal_workspace()))', t);
  end loop;
  foreach t in array array['profile_facts', 'interview_questions'] loop
    execute format('grant update, delete on public.%I to authenticated', t);
    execute format('create policy "own workspace: delete" on public.%I for delete to authenticated using (workspace_id = (select public.personal_workspace()))', t);
  end loop;
end $$;
grant update on public.search_preferences to authenticated;
-- A resume keeps its kind and job. Nobody may update or delete a version, a score or the history.
grant update (name, target_role, reason, archived_at) on public.resumes to authenticated;

-- ---------- 8. duplicate jobs ----------
-- The same posting often has several links. Compares them without "www", tracking codes and the order of parameters.
create function public.job_link_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(rtrim(split_part(u, '?', 1), '/') || coalesce('?' || (
      select string_agg(x, '&' order by x collate "C") from regexp_split_to_table(split_part(u, '?', 2), '&') x
      where x <> '' and x !~ '^(utm_[a-z_]+|gclid|fbclid|msclkid|trk|trackingid|refid)(=|$)'), ''), '')
  from (select regexp_replace(regexp_replace(lower(btrim(p)), '^https?://(www\.)?', ''), '#[^/!].*$|#$', '') as u) x
$$;
create function public.title_words(p text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct case w when 'sr' then 'senior' when 'jr' then 'junior' when 'ml' then 'machinelearning' when 'genai' then 'generativeai' else w end), '{}')
  from regexp_split_to_table(regexp_replace(regexp_replace(lower(coalesce(p, '')), 'machine[ -]learning', 'ml', 'g'), 'gen(erative)?[ -]ai', 'genai', 'g'), '[^a-z0-9+#]+') w where w <> ''
$$;
create function public.company_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(regexp_replace(lower(btrim(p)), '[,. ]+(inc|llc|ltd|corp|corporation|co)\.?$', ''), '[^[:alnum:]]+', '', 'g'), '')
$$;
-- Jobs that look like the one described. A warning, never a block. Runs with the caller's own access.
create function public.similar_jobs(p_link text, p_title text, p_company text, p_except uuid default null)
returns table (id uuid, title text, company text, reason text)
language sql stable set search_path = '' as $$
  select id, title, company, reason from (
    select j.id, j.title, c.name as company, j.created_at, case
        when public.job_link_key(j.source_url) = public.job_link_key(p_link) then 'Same link'
        when public.company_key(c.name) = public.company_key(p_company) and cardinality(w.a) > 0 and cardinality(w.b) > 0
             and (w.a <@ w.b or w.b <@ w.a) then 'Same company and similar title' end as reason
    from public.jobs j left join public.companies c on c.id = j.end_client_id
    cross join lateral (select public.title_words(j.title) as a, public.title_words(p_title) as b) w
    where j.workspace_id = (select public.personal_workspace()) and j.id is distinct from p_except
  ) x where reason is not null order by reason desc, created_at desc limit 5
$$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
revoke all on function public.number_resume_version(), public.keep_resume_version(), public.log_job_event(), public.guard_fact(),
  public.job_link_key(text), public.title_words(text), public.company_key(text), public.similar_jobs(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.job_link_key(text), public.title_words(text), public.company_key(text),
  public.similar_jobs(text, text, text, uuid) to authenticated;
-- ===== 20261228000000_job_intake
-- Personal job search: more links per job, pay as written, what the person looks for, and finding known jobs for an import.
-- Run once, after 20261227000000_job_search.sql. It is one transaction: if anything fails, nothing changes. No record changes.

alter table public.jobs
  add column more_links text[] not null default '{}' check (cardinality(more_links) <= 20 and char_length(array_to_string(more_links, ' ')) <= 10100),
  add column pay_note text check (char_length(pay_note) <= 300),              -- the pay as the posting words it
  -- An imported posting may not say. Without this it would be saved as "contract", which nobody stated.
  alter column employment_type drop not null;

alter table public.search_preferences
  add column years_experience numeric(4, 1) check (years_experience between 0 and 60),
  add column levels text[] not null default '{}' check (levels <@ array['junior', 'senior', 'staff', 'principal', 'manager']);

create unique index profile_facts_one_skill on public.profile_facts (workspace_id, lower(btrim(title))) where kind = 'skill';

-- As before, and also without the codes that Greenhouse and Lever add for the site a visitor came from.
create or replace function public.job_link_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(rtrim(split_part(u, '?', 1), '/') || coalesce('?' || (
      select string_agg(x, '&' order by x collate "C") from regexp_split_to_table(split_part(u, '?', 2), '&') x
      where x <> '' and x !~ '^(utm_[a-z_]+|gclid|fbclid|msclkid|trk|trackingid|refid|gh_src|lever-source[^=]*)(=|$)'), ''), '')
  from (select regexp_replace(regexp_replace(lower(btrim(p)), '^https?://(www\.)?', ''), '#[^/!].*$|#$', '') as u) x
$$;

-- As before, and also looks at the other links of a job.
create or replace function public.similar_jobs(p_link text, p_title text, p_company text, p_except uuid default null)
returns table (id uuid, title text, company text, reason text)
language sql stable set search_path = '' as $$
  select id, title, company, reason from (
    select j.id, j.title, c.name as company, j.created_at, case
        when public.job_link_key(p_link) in (select public.job_link_key(l) from unnest(array_append(j.more_links, j.source_url)) l) then 'Same link'
        when public.company_key(c.name) = public.company_key(p_company) and cardinality(w.a) > 0 and cardinality(w.b) > 0
             and (w.a <@ w.b or w.b <@ w.a) then 'Same company and similar title' end as reason
    from public.jobs j left join public.companies c on c.id = j.end_client_id
    cross join lateral (select public.title_words(j.title) as a, public.title_words(p_title) as b) w
    where j.workspace_id = (select public.personal_workspace()) and j.id is distinct from p_except
  ) x where reason is not null order by reason desc, created_at desc limit 5
$$;

-- For an import: which of these jobs are saved already, or are in the same file twice. `p` is a list of {n, links, title, company}.
-- Stricter than similar_jobs: the title must have the same words, because here nobody looks at each match.
create function public.known_jobs(p jsonb) returns table (n int, job_id uuid, same_as int, same_link boolean)
language sql stable set search_path = '' as $$
  with file as materialized (
    select (e ->> 'n')::int as n, public.company_key(e ->> 'company') as company, public.title_words(e ->> 'title') as words,
      array(select public.job_link_key(l) from jsonb_array_elements_text(e -> 'links') l) as links
    from jsonb_array_elements(p) e
  ), saved as materialized (
    select j.id, public.company_key(c.name) as company, public.title_words(j.title) as words,
      array(select public.job_link_key(l) from unnest(array_append(j.more_links, j.source_url)) l where l is not null) as links
    from public.jobs j left join public.companies c on c.id = j.end_client_id
    where j.workspace_id = (select public.personal_workspace())
  ), found as (
    select f.n, s.id as job_id, null::int as same_as, f.links && s.links as same_link from file f join saved s
      on f.links && s.links or (f.company = s.company and f.words <@ s.words and s.words <@ f.words)
    union all
    select f.n, null, e.n, f.links && e.links from file f join file e
      on e.n < f.n and (f.links && e.links or (f.company = e.company and f.words <@ e.words and e.words <@ f.words))
  )
  select distinct on (n) n, job_id, same_as, same_link from found order by n, same_link desc, same_as nulls first, job_id
$$;
revoke all on function public.known_jobs(jsonb) from public, anon, authenticated;
grant execute on function public.known_jobs(jsonb) to authenticated;
-- ===== 20261229000000_resume_files
-- Personal job search: resume files, kept in the database so that a backup, a restore and a deleted account include them.
-- Run once, after 20261228000000_job_intake.sql. It is one transaction: if anything fails, nothing changes.
-- Replaces the file_path column of 20261227000000_job_search.sql, which nothing used.
do $$ begin
  if exists (select 1 from public.resume_versions where file_path is not null) then raise exception 'Some versions point to stored files. Move those first.'; end if;
end $$;

alter table public.resume_versions
  drop constraint resume_versions_own_folder,
  drop constraint resume_versions_whole_file,
  drop constraint resume_versions_has_content,
  drop column file_path,
  add column file_type text check (file_type in ('pdf', 'docx')),
  add column file_size int check (file_size between 1 and 1048576),
  add constraint resume_versions_whole_file check (num_nonnulls(file_name, file_sha256, file_type, file_size) in (0, 4)),
  add constraint resume_versions_has_content check (content is not null or file_sha256 is not null);

-- Apart from the version, so that a list of versions never loads the files.
create table public.resume_files (
  version_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  data bytea not null check (octet_length(data) between 1 and 1048576),
  foreign key (version_id, workspace_id) references public.resume_versions (id, workspace_id) on delete cascade
);
create index resume_files_workspace_idx on public.resume_files (workspace_id);
alter table public.resume_files alter column data set storage external;     -- PDF and Word files are compressed already

-- The number of a deleted version is never used again, so "version 3" always means the same thing.
alter table public.resumes add column last_number int not null default 0;
alter table public.resumes disable trigger user;
update public.resumes r set last_number = coalesce((select max(number) from public.resume_versions where resume_id = r.id), 0);
alter table public.resumes enable trigger user;
create or replace function public.number_resume_version() returns trigger language plpgsql set search_path = '' as $$
begin
  update public.resumes set last_number = last_number + 1 where id = new.resume_id returning last_number into new.number;
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if not found then raise exception 'This resume no longer exists.'; end if;
  new.created_at := now();
  return new;
end $$;

-- The only way to add a version. The database looks at the file itself, so its type, size and fingerprint are never claims.
create function public.add_resume_version(p_resume uuid, p_change_note text, p_based_on uuid default null, p_content text default null,
  p_file_name text default null, p_file text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := public.personal_workspace();
  bytes bytea;
  kind text;
  new_id uuid;
begin
  if ws is null or not exists (select 1 from public.resumes where id = p_resume and workspace_id = ws) then raise exception 'This resume no longer exists.'; end if;
  if p_based_on is not null and not exists (select 1 from public.resume_versions where id = p_based_on and workspace_id = ws) then
    raise exception 'The version it is based on no longer exists.';
  end if;
  if p_file is not null then
    if length(p_file) > 1500000 then raise exception 'This file is larger than 1 MB.'; end if;
    begin bytes := decode(p_file, 'base64');
    exception when others then raise exception 'This file could not be read.'; end;
    if octet_length(bytes) > 1048576 then raise exception 'This file is larger than 1 MB.'; end if;
    kind := case
      when substring(bytes from 1 for 5) = '%PDF-'::bytea then 'pdf'
      when substring(bytes from 1 for 4) = '\x504b0304'::bytea and position('word/document.xml'::bytea in bytes) > 0 and position('vbaProject.bin'::bytea in bytes) = 0 then 'docx' end;
    if kind is null then raise exception 'Use a PDF or a Word file (.docx) without macros.'; end if;
    -- One upload at a time per person, so two at once cannot pass the limit together.
    perform pg_advisory_xact_lock(hashtextextended('resume_files:' || ws::text, 0));
    if octet_length(bytes) + (select coalesce(sum(file_size), 0) from public.resume_versions where workspace_id = ws) > 20971520 then
      raise exception 'Your resume files use the full 20 MB. Delete a version you did not use first.';
    end if;
  end if;
  insert into public.resume_versions (workspace_id, resume_id, number, change_note, based_on, content, file_name, file_type, file_size, file_sha256)
    values (ws, p_resume, 0, p_change_note, p_based_on, p_content, case when bytes is not null then p_file_name end, kind, octet_length(bytes), encode(sha256(bytes), 'hex'))
    returning id into new_id;
  if bytes is not null then insert into public.resume_files (version_id, workspace_id, data) values (new_id, ws, bytes); end if;
  return new_id;
end $$;

-- For a version uploaded by mistake. One that was ever used in an application stays, because it is what an employer received.
create function public.delete_resume_version(p_version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ws uuid := public.personal_workspace();
begin
  perform 1 from public.resume_versions where id = p_version and workspace_id = ws for update;
  if ws is null or not found then raise exception 'This version no longer exists.'; end if;
  if exists (select 1 from public.submissions where resume_version_id = p_version)
     or exists (select 1 from public.job_events where workspace_id = ws and kind = 'resume' and p_version::text in (old_value, new_value)) then
    raise exception 'This version was used in an application, so it stays on record.';
  end if;
  if exists (select 1 from public.resume_versions where based_on = p_version) then raise exception 'Another version is based on this one, so it stays on record.'; end if;
  delete from public.resume_versions where id = p_version;
end $$;

alter table public.resume_files enable row level security;
revoke all on public.resume_files from anon, authenticated;
grant select on public.resume_files to authenticated;
create policy "own workspace: select" on public.resume_files for select to authenticated using (workspace_id = (select public.personal_workspace()));
revoke insert on public.resume_versions from authenticated;
drop policy "own workspace: insert" on public.resume_versions;
revoke insert on public.resumes from authenticated;
grant insert (name, kind, target_role, job_id, reason) on public.resumes to authenticated;   -- not last_number
revoke all on function public.add_resume_version(uuid, text, uuid, text, text, text), public.delete_resume_version(uuid) from public, anon, authenticated;
grant execute on function public.add_resume_version(uuid, text, uuid, text, text, text), public.delete_resume_version(uuid) to authenticated;
-- ===== 20261230000000_submission_integrity
-- One ACTIVE submission per job and vendor, exceptions with a reason, a full history per submission, and weighted matching of jobs.
-- Run once, after 20261229000000_resume_files.sql: it extends job_events and uses jobs.more_links. One transaction. No record changes.
-- The version of the app before this one keeps working: it still gets 23505 for a second active submission.
-- Way back: put the previous version of the app back and leave this in place. The two old indexes cannot return once a job has a
-- withdrawn and a new submission through the same vendor.

-- ---------- 1. columns ----------
alter table public.jobs add column reference_id text check (char_length(reference_id) <= 120);
alter table public.submissions
  add column duplicate_of uuid,
  add column duplicate_reason text check (char_length(btrim(duplicate_reason)) between 3 and 500),
  add constraint submissions_duplicate_needs_reason check (duplicate_of is null or duplicate_reason is not null),
  add constraint submissions_duplicate_not_itself check (duplicate_of <> id),
  add constraint submissions_duplicate_of_fkey foreign key (duplicate_of, workspace_id)
    references public.submissions (id, workspace_id) on delete set null (duplicate_of);
comment on column public.submissions.duplicate_reason is
  'Set only for an exception: why this job went through the same vendor again. Stays when the submission it refers to is deleted.';

-- ---------- 2. one active submission ----------
-- Closed ones (rejected, withdrawn) and exceptions do not count. The new indexes come first, so that no moment is without a rule.
-- workspace_id is in them only so that the id of someone else's job never gives a different answer than an id that does not exist.
create unique index submissions_active_vendor_uniq on public.submissions (job_id, vendor_id, workspace_id)
  where vendor_id is not null and candidate_id is null and duplicate_reason is null and status not in ('rejected', 'withdrawn');
create unique index submissions_active_direct_uniq on public.submissions (job_id, workspace_id)
  where vendor_id is null and candidate_id is null and duplicate_reason is null and status not in ('rejected', 'withdrawn');
-- A second click on "add anyway" is not a second exception. Also covers the foreign key.
create unique index submissions_active_exception_uniq on public.submissions (duplicate_of)
  where duplicate_of is not null and status not in ('rejected', 'withdrawn');
create index submissions_duplicate_of_idx on public.submissions (duplicate_of) where duplicate_of is not null;
drop index public.submissions_job_vendor_uniq;
drop index public.submissions_job_direct_uniq;

-- The indexes do not see an exception that is still active after the first one was closed. This does.
create function public.guard_active_submission() returns trigger language plpgsql set search_path = '' as $$
declare
  closed constant public.submission_status[] := array['rejected', 'withdrawn'];
  moved boolean := tg_op = 'INSERT';
begin
  if new.candidate_id is not null then                                  -- organizations: one per candidate, see submissions_job_candidate_uniq
    if new.duplicate_of is not null or new.duplicate_reason is not null then raise exception 'An organization has no exceptions: a candidate is put forward for a job once.'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Its history belongs to the job as well and would go with it. guard_submission() says the same for organizations.
    if new.job_id <> old.job_id then raise exception 'The job of a submission cannot change. Add a new submission to the other job.'; end if;
    -- Without its date a sent submission could be deleted, with its history. Going back to Prospect says that it was never sent.
    if old.submitted_at is not null and new.submitted_at is null and new.status <> 'prospect' then
      raise exception 'The date sent stays while the submission counts as sent. Set the status back to Prospect to remove it.';
    end if;
    moved := new.vendor_id is distinct from old.vendor_id;
    if moved then
      new.duplicate_of := null;                                         -- another vendor: no longer an exception
      new.duplicate_reason := null;
    elsif (new.duplicate_of, new.duplicate_reason) is distinct from (old.duplicate_of, old.duplicate_reason) and current_user = 'authenticated' then
      raise exception 'The reason for an exception cannot change.';
    end if;
    if new.status = any (closed) or not (moved or old.status = any (closed)) then return new; end if;
  end if;
  -- One at a time per job. Each statement after this sees what the one before saved. Locks the job itself, as far as the person may change it:
  -- someone else's job stays free, and many jobs at once do not fill the lock table of the server. Foreign keys to the job do not wait for it.
  perform 1 from public.jobs where id = new.job_id for no key update;
  if new.duplicate_reason is not null then
    if tg_op = 'INSERT' and not exists (
      select 1 from public.submissions s where s.id = new.duplicate_of and s.job_id = new.job_id
        and s.vendor_id is not distinct from new.vendor_id and s.candidate_id is null and not s.status = any (closed)) then
      raise exception 'The submission this is an exception to has changed. Check it, then save again.';
    end if;
  elsif not new.status = any (closed) and exists (
      select 1 from public.submissions s where s.job_id = new.job_id and s.vendor_id is not distinct from new.vendor_id
        and s.candidate_id is null and s.id <> new.id and not s.status = any (closed)) then
    raise exception 'duplicate key: this job already has an active submission through this vendor' using errcode = 'unique_violation', constraint = 'submissions_active_vendor_uniq';
  end if;
  return new;
end $$;
create trigger submissions_one_active before insert or update on public.submissions
  for each row execute function public.guard_active_submission();

-- ---------- 3. history ----------
alter table public.job_events add column actor_id uuid references auth.users (id) on delete set null;
create index job_events_actor_idx on public.job_events (actor_id);        -- for deleting an account
comment on column public.job_events.actor_id is 'Who did it. Empty: recorded before this column existed, or the account is gone.';
alter table public.job_events drop constraint job_events_kind_check;
-- 'contacted', 'rtr_expiry' and 'interview' are written from 20261230100000 on.
alter table public.job_events add constraint job_events_kind_check check (kind in
  ('stage', 'status', 'resume', 'rate', 'rtr', 'rtr_expiry', 'contacted', 'vendor', 'recruiter', 'follow_up', 'notes', 'override', 'deleted', 'interview'));

create function public.add_job_event(ws uuid, p_job uuid, p_submission uuid, p_kind text, p_old text, p_new text) returns void
language sql security definer set search_path = '' as $$
  insert into public.job_events (workspace_id, job_id, submission_id, kind, old_value, new_value, actor_id)
  values (ws, p_job, p_submission, p_kind, p_old, p_new, auth.uid())
$$;

-- Replaces the one of 20261227000000. Same events for stage, status and resume. Vendor and recruiter are kept by name, as they were then.
-- Deleting a company or a contact empties it in its submissions when the record, and so its name, is already gone.
create or replace function public.log_job_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  if tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      perform public.add_job_event(new.workspace_id, new.id, null, 'stage', null, new.stage);
    elsif new.stage <> old.stage then
      perform public.add_job_event(new.workspace_id, new.id, null, 'stage', old.stage, new.stage);
    end if;
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'status', null, new.status::text);
    if new.duplicate_reason is not null then
      perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'override', null, new.duplicate_reason);
    end if;
    if new.rate is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rate', null, new.rate || ' ' || new.rate_unit); end if;
    if new.rtr <> 'not_requested' then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr', null, new.rtr::text); end if;
    if new.resume_version_id is not null then
      perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'resume', null, new.resume_version_id::text);
    end if;
    return null;
  end if;
  if new.status <> old.status then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'status', old.status::text, new.status::text); end if;
  if new.rtr <> old.rtr then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr', old.rtr::text, new.rtr::text); end if;
  -- "65.00 hourly". A change of the unit alone, without a rate, is no event.
  if (old.rate || ' ' || old.rate_unit) is distinct from (new.rate || ' ' || new.rate_unit) then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rate', old.rate || ' ' || old.rate_unit, new.rate || ' ' || new.rate_unit);
  end if;
  if new.vendor_id is distinct from old.vendor_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'vendor',
      coalesce((select name from public.companies where id = old.vendor_id), case when old.vendor_id is not null then 'a deleted company' end), (select name from public.companies where id = new.vendor_id));
  end if;
  if new.recruiter_id is distinct from old.recruiter_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'recruiter',
      coalesce((select full_name from public.contacts where id = old.recruiter_id), case when old.recruiter_id is not null then 'a deleted contact' end), (select full_name from public.contacts where id = new.recruiter_id));
  end if;
  if new.follow_up_on is distinct from old.follow_up_on then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'follow_up', old.follow_up_on::text, new.follow_up_on::text);
  end if;
  if new.notes is distinct from old.notes then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'notes', null, null); end if;
  if new.resume_version_id is distinct from old.resume_version_id then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'resume', old.resume_version_id::text, new.resume_version_id::text);
  end if;
  return null;
end $$;

-- A removed submission takes its own history with it. One line stays in the history of the job.
create function public.log_submission_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.candidate_id is null and exists (select 1 from public.workspaces where id = old.workspace_id and type = 'personal')
     and exists (select 1 from public.jobs where id = old.job_id) then       -- not while the job itself is being deleted
    perform public.add_job_event(old.workspace_id, old.job_id, null, 'deleted',
      coalesce((select name from public.companies where id = old.vendor_id), 'Direct application'), old.status::text);
  end if;
  return null;
end $$;
create trigger submissions_log_delete after delete on public.submissions for each row execute function public.log_submission_delete();
-- Deleted jobs go where deleted contacts and companies already go.
create trigger jobs_log_delete after delete on public.jobs for each row execute function public.log_crm_delete('job.deleted', 'title');

-- ---------- 4. jobs that look alike ----------
create function public.reference_key(p text) returns text language sql immutable set search_path = '' as $$
  select case when length(k) >= 3 then k end from (select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') as k) x
$$;
-- The share of the words of four letters or more that two texts have in common, 0 to 1. Looks at the first 6,000 characters.
create function public.text_overlap(a text, b text) returns numeric language sql immutable set search_path = '' as $$
  with x as (select distinct w from regexp_split_to_table(lower(left(coalesce(a, ''), 6000)), '[^[:alnum:]]+') w where length(w) > 3),
       y as (select distinct w from regexp_split_to_table(lower(left(coalesce(b, ''), 6000)), '[^[:alnum:]]+') w where length(w) > 3)
  select case when least((select count(*) from x), (select count(*) from y)) < 20 then 0
    else (select count(*) from x join y using (w))::numeric / (select count(*) from (select w from x union select w from y) u) end
$$;
-- A warning, never a block. Runs with the caller's own access. Weights:
--   same link 100 · same reference 60 (25 if both companies are known and differ) · same company 30
--   same title 35, one title contains the other 25 · same description 35 (80% of the words), similar 20 (50%). Shown from 55 on, at most 100.
create function public.match_jobs(p_link text, p_reference text, p_title text, p_company text, p_description text, p_except uuid default null)
returns table (id uuid, title text, company text, status public.job_status, score int, reasons text[])
language sql stable set search_path = '' as $$
  with asked as materialized (
    select public.job_link_key(p_link) as link, public.reference_key(p_reference) as ref, public.title_words(p_title) as words, public.company_key(p_company) as company
  ), first_look as materialized (
    select j.id, j.title, c.name as company, j.status, j.created_at, j.description,
      coalesce(a.link = any (array(select public.job_link_key(l) from unnest(array_append(j.more_links, j.source_url)) l)), false) as same_link,
      coalesce(public.reference_key(j.reference_id) = a.ref, false) as same_ref,
      coalesce(k.company = a.company, false) as same_company,
      coalesce(k.company <> a.company, false) as other_company,
      case when cardinality(a.words) = 0 or cardinality(k.words) = 0 then 0
           when k.words <@ a.words and a.words <@ k.words then 35 when k.words <@ a.words or a.words <@ k.words then 25 else 0 end as title_points
    from public.jobs j left join public.companies c on c.id = j.end_client_id cross join asked a
    cross join lateral (select public.company_key(c.name) as company, public.title_words(j.title) as words) k
    where j.workspace_id = (select public.personal_workspace()) and j.id is distinct from p_except
  ), looked as (
    -- Descriptions are long, so only the 20 most likely jobs are read. The order follows the weights.
    select f.*, case when f.description is null or p_description is null then 0 else public.text_overlap(f.description, p_description) end as overlap
    from (select * from first_look where same_link or same_ref or same_company or title_points > 0
          order by same_link desc, same_ref desc, case when same_company then 30 else 0 end + title_points desc, created_at desc limit 20) f
  ), scored as (
    select l.*, least(100, case when same_link then 100 else 0 end + case when same_ref and other_company then 25 when same_ref then 60 else 0 end
      + case when same_company then 30 else 0 end + title_points + case when overlap >= 0.8 then 35 when overlap >= 0.5 then 20 else 0 end)::int as score
    from looked l
  )
  select s.id, s.title, s.company, s.status, s.score, array_remove(array[
      case when same_link then 'Same link' end, case when same_ref then 'Same reference ID' end, case when same_company then 'Same company' end,
      case title_points when 35 then 'Same title' when 25 then 'Similar title' end,
      case when overlap >= 0.8 then 'Same description' when overlap >= 0.5 then 'Similar description' end], null)
  from scored s where s.score >= 55 order by s.score desc, s.created_at desc limit 5
$$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
revoke all on function public.guard_active_submission(), public.add_job_event(uuid, uuid, uuid, text, text, text), public.log_submission_delete(),
  public.reference_key(text), public.text_overlap(text, text), public.match_jobs(text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.reference_key(text), public.text_overlap(text, text), public.match_jobs(text, text, text, text, text, uuid) to authenticated;
-- ===== 20261230100000_submission_workflow
-- The ten stages, the expiry of a right to represent, more about vendors, a recruiter who changes company, interviews in the history,
-- and a limit for reading links. Run once, after 20261230000000_submission_integrity.sql. One transaction. No record changes.
-- Rewrites public.submissions once for the generated column: moments at today's size.
-- Way back: put the previous version of the app back. Nothing here stops it; the new columns stay unused.

-- ---------- 1. stages ----------
alter table public.submissions
  add column contacted_at timestamptz,
  add column rtr_expires_on date;
comment on column public.submissions.contacted_at is 'When the vendor was first contacted about this job.';
-- Worked out from status, rtr and contacted_at, so that the board, the list and the RTR field never differ. Nobody writes it.
alter table public.submissions add column pipeline_stage text not null generated always as (
  case status
    when 'submitted' then 'submitted' when 'screening' then 'submitted' when 'interviewing' then 'interview' when 'offer' then 'offer'
    when 'accepted' then 'hired' when 'rejected' then 'rejected' when 'withdrawn' then 'withdrawn'
    else case when rtr = 'signed' then 'rtr_signed' when rtr = 'pending' then 'rtr_pending'
              when rtr = 'declined' or contacted_at is not null then 'vendor_contacted' else 'new' end
  end) stored
  check (pipeline_stage in ('new', 'vendor_contacted', 'rtr_pending', 'rtr_signed', 'submitted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'));
create index submissions_stage_idx on public.submissions (workspace_id, pipeline_stage, updated_at desc);
create index activities_submission_idx on public.activities (submission_id) where submission_id is not null;
create index submissions_recruiter_idx on public.submissions (recruiter_id) where recruiter_id is not null;   -- also for deleting a contact

-- ---------- 2. history ----------
alter table public.job_events drop constraint job_events_kind_check;
alter table public.job_events add constraint job_events_kind_check check (kind in
  ('stage', 'status', 'resume', 'rate', 'rtr', 'rtr_expiry', 'contacted', 'sent_on', 'vendor', 'recruiter', 'follow_up', 'notes', 'override', 'deleted', 'interview'));

-- 'sent_on' holds the time as "2026-12-30T15:00:00Z", for a person who corrects the date.
create function public.log_submission_details() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  at_utc constant text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
  sent_before text;
  sent_now constant text := to_char(new.submitted_at at time zone 'UTC', at_utc);
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  if tg_op = 'UPDATE' then sent_before := to_char(old.submitted_at at time zone 'UTC', at_utc); end if;
  if sent_now is distinct from sent_before then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'sent_on', sent_before, sent_now);
  end if;
  if tg_op = 'INSERT' then
    if new.contacted_at is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'contacted', null, 'yes'); end if;
    if new.rtr_expires_on is not null then perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr_expiry', null, new.rtr_expires_on::text); end if;
    return null;
  end if;
  if (new.contacted_at is null) <> (old.contacted_at is null) then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'contacted', case when old.contacted_at is not null then 'yes' end, case when new.contacted_at is not null then 'yes' end);
  end if;
  if new.rtr_expires_on is distinct from old.rtr_expires_on then
    perform public.add_job_event(new.workspace_id, new.job_id, new.id, 'rtr_expiry', old.rtr_expires_on::text, new.rtr_expires_on::text);
  end if;
  return null;
end $$;
create trigger submissions_history_details after insert or update of contacted_at, rtr_expires_on, submitted_at on public.submissions
  for each row execute function public.log_submission_details();

-- As in the other personal tables. Organizations name their workspace themselves.
alter table public.interviews alter column workspace_id set default public.personal_workspace();

-- "scheduled 2026-12-30T15:00:00Z": the state and the time of the interview.
create function public.log_interview() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
  at_utc constant text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  if tg_op = 'UPDATE' and (new.status, new.starts_at) is not distinct from (old.status, old.starts_at) then return null; end if;
  select s.job_id into job from public.submissions s join public.workspaces w on w.id = s.workspace_id and w.type = 'personal' where s.id = new.submission_id;
  if job is null then return null; end if;
  perform public.add_job_event(new.workspace_id, job, new.submission_id, 'interview',
    case when tg_op = 'UPDATE' then old.status || ' ' || to_char(old.starts_at at time zone 'UTC', at_utc) end,
    new.status || ' ' || to_char(new.starts_at at time zone 'UTC', at_utc));
  return null;
end $$;
create trigger interviews_history after insert or update on public.interviews for each row execute function public.log_interview();

-- ---------- 3. vendors and recruiters ----------
alter table public.companies
  add column relationship text check (relationship in ('active', 'preferred', 'paused', 'avoid')),   -- empty: not set
  add column address text check (char_length(address) <= 300),
  add column email text check (char_length(email) <= 254),
  add column phone text check (char_length(phone) <= 40),
  add column archived_at timestamptz;
alter table public.contacts add column archived_at timestamptz;
comment on column public.companies.archived_at is 'Hidden from lists and choices. Its submissions and history stay.';
comment on column public.contacts.archived_at is 'Hidden from lists and choices. Submissions and history stay.';

-- The recruiter of a submission that was sent stays on record, like the submission itself (keep_sent_submission). Personal workspaces only.
-- merge_contacts() moves the submissions first, so it still works, and so does deleting the whole workspace or account.
create function public.keep_sent_recruiter() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces where id = old.workspace_id and type = 'personal') then return old; end if;
  -- Waits for a save at the same moment that sends one of them. The question after it sees the result.
  perform 1 from public.submissions where recruiter_id = old.id order by id for no key update;
  if exists (select 1 from public.submissions where recruiter_id = old.id and submitted_at is not null) then
    raise exception 'This contact is the recruiter of a submission that was sent, so the record stays. Archive this contact instead.';
  end if;
  return old;
end $$;
create trigger contacts_keep_sent before delete on public.contacts for each row execute function public.keep_sent_recruiter();

-- Submissions keep their own vendor. This keeps the other half: where a recruiter worked before. Personal workspaces only.
create function public.note_company_change() returns trigger language plpgsql set search_path = '' as $$
declare before_name text; after_name text;
begin
  if not exists (select 1 from public.workspaces where id = new.workspace_id and type = 'personal') then return null; end if;
  select name into before_name from public.companies where id = old.company_id;
  if before_name is null then return null; end if;                       -- the company itself was deleted
  select name into after_name from public.companies where id = new.company_id;
  insert into public.activities (workspace_id, user_id, kind, summary, contact_id, company_id)
    values (new.workspace_id, auth.uid(), 'note',
      new.full_name || case when after_name is null then ' no longer works at ' || before_name else ' moved from ' || before_name || ' to ' || after_name end || '.',
      new.id, old.company_id);
  return null;
end $$;
create trigger contacts_company_change after update of company_id on public.contacts for each row
  when (old.company_id is not null and new.company_id is distinct from old.company_id) execute function public.note_company_change();

create function public.site_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(lower(btrim(coalesce(p, ''))), '^(https?://)?(www\.)?([^/?#:]*).*$', '\3'), '')
$$;
-- Companies that look like the one described. A warning, never a block. Runs with the caller's own access. A page on a site that many companies
-- share says nothing about being the same company.
create function public.similar_companies(p_name text, p_website text, p_except uuid default null)
returns table (id uuid, name text, kind public.company_kind, archived boolean, reason text)
language sql stable set search_path = '' as $$
  select x.id, x.name, x.kind, x.archived, x.reason from (
    select c.id, c.name, c.kind, c.archived_at is not null as archived, case
        when public.company_key(c.name) = public.company_key(p_name) then 'Same name'
        when public.site_key(c.website) = public.site_key(p_website)
             and public.site_key(p_website) <> all (array['linkedin.com', 'facebook.com', 'instagram.com', 'sites.google.com']) then 'Same website'
        when cardinality(w.a) > 0 and cardinality(w.b) > 0 and (w.a <@ w.b or w.b <@ w.a) then 'Similar name' end as reason
    from public.companies c
    cross join lateral (select array(select unnest(public.title_words(c.name)) except select unnest(array['inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'the', 'group'])) as a,
                               array(select unnest(public.title_words(p_name)) except select unnest(array['inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'the', 'group'])) as b) w
    where c.workspace_id = (select public.personal_workspace()) and c.id is distinct from p_except
  ) x where x.reason is not null order by case x.reason when 'Same name' then 1 when 'Same website' then 2 else 3 end, x.name limit 5
$$;

-- ---------- 4. reading links: a limit per person ----------
-- Only times, never the address of a page. No rights on the table: the function is the only way in.
create table public.link_reads (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index link_reads_user_idx on public.link_reads (user_id, at);
create index link_reads_at_idx on public.link_reads (at);
alter table public.link_reads enable row level security;
revoke all on public.link_reads from public, anon, authenticated;
revoke all on sequence public.link_reads_id_seq from public, anon, authenticated;
create function public.take_link_read() returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('link_reads:' || me::text, 0));
  -- Everyone's, so that no time is kept much longer than a day. Skips what another call is deleting right now.
  delete from public.link_reads where id in (select id from public.link_reads where at < now() - interval '1 day' for update skip locked);
  if (select count(*) from public.link_reads where user_id = me) >= 100
     or (select count(*) from public.link_reads where user_id = me and at > now() - interval '1 hour') >= 20 then return false; end if;
  insert into public.link_reads (user_id) values (me);
  return true;
end $$;

revoke all on function public.log_submission_details(), public.log_interview(), public.note_company_change(), public.keep_sent_recruiter(), public.site_key(text),
  public.similar_companies(text, text, uuid), public.take_link_read() from public, anon, authenticated;
grant execute on function public.site_key(text), public.similar_companies(text, text, uuid), public.take_link_read() to authenticated;

-- ---------- 5. errors on the new page ----------
-- As in 20261226100000_monitoring.sql, with '/app/submissions/[id]'. src/lib/record-error.test.ts compares the list with the pages, so it fails
-- until that page is there.
create or replace function public.record_error(p_place text, p_code text, p_reference text default null) returns void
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
    '/app/profile-facts', '/app/resumes', '/app/resumes/[id]', '/app/resumes/file/[id]', '/app/settings', '/app/submissions/[id]',
    '/app/tasks', '/app/today', '/auth/confirm', '/auth/google/callback', '/auth/google/start', '/auth/signout', '/forgot-password',
    '/invite/[token]', '/login', '/onboarding', '/privacy', '/reset-password', '/signup', '/terms', '/w/[id]', '/w/[id]/candidates',
    '/w/[id]/candidates/[candidateId]', '/w/[id]/companies', '/w/[id]/companies/[companyId]', '/w/[id]/contacts',
    '/w/[id]/contacts/[contactId]', '/w/[id]/contacts/duplicates', '/w/[id]/contacts/import', '/w/[id]/finance',
    '/w/[id]/finance/commissions', '/w/[id]/finance/expenses', '/w/[id]/finance/hours', '/w/[id]/finance/invoices',
    '/w/[id]/finance/invoices/[invoiceId]', '/w/[id]/finance/placements/[placementId]', '/w/[id]/finance/splits', '/w/[id]/interviews',
    '/w/[id]/jobs', '/w/[id]/jobs/[jobId]', '/w/[id]/placements', '/w/[id]/settings', '/w/[id]/submissions',
    '/w/[id]/submissions/[submissionId]', '/w/[id]/tasks', '/w/[id]/team', '/workspaces', '/_not-found', '/proxy'];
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
-- ===== 20261230200000_search_and_views
-- One search over everything, flat lists for filters and sorting, and saved views.
-- Run once, after 20261230100000_submission_workflow.sql. One transaction. No record changes.
-- Way back: put the previous version of the app back, then drop saved_views, the four views and the functions.

-- ---------- 1. flat lists ----------
-- security_invoker: the rows a person sees are decided by the access rules of the tables below, never by the view.
create view public.submission_list with (security_invoker = true) as
  select s.id, s.workspace_id, s.job_id, s.vendor_id, s.recruiter_id, s.status, s.pipeline_stage, s.rate, s.rate_unit, s.rtr, s.rtr_expires_on,
    s.contacted_at, s.submitted_at, s.follow_up_on, s.next_step, s.notes, s.duplicate_of, s.duplicate_reason, s.created_at, s.updated_at,
    j.title as job_title, j.reference_id, j.source_url, j.location, j.work_mode, j.employment_type, j.source, j.status as job_status,
    j.end_client_id, public.site_key(j.source_url) as platform,
    e.name as company_name, v.name as vendor_name, v.relationship as vendor_relationship,
    r.full_name as recruiter_name, r.email as recruiter_email, r.phone as recruiter_phone,
    a.kinds as activity_kinds, greatest(s.updated_at, a.last_at) as last_activity_at,
    -- 1, 2, 3 among all submissions of this job on the same route, closed ones too. Empty in an organization, where each has its own candidate.
    case when s.candidate_id is null then (select count(*)::int from public.submissions n where n.job_id = s.job_id and n.vendor_id is not distinct from s.vendor_id
      and n.candidate_id is null and (n.created_at, n.id) <= (s.created_at, s.id)) end as submission_number
  from public.submissions s
  join public.jobs j on j.id = s.job_id
  left join public.companies e on e.id = j.end_client_id
  left join public.companies v on v.id = s.vendor_id
  left join public.contacts r on r.id = s.recruiter_id
  left join lateral (select array_agg(distinct x.kind::text) as kinds, max(x.occurred_at) as last_at from public.activities x where x.submission_id = s.id) a on true;

create view public.job_list with (security_invoker = true) as
  select j.id, j.workspace_id, j.title, j.reference_id, j.source_url, j.location, j.work_mode, j.employment_type, j.source, j.status, j.stage,
    j.end_client_id, j.posted_on, j.created_at, j.updated_at, public.site_key(j.source_url) as platform, e.name as company_name,
    s.total as submission_count, s.sent as sent_count, j.description
  from public.jobs j
  left join public.companies e on e.id = j.end_client_id
  left join lateral (select count(*)::int as total, count(x.submitted_at)::int as sent from public.submissions x where x.job_id = j.id) s on true;

-- Open: sent or not, and neither hired, rejected nor withdrawn. Last activity: logged on the company or on a submission through it, or a change of
-- such a submission. Empty when there was none.
create view public.company_list with (security_invoker = true) as
  select c.id, c.workspace_id, c.name, c.kind, c.website, c.email, c.phone, c.address, c.location, c.notes, c.relationship, c.archived_at, c.created_at, c.updated_at,
    coalesce(p.total, 0) as recruiter_count, coalesce(s.total, 0) as submission_count, coalesce(s.open, 0) as open_submission_count,
    greatest(a.last_at, s.last_at) as last_activity_at
  from public.companies c
  left join (select company_id, count(*)::int as total from public.contacts where archived_at is null group by company_id) p on p.company_id = c.id
  left join (select x.vendor_id, count(*)::int as total, (count(*) filter (where x.status not in ('accepted', 'rejected', 'withdrawn')))::int as open,
      greatest(max(x.updated_at), max(y.last_at)) as last_at
    from public.submissions x left join (select submission_id, max(occurred_at) as last_at from public.activities group by submission_id) y on y.submission_id = x.id
    group by x.vendor_id) s on s.vendor_id = c.id
  left join (select company_id, max(occurred_at) as last_at from public.activities group by company_id) a on a.company_id = c.id;

-- updated_at does not count as activity: each check of Gmail changes it.
create view public.contact_list with (security_invoker = true) as
  select p.id, p.workspace_id, p.company_id, p.full_name, p.title, p.email, p.phone, p.linkedin_url, p.notes, p.last_contacted_at, p.archived_at, p.created_at, p.updated_at,
    c.name as company_name, c.kind as company_kind, coalesce(s.total, 0) as submission_count, greatest(p.last_contacted_at, a.last_at, s.last_at) as last_activity_at
  from public.contacts p
  left join public.companies c on c.id = p.company_id
  left join (select x.recruiter_id, count(*)::int as total, greatest(max(x.updated_at), max(y.last_at)) as last_at
    from public.submissions x left join (select submission_id, max(occurred_at) as last_at from public.activities group by submission_id) y on y.submission_id = x.id
    group by x.recruiter_id) s on s.recruiter_id = p.id
  left join (select contact_id, max(occurred_at) as last_at from public.activities group by contact_id) a on a.contact_id = p.id;

revoke all on public.submission_list, public.job_list, public.company_list, public.contact_list from public, anon, authenticated;
grant select on public.submission_list, public.job_list, public.company_list, public.contact_list to authenticated;

-- ---------- 2. saved views ----------
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page text not null check (page in ('submissions', 'jobs', 'companies', 'contacts')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  query text not null check (char_length(query) <= 4000),               -- the part of the address after "?": filters, sorting, columns
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index saved_views_name_uniq on public.saved_views (user_id, page, lower(btrim(name)));
create unique index saved_views_one_default on public.saved_views (user_id, page) where is_default;
create trigger saved_views_updated_at before update on public.saved_views for each row execute function public.set_updated_at();
alter table public.saved_views enable row level security;
create policy "own views: select" on public.saved_views for select to authenticated using (user_id = (select auth.uid()));
create policy "own views: insert" on public.saved_views for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own views: update" on public.saved_views for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own views: delete" on public.saved_views for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.saved_views from public, anon, authenticated;
grant select, delete on public.saved_views to authenticated;
grant insert (page, name, query) on public.saved_views to authenticated;
grant update (name, query, is_default) on public.saved_views to authenticated;

-- Two steps, because an index checks row by row. Null: the page has no default any more. Returns whether the view exists.
create function public.set_default_view(p_page text, p_view uuid) returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('saved_views:' || auth.uid()::text, 0));
  update public.saved_views set is_default = false where user_id = auth.uid() and page = p_page and is_default;
  if p_view is null then return true; end if;
  update public.saved_views set is_default = true where user_id = auth.uid() and page = p_page and id = p_view;
  if not found then raise exception 'This view no longer exists.'; end if;
  return true;
end $$;

-- ---------- 3. search over everything ----------
-- Every word must appear somewhere in the record; the first six words and 100 characters count. Letters count as typed, capitals do not. `p_stages`: stages whose label fits the search,
-- worked out by the app. `total` counts the whole group; vendors (kind 'company', stage 'vendor') and other companies are two groups.
-- Runs with the caller's own access. The index on workspace_id finds the person's records; only those are read.
create function public.search_all(p_query text, p_stages text[] default '{}', p_limit int default 5)
returns table (kind text, id uuid, title text, detail text, found_in text, stage text, total int)
language sql stable set search_path = '' as $$
  with q as materialized (
    select ws, words, first, digits from (
      select (select public.personal_workspace()) as ws,
        array(select '%' || regexp_replace(w, '([\\%_])', '\\\1', 'g') || '%' from regexp_split_to_table(btrim(left(p_query, 100)), '\s+') w where w <> '' limit 6) as words,
        regexp_replace(btrim(left(p_query, 100)), '([\\%_])', '\\\1', 'g') || '%' as first,
        -- A phone number: only when nothing but a number was typed.
        case when p_query ~ '^[\s\d().+-]+$' and length(regexp_replace(p_query, '\D', '', 'g')) >= 4 then '%' || regexp_replace(p_query, '\D', '', 'g') || '%' end as digits) x
    where char_length(btrim(p_query)) >= 2 and cardinality(words) > 0
  ), hits as (
    select 'job'::text as kind, j.id, j.title, concat_ws(' · ', c.name, j.reference_id, j.location) as detail,
      case when concat_ws(E'\n', j.title, c.name) ilike all (q.words) then null when j.reference_id ilike all (q.words) then 'Reference ID'
           when j.location ilike all (q.words) then 'Location' when concat_ws(E'\n', j.source_url, array_to_string(j.more_links, E'\n')) ilike all (q.words) then 'Link'
           when j.description ilike all (q.words) then 'Description' else 'Details' end as found_in,
      null::text as stage, j.title ilike q.first as starts, j.updated_at as at
    from q join public.jobs j on j.workspace_id = q.ws left join public.companies c on c.id = j.end_client_id
    where concat_ws(E'\n', j.title, c.name, j.reference_id, j.source_url, array_to_string(j.more_links, E'\n'), j.location, j.description) ilike all (q.words)
    union all
    select 'company', c.id, c.name, concat_ws(' · ', c.location, case when c.archived_at is not null then 'Archived' end),
      case when c.name ilike all (q.words) then null when c.email ilike all (q.words) then 'Email'
           when regexp_replace(c.phone, '\D', '', 'g') like q.digits then 'Phone' else 'Details' end, c.kind::text, c.name ilike q.first, c.updated_at
    from q join public.companies c on c.workspace_id = q.ws
    where concat_ws(E'\n', c.name, c.website, c.email, c.location, c.notes) ilike all (q.words) or regexp_replace(c.phone, '\D', '', 'g') like q.digits
    union all
    select 'contact', p.id, p.full_name, concat_ws(' · ', p.title, c.name, case when p.archived_at is not null then 'Archived' end),
      case when p.full_name ilike all (q.words) then null when p.email ilike all (q.words) then 'Email'
           when regexp_replace(p.phone, '\D', '', 'g') like q.digits then 'Phone' else 'Details' end, null, p.full_name ilike q.first, p.updated_at
    from q join public.contacts p on p.workspace_id = q.ws left join public.companies c on c.id = p.company_id
    where concat_ws(E'\n', p.full_name, p.email, p.title, c.name, p.linkedin_url, p.notes) ilike all (q.words) or regexp_replace(p.phone, '\D', '', 'g') like q.digits
    union all
    select 'submission', s.id, j.title, concat_ws(' · ', coalesce('via ' || v.name, 'Direct application'), e.name, case when s.duplicate_reason is not null then 'Exception' end),
      case when concat_ws(E'\n', j.title, v.name, e.name, r.full_name) ilike all (q.words) then null when s.pipeline_stage = any (p_stages) then 'Stage'
           when s.confirmation_ref ilike all (q.words) then 'Confirmation' when concat_ws(E'\n', s.next_step, s.notes) ilike all (q.words) then 'Notes' else 'Details' end,
      s.pipeline_stage, j.title ilike q.first, s.updated_at
    from q join public.submissions s on s.workspace_id = q.ws join public.jobs j on j.id = s.job_id
      left join public.companies v on v.id = s.vendor_id left join public.companies e on e.id = j.end_client_id left join public.contacts r on r.id = s.recruiter_id
    where concat_ws(E'\n', j.title, v.name, e.name, r.full_name, s.confirmation_ref, s.next_step, s.notes) ilike all (q.words) or s.pipeline_stage = any (p_stages)
  ), ranked as (
    select h.*, count(*) over (partition by h.kind, h.vendor)::int as total,
      row_number() over (partition by h.kind, h.vendor order by h.starts desc nulls last, (h.found_in is null) desc, h.at desc, h.id) as n
    from (select x.*, x.kind = 'company' and x.stage = 'vendor' as vendor from hits x) h
  )
  select r.kind, r.id, r.title, r.detail, r.found_in, r.stage, r.total from ranked r
  where r.n <= least(greatest(p_limit, 1), 50) order by r.kind, r.vendor desc, r.n
$$;

revoke all on function public.set_default_view(text, uuid), public.search_all(text, text[], int) from public, anon, authenticated;
grant execute on function public.set_default_view(text, uuid), public.search_all(text, text[], int) to authenticated;

-- ---------- 4. errors on the new pages ----------
-- As in 20261230100000_submission_workflow.sql, with '/app/jobs/export', '/app/search', '/app/submissions' and '/app/submissions/export'.
-- src/lib/record-error.test.ts compares the list with the pages, so it fails until they are there.
create or replace function public.record_error(p_place text, p_code text, p_reference text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- src/lib/record-error.test.ts compares the first two lists with the code. Anything else is stored as "other" or "unknown", and is
  -- still in the server's log with its name.
  places constant text[] := array['contact export', 'export', 'gmail', 'gmail connect', 'gmail connection save', 'gmail disconnect', 'gmail new contact',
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
-- ===== check, still before anything is saved
do $$ declare bad text; begin
  with expected(n, part, before, after) as (values
    (1, 'tables and views', '6 d8e566e91428', '20 e11bfe5e9393'),
    (2, 'columns', '89 b24bff25b4de', '306 293c308a44ba'),
    (3, 'constraints', '71 fe05a532c915', '172 29a8df8889c8'),
    (4, 'indexes', '39 c39f7f093ada', '81 0c8e8c2dca88'),
    (5, 'view definitions', '0', '4 069611478c15'),
    (6, 'policies', '23 fd28276a2af7', '46 0a014ed423f6'),
    (7, 'triggers', '19 9d5b88d23692', '36 d5a3e033cc29'),
    (8, 'functions', '2 0705128059c3', '28 75c579a1062a'),
    (9, 'rights of signed-in people', '267 0aad2953ec62', '661 5b50277ad400'),
    (10, 'rights of visitors (anon)', '1 c6e2bb4053e0', '1 c6e2bb4053e0')
  ), found as (select part, count(*)::int as items, left(md5(string_agg(item, E'\n' order by item collate "C")), 12) as print from (
  select 'tables and views' as part, c.relname::text as object, format('%s %s %s', c.relname, c.relkind, c.relrowsecurity) as item from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'columns', c.relname, format('%s.%s %s %s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity::text || a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid))
    from pg_class c join pg_attribute a on a.attrelid = c.oid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'constraints', c.relname, format('%s %s %s', c.relname, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and k.contype <> 'n' and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'indexes', c.relname, i.indexdef from pg_indexes i join pg_class c on c.relname = i.tablename where i.schemaname = 'public' and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'view definitions', c.relname, format('%s %s %s', c.relname, c.reloptions, pg_get_viewdef(c.oid)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relkind = 'v' and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'policies', c.relname, format('%s %s %s %s %s %s %s', l.tablename, l.policyname, l.permissive, l.roles, l.cmd, l.qual, l.with_check) from pg_policies l join pg_class c on c.relname = l.tablename where l.schemaname = 'public' and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'triggers', c.relname, format('%s %s', t.tgenabled, pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'functions', p.proname, replace(pg_get_functiondef(p.oid), chr(13), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  union all select 'rights of signed-in people', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', c.oid, a.attnum, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of signed-in people', c.relname, format('%s DELETE', c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege('authenticated', c.oid, 'DELETE') and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of signed-in people', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE') and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  union all select 'rights of visitors (anon)', c.relname, format('%s %s', c.relname, r) from pg_class c, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege('anon', c.oid, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of visitors (anon)', c.relname, format('%s.%s %s', c.relname, a.attname, r) from pg_class c join pg_attribute a on a.attrelid = c.oid, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) r
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped and has_column_privilege('anon', c.oid, a.attnum, r) and c.relname = any (array['activities', 'companies', 'company_list', 'contact_list', 'contacts', 'interview_questions', 'interviews', 'job_events', 'job_list', 'job_scores', 'jobs', 'link_reads', 'profile_facts', 'resume_files', 'resume_versions', 'resumes', 'saved_views', 'search_preferences', 'submission_list', 'submissions']::text[])
  union all select 'rights of visitors (anon)', p.proname, p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE') and p.proname = any (array['add_job_event', 'add_resume_version', 'company_key', 'delete_resume_version', 'guard_active_submission', 'guard_fact', 'job_link_key', 'keep_resume_version', 'keep_sent_recruiter', 'keep_sent_submission', 'known_jobs', 'log_interview', 'log_job_event', 'log_submission_delete', 'log_submission_details', 'match_jobs', 'note_company_change', 'number_resume_version', 'record_error', 'reference_key', 'search_all', 'set_default_view', 'similar_companies', 'similar_jobs', 'site_key', 'take_link_read', 'text_overlap', 'title_words']::text[])
  ) i group by part
  ), compared as (
    select e.*, coalesce(f.items || ' ' || f.print, '0') as now from expected e left join found f using (part))
  select string_agg(part, ', ' order by n) into bad from compared where now <> after;
  if bad is not null then raise exception 'STOPPED, nothing changed. The result is not as expected: %.', bad; end if;
  if current_setting('cosit.kept') <> (select md5(concat((select string_agg(id::text || updated_at::text, ',' order by id) from public.companies), (select string_agg(id::text || updated_at::text, ',' order by id) from public.contacts), (select string_agg(id::text || updated_at::text, ',' order by id) from public.jobs), (select string_agg(id::text || updated_at::text, ',' order by id) from public.submissions), (select string_agg(id::text || updated_at::text, ',' order by id) from public.interviews), (select string_agg(id::text || created_at::text, ',' order by id) from public.activities)))) then raise exception 'STOPPED, nothing changed. Records changed that should not.'; end if;
end $$;
notify pgrst, 'reload schema';
commit;
select case when to_regclass('public.saved_views') is not null then 'APPLIED. Now run submissions_check.sql.' else 'NOT APPLIED, nothing changed.' end as result, (select format('users %s, companies %s, contacts %s, jobs %s, submissions %s, tasks %s, activities %s, interviews %s',
    (select count(*) from auth.users), (select count(*) from public.companies), (select count(*) from public.contacts), (select count(*) from public.jobs),
    (select count(*) from public.submissions), (select count(*) from public.tasks), (select count(*) from public.activities), (select count(*) from public.interviews))) as records;
