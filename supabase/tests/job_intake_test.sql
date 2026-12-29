-- Adding jobs to the personal job search: duplicates across links, imports, preferences. Run with scripts/test-db.sh.
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(who text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = who || '@test.invalid'), true);
  perform set_config('request.headers', '{"x-workspace": "personal"}', true);
  set local role authenticated;
end $$;
create function pg_temp.refused(sql text, reason text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like '%' || reason || '%' then raise exception 'Wrong refusal for [%]: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim']) n;
select pg_temp.act_as('jo');
insert into public.companies (user_id, name, kind) values (auth.uid(), 'Example Labs, Inc.', 'employer');
insert into public.jobs (user_id, title, end_client_id, source_url, more_links, employment_type)
  select auth.uid(), 'Senior ML Engineer', id, 'https://a.test/1', array['https://b.test/view?id=7&gh_src=x'], null from public.companies;

do $$ begin
  assert (select employment_type is null from public.jobs), 'an unknown type stays unknown';
  assert (select reason from public.similar_jobs('http://www.b.test/view?id=7', 'x', 'x')) = 'Same link', 'every link of a job is compared';
  assert (select reason from public.similar_jobs('https://a.test/1?lever-source%5B%5D=y', 'x', 'x')) = 'Same link';
  assert not exists (select 1 from public.similar_jobs(null, 'x', 'x')), 'no link is not a shared link';
  -- 1: known link. 2: same title and company, other link. 3: shorter title, so another job. 4: new. 5: the link of 4. 6: the title of 4.
  assert (select jsonb_agg(jsonb_build_array(n, job_id is not null, same_as, same_link) order by n) from public.known_jobs('[
    {"n": 1, "links": ["https://b.test/view?id=7"], "title": "x", "company": "x"},
    {"n": 2, "links": ["https://c.test/2"], "title": "Sr. Machine Learning Engineer", "company": "example labs"},
    {"n": 3, "links": [], "title": "ML Engineer", "company": "Example Labs"},
    {"n": 4, "links": ["https://d.test/4"], "title": "Analyst", "company": "Other"},
    {"n": 5, "links": ["https://d.test/4/"], "title": "y", "company": "y"},
    {"n": 6, "links": [], "title": "Analyst", "company": "Other LLC"}]'))
    = '[[1, true, null, true], [2, true, null, false], [5, false, 4, true], [6, false, 4, false]]', 'known jobs and repeated rows are found';
  assert not exists (select 1 from public.known_jobs('[]'));
end $$;
select pg_temp.refused($q$update public.jobs set more_links = array_fill('x'::text, array[21])$q$, 'more_links');
select pg_temp.refused($q$insert into public.search_preferences (levels) values (array['boss'])$q$, 'levels');
insert into public.search_preferences (levels, years_experience) values (array['senior'], 5.5);
insert into public.profile_facts (kind, title) values ('skill', 'Python'), ('project', 'Same'), ('project', 'Same');
select pg_temp.refused($q$insert into public.profile_facts (kind, title) values ('skill', ' python')$q$, 'profile_facts_one_skill');

select pg_temp.act_as('kim');
insert into public.profile_facts (kind, title) values ('skill', 'Python');
do $$ begin
  assert not exists (select 1 from public.known_jobs('[{"n": 1, "links": ["https://a.test/1"], "title": "Senior ML Engineer", "company": "Example Labs"}]')), 'kim does not learn of a job';
end $$;
reset role;
set local role anon;
select pg_temp.refused($q$select * from public.known_jobs('[]')$q$, 'permission denied');
reset role;
rollback;
\echo 'Job intake tests passed'
