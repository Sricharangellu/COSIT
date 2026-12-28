-- Personal job search: more links per job, pay as written, what the person looks for, and finding known jobs for an import.
-- Run once, after 20261227000000_job_search.sql. It is one transaction: if anything fails, nothing changes. No record changes.
begin;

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
commit;
