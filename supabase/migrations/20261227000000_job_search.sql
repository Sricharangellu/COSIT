-- Personal job search: stages before applying, resumes with fixed versions, confirmed facts, scores and history.
-- Run once, after 20261226000000_finance.sql. It is one transaction: if anything fails, nothing changes.
-- No record is deleted. Jobs that already have a submission start at the stage 'approved'.
-- New rule: in a personal workspace too, a submission that was sent cannot be deleted.
begin;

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
commit;
