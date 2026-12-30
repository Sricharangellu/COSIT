-- Invented records as live could hold them before 20261227000000. scripts/release-sql.mjs tries the release scripts on them: every status with
-- every state of the right to represent, empty and extreme values, several people, an account without records, and an organization.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'dana@test.invalid'), ('00000000-0000-0000-0000-0000000000d2', 'dev@test.invalid'), ('00000000-0000-0000-0000-0000000000d3', 'empty@test.invalid');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false) \g /dev/null

insert into public.companies (id, name, kind, website, notes, updated_at) values
  ('10000000-0000-0000-0000-0000000000d1', 'Müller & Söhne "Staffing", Inc.', 'vendor', 'https://www.example.com/a?b=c', repeat('n', 5000), '2025-01-02'),
  ('10000000-0000-0000-0000-0000000000d2', '株式会社テスト', 'client', null, null, '2025-01-02'),
  ('10000000-0000-0000-0000-0000000000d3', 'Vendor', 'vendor', null, null, '2025-01-02'), ('10000000-0000-0000-0000-0000000000d4', 'vendor', 'client', null, null, '2025-01-02');
insert into public.contacts (id, company_id, full_name, email, updated_at) values
  ('20000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'Rita O''Recruiter', 'rita@test.invalid', '2025-01-02'),
  ('20000000-0000-0000-0000-0000000000d2', null, 'Rita O''Recruiter', 'RITA@test.invalid', '2025-01-02'), ('20000000-0000-0000-0000-0000000000d3', null, '😀', null, '2025-01-02');

-- One job for each status and right to represent, with the extremes of rates and dates, and jobs without a submission in every state.
insert into public.jobs (id, title, end_client_id, status, description, source_url, updated_at)
  select ('30000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid, 'Job ' || n, case when n % 2 = 0 then '10000000-0000-0000-0000-0000000000d2'::uuid end,
    (enum_range(null::public.job_status))[1 + n % 3], case when n % 3 = 0 then repeat('word ', 4000) end, case when n % 4 = 0 then 'https://example.com/jobs/' || n || '?utm_source=x#top' end, '2025-01-02'
  from generate_series(1, 40) n;
insert into public.submissions (job_id, vendor_id, recruiter_id, status, rtr, rate, rate_unit, submitted_at, next_step, notes, updated_at)
  select ('30000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid, case when n % 5 > 0 then '10000000-0000-0000-0000-0000000000d1'::uuid end,
    case when n % 3 = 0 then '20000000-0000-0000-0000-0000000000d1'::uuid end, status, rtr,
    (array[null, 0, 0.01, 65.5, 99999999.99])[1 + n % 5], (enum_range(null::public.rate_unit))[1 + n % 2],
    -- A withdrawn one may have been sent or not, and old records can lack the date.
    case when status not in ('prospect', 'withdrawn') and n % 7 > 0 or n % 2 = 0 and status = 'withdrawn' then timestamptz '2025-01-02 23:30-08' + n * interval '1 day' end,
    case when n % 6 = 0 then repeat('s', 300) end, case when n % 6 = 1 then repeat('n', 5000) end, '2025-01-02'
  from (select row_number() over () as n, status, rtr from unnest(enum_range(null::public.submission_status)) status, unnest(enum_range(null::public.rtr_status)) rtr) x;
-- The same job through a second vendor and directly.
insert into public.submissions (job_id, vendor_id, status, updated_at) values
  ('30000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-0000000000d3', 'withdrawn', '2025-01-02'), ('30000000-0000-0000-0001-000000000001', null, 'prospect', '2025-01-02');
insert into public.interviews (workspace_id, user_id, submission_id, starts_at, status, updated_at)
  select workspace_id, user_id, id, timestamptz '2025-02-03 09:00Z', s, '2025-01-02' from public.submissions, unnest(array['scheduled', 'completed', 'cancelled', 'no_show']) s where status = 'interviewing';
insert into public.activities (summary, kind, contact_id, company_id, job_id, submission_id)
  select 'Called', 'call', recruiter_id, vendor_id, job_id, id from public.submissions where recruiter_id is not null;
insert into public.tasks (title, job_id, due_at) select 'Follow up', id, now() from public.jobs;

-- Another person with the same names, and an organization with a candidate.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false) \g /dev/null
insert into public.companies (id, name) values ('10000000-0000-0000-0000-0000000000d9', 'Vendor');
insert into public.jobs (id, title) values ('30000000-0000-0000-0000-0000000000d9', 'Job 1');
insert into public.submissions (job_id, vendor_id, status, submitted_at) values ('30000000-0000-0000-0000-0000000000d9', '10000000-0000-0000-0000-0000000000d9', 'submitted', now());
select public.create_workspace('organization', 'Agency') as org \gset
insert into public.contacts (id, workspace_id, full_name, email) values ('20000000-0000-0000-0000-0000000000d9', :'org', 'Cara', 'cara@test.invalid');
insert into public.candidates (id, workspace_id, contact_id, arrangement) values ('40000000-0000-0000-0000-0000000000d9', :'org', '20000000-0000-0000-0000-0000000000d9', 'w2');
insert into public.jobs (id, workspace_id, title) values ('30000000-0000-0000-0000-0000000000da', :'org', 'Agency job');
insert into public.submissions (workspace_id, job_id, candidate_id) values (:'org', '30000000-0000-0000-0000-0000000000da', '40000000-0000-0000-0000-0000000000d9');
