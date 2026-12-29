-- Resume files: private, checked by the database, and kept once used. Run with scripts/test-db.sh.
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
    if sqlerrm not like '%' || reason || '%' then raise exception 'Wrong refusal for [%]: %', left(sql, 200), sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', left(sql, 200);
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(key text) returns uuid language sql as $$ select v from t where k = key $$;
create function pg_temp.file(content bytea) returns text language sql as $$ select encode(content, 'base64') $$;
insert into auth.users (email) select n || '@test.invalid' from unnest(array['jo', 'kim']) n;

select pg_temp.act_as('jo');
with r as (insert into public.resumes (name, kind) values ('Master', 'master') returning id) insert into t select 'r', id from r;
insert into t values ('v1', public.add_resume_version(pg_temp.v('r'), 'First version', null, 'Text', 'cv.pdf', pg_temp.file('%PDF-1.7 one')));
insert into t values ('v2', public.add_resume_version(pg_temp.v('r'), 'Word file', pg_temp.v('v1'), null, 'cv.docx', pg_temp.file('\x504b0304'::bytea || 'word/document.xml')));
do $$ declare f record; begin
  select v.*, d.data into f from public.resume_versions v join public.resume_files d on d.version_id = v.id where v.id = pg_temp.v('v1');
  assert f.data = '%PDF-1.7 one'::bytea and f.file_size = 12 and f.file_type = 'pdf', 'the file comes back as it was';
  assert f.file_sha256 = encode(sha256('%PDF-1.7 one'::bytea), 'hex'), 'with a fingerprint the database made';
  assert (select file_type from public.resume_versions where id = pg_temp.v('v2')) = 'docx';
end $$;

-- ---------- what is not a resume file ----------
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'A web page', null, null, 'cv.pdf', pg_temp.file('<html>'))$q$, 'Use a PDF or a Word file');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'A plain zip', null, null, 'cv.docx', pg_temp.file('\x504b0304'::bytea || 'other'))$q$, 'Use a PDF or a Word file');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'With macros', null, null, 'cv.docx', pg_temp.file('\x504b0304'::bytea || 'word/document.xml word/vbaProject.bin'))$q$, 'without macros');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'Not base64', null, null, 'cv.pdf', '***')$q$, 'could not be read');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'Empty file', null, null, 'cv.pdf', '')$q$, 'Use a PDF or a Word file');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'No name', null, null, null, pg_temp.file('%PDF-1'))$q$, 'resume_versions_whole_file');
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'Too large', null, null, 'cv.pdf', pg_temp.file('%PDF-'::bytea || convert_to(repeat('x', 1048576), 'utf8')))$q$, 'larger than 1 MB');

-- ---------- nobody goes around the checks ----------
select pg_temp.refused($q$insert into public.resume_versions (resume_id, change_note, content) values (pg_temp.v('r'), 'Direct', 'x')$q$, 'permission denied');
select pg_temp.refused($q$insert into public.resume_files (version_id, workspace_id, data) values (pg_temp.v('v1'), public.personal_workspace(), 'x')$q$, 'permission denied');
select pg_temp.refused($q$update public.resume_files set data = 'x'$q$, 'permission denied');
select pg_temp.refused($q$delete from public.resume_files$q$, 'permission denied');
select pg_temp.refused($q$insert into public.resumes (name, kind, last_number) values ('x', 'role', 50)$q$, 'permission denied');
select pg_temp.refused($q$update public.resumes set last_number = 0$q$, 'permission denied');

-- ---------- deleting a mistake ----------
select pg_temp.refused($q$select public.delete_resume_version(pg_temp.v('v1'))$q$, 'based on this one');
select public.delete_resume_version(pg_temp.v('v2'));
do $$ begin
  assert (select count(*) from public.resume_files) = 1, 'its file is gone too';
  insert into t values ('v3', public.add_resume_version(pg_temp.v('r'), 'After the mistake', p_content => 'x'));
  assert (select number from public.resume_versions where id = pg_temp.v('v3')) = 3, 'a number is never used twice';
end $$;
with j as (insert into public.jobs (user_id, title) values (auth.uid(), 'Dev') returning id),
  s as (insert into public.submissions (user_id, job_id, status, resume_version_id) select auth.uid(), id, 'submitted', pg_temp.v('v1') from j returning id) insert into t select 'sub', id from s;
select pg_temp.refused($q$select public.delete_resume_version(pg_temp.v('v1'))$q$, 'used in an application');
update public.submissions set resume_version_id = pg_temp.v('v3');
select pg_temp.refused($q$select public.delete_resume_version(pg_temp.v('v1'))$q$, 'used in an application');

-- ---------- 20 MB per person ----------
do $$ declare big text := pg_temp.file('%PDF-'::bytea || convert_to(repeat('x', 1048571), 'utf8')); begin
  for i in 1..19 loop perform public.add_resume_version(pg_temp.v('r'), 'Large file', null, null, 'cv.pdf', big); end loop;
  begin
    perform public.add_resume_version(pg_temp.v('r'), 'One too many', null, null, 'cv.pdf', big);
    raise exception 'the limit does not hold';
  exception when others then assert sqlerrm like '%full 20 MB%', sqlerrm; end;
end $$;

-- ---------- Kim and visitors get nothing ----------
select pg_temp.act_as('kim');
do $$ begin assert not exists (select 1 from public.resume_files) and not exists (select 1 from public.resume_versions); end $$;
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('r'), 'Mine now', p_content => 'x')$q$, 'This resume no longer exists');
select pg_temp.refused($q$select public.delete_resume_version(pg_temp.v('v3'))$q$, 'This version no longer exists');
with r as (insert into public.resumes (name, kind) values ('Kim', 'master') returning id) insert into t select 'kim', id from r;
select pg_temp.refused($q$select public.add_resume_version(pg_temp.v('kim'), 'From Jo', pg_temp.v('v1'), 'x')$q$, 'based on no longer exists');
reset role;
set local role anon;
select pg_temp.refused($q$select * from public.resume_files$q$, 'permission denied');
select pg_temp.refused($q$select public.add_resume_version(gen_random_uuid(), 'x', p_content => 'x')$q$, 'permission denied');
select pg_temp.refused($q$select public.delete_resume_version(gen_random_uuid())$q$, 'permission denied');
reset role;
delete from auth.users where email = 'jo@test.invalid';
do $$ begin assert not exists (select 1 from public.resume_files), 'deleting the account deletes its files'; end $$;
rollback;
\echo 'Resume file tests passed'
