-- Row-level security and data-integrity tests. Run with: npm run test:db
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com', '{"full_name":"Alice"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com', '{"full_name":"Bob"}');

-- profile trigger
do $$ begin
  assert (select full_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'Alice', 'profile created on signup';
end $$;

-- ---- act as Alice
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

insert into public.companies (id, name, kind) values
  ('10000000-0000-0000-0000-00000000000a', 'Vendor A', 'vendor'),
  ('10000000-0000-0000-0000-0000000000aa', 'Vendor B', 'vendor'),
  ('10000000-0000-0000-0000-000000000c1a', 'ABC Financial', 'client');
insert into public.contacts (id, company_id, full_name) values
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'John Recruiter');
insert into public.jobs (id, title, end_client_id) values
  ('30000000-0000-0000-0000-00000000000a', 'Power BI Developer', '10000000-0000-0000-0000-000000000c1a');
insert into public.submissions (job_id, vendor_id, recruiter_id, status, rate) values
  ('30000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'submitted', 65),
  ('30000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-0000000000aa', null, 'prospect', 62);
insert into public.activities (kind, summary, contact_id) values ('call', 'Intro call', '20000000-0000-0000-0000-00000000000a');
insert into public.tasks (title, job_id) values ('Follow up with John', '30000000-0000-0000-0000-00000000000a');

do $$ begin
  assert (select count(*) from public.submissions) = 2, 'alice sees her 2 submissions';
  assert (select last_contacted_at from public.contacts where id = '20000000-0000-0000-0000-00000000000a') is not null, 'call log touches contact';
end $$;

-- same vendor cannot submit twice to the same job
do $$ begin
  begin
    insert into public.submissions (job_id, vendor_id) values ('30000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a');
    raise exception 'duplicate vendor submission was allowed';
  exception when unique_violation then null;
  end;
end $$;

-- users cannot change their own plan
do $$ begin
  begin
    update public.profiles set plan = 'premium' where id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'plan self-upgrade was allowed';
  exception when raise_exception then
    if sqlerrm = 'plan self-upgrade was allowed' then raise; end if;
  end;
end $$;

-- ---- act as Bob
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);

do $$ begin
  assert (select count(*) from public.companies) = 0, 'bob cannot see alice companies';
  assert (select count(*) from public.contacts) = 0, 'bob cannot see alice contacts';
  assert (select count(*) from public.jobs) = 0, 'bob cannot see alice jobs';
  assert (select count(*) from public.submissions) = 0, 'bob cannot see alice submissions';
  assert (select count(*) from public.tasks) = 0, 'bob cannot see alice tasks';
  assert (select count(*) from public.activities) = 0, 'bob cannot see alice activities';
  assert (select count(*) from public.profiles) = 1, 'bob sees only his own profile';
end $$;

-- Bob cannot update or delete Alice's rows (silently affects 0 rows)
update public.companies set name = 'hacked' where id = '10000000-0000-0000-0000-00000000000a';
delete from public.jobs where id = '30000000-0000-0000-0000-00000000000a';

-- Bob cannot insert a row owned by Alice
do $$ begin
  begin
    insert into public.companies (user_id, name) values ('00000000-0000-0000-0000-00000000000a', 'Spoof');
    raise exception 'insert as another user was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Bob cannot link his record to Alice's job, company or contact
insert into public.companies (id, name) values ('10000000-0000-0000-0000-00000000000b', 'Bob Vendor');
insert into public.jobs (id, title) values ('30000000-0000-0000-0000-00000000000b', 'Bob Job');
do $$ begin
  begin
    insert into public.submissions (job_id) values ('30000000-0000-0000-0000-00000000000a');
    raise exception 'cross-tenant job link was allowed';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.submissions (job_id, vendor_id) values ('30000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a');
    raise exception 'cross-tenant vendor link was allowed';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.activities (summary, contact_id) values ('x', '20000000-0000-0000-0000-00000000000a');
    raise exception 'cross-tenant contact link was allowed';
  exception when foreign_key_violation then null;
  end;
end $$;

-- ---- anon sees nothing
reset role;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.companies;
    raise exception 'anon could read companies';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---- back to Alice: her data is intact
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  assert (select name from public.companies where id = '10000000-0000-0000-0000-00000000000a') = 'Vendor A', 'alice company untouched';
  assert (select count(*) from public.jobs) = 1, 'alice job not deleted by bob';
end $$;

-- deleting a job cascades its submissions
delete from public.jobs where id = '30000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.submissions) = 0, 'submissions cascade with job';
end $$;

-- ---- Gmail connection: private to its owner, synced emails de-duplicated
insert into public.gmail_connections (user_id, google_email, refresh_token_enc)
  values ('00000000-0000-0000-0000-00000000000a', 'alice@gmail.com', 'v1.x.y.z');
insert into public.gmail_suggestions (email, kind, confidence, full_name) values ('rita@x.test', 'potential', 40, 'Rita');
insert into public.gmail_suggestions (email, kind, exclusion_reason, confidence) values ('no-reply@x.test', 'automated', 'address', 95);
do $$ begin
  begin
    insert into public.gmail_suggestions (email, kind, confidence) values ('bot@x.test', 'automated', 95);
    raise exception 'a program without a reason was allowed';
  exception when check_violation then null;
  end;
  begin
    insert into public.gmail_suggestions (email, kind, confidence, company) values ('sam@x.test', 'recruiter', 95, 'Acme');
    raise exception 'a company without its source was allowed';
  exception when check_violation then null;
  end;
end $$;
insert into public.page_filters (page, period, date_field) values ('contacts', 'preset:this_month', 'last_contacted'), ('gmail_suggestions', 'custom:2026-12-01:2026-12-31', 'last_email');
do $$ declare bad text[]; begin
  foreach bad slice 1 in array array[['contacts', 'last:31', 'created'], ['contacts', 'all or 1=1', 'created'], ['contacts', 'all', 'last_email'], ['gmail_suggestions', 'all', 'created'], ['other', 'all', 'created']] loop
    begin
      insert into public.page_filters (page, period, date_field) values (bad[1], bad[2], bad[3])
        on conflict (user_id, page) do update set period = excluded.period, date_field = excluded.date_field;
      raise exception 'a wrong filter was allowed: %', bad;
    exception when check_violation then null;
    end;
  end loop;
end $$;
insert into public.activities (user_id, kind, summary, external_id)
  values ('00000000-0000-0000-0000-00000000000a', 'email', 'Email from Vendor', 'gmail:abc');
do $$ begin
  begin
    insert into public.activities (user_id, kind, summary, external_id)
      values ('00000000-0000-0000-0000-00000000000a', 'email', 'again', 'gmail:abc');
    raise exception 'duplicate synced email was allowed';
  exception when unique_violation then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  assert (select count(*) from public.gmail_connections) = 0, 'bob cannot see alice gmail connection';
  assert (select count(*) from public.gmail_suggestions) = 0, 'bob cannot see alice gmail suggestions';
  assert (select count(*) from public.page_filters) = 0, 'bob cannot see alice filters';
  begin
    insert into public.page_filters (user_id, page, period, date_field) values ('00000000-0000-0000-0000-00000000000a', 'contacts', 'all', 'created');
    raise exception 'a filter for another user was allowed';
  exception when insufficient_privilege or unique_violation then null;
  end;
  begin
    insert into public.gmail_suggestions (user_id, email, kind, confidence) values ('00000000-0000-0000-0000-00000000000a', 'evil@x.test', 'recruiter', 95);
    raise exception 'a suggestion for another user was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.gmail_connections (user_id, google_email, refresh_token_enc)
      values ('00000000-0000-0000-0000-00000000000a', 'evil@gmail.com', 'v1.a.b.c');
    raise exception 'gmail connection for another user was allowed';
  exception when insufficient_privilege or unique_violation then null;
  end;
end $$;
update public.gmail_connections set google_email = 'evil@gmail.com';
delete from public.gmail_connections;
update public.page_filters set period = 'all';
delete from public.page_filters;
update public.gmail_suggestions set full_name = 'Evil';
delete from public.gmail_suggestions;
-- Bob may use the same Gmail message id; uniqueness is per user.
insert into public.activities (user_id, kind, summary, external_id)
  values ('00000000-0000-0000-0000-00000000000b', 'email', 'Bob email', 'gmail:abc');

reset role;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.gmail_connections;
    raise exception 'anon could read gmail connections';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.gmail_suggestions;
    raise exception 'anon could read gmail suggestions';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$ begin
  assert (select google_email from public.gmail_connections
          where user_id = '00000000-0000-0000-0000-00000000000a') = 'alice@gmail.com', 'alice gmail untouched by bob';
  assert (select string_agg(coalesce(full_name, '-'), ',' order by email) from public.gmail_suggestions) = '-,Rita', 'alice suggestions untouched by bob';
  assert (select string_agg(period, ' ' order by page) from public.page_filters) = 'preset:this_month custom:2026-12-01:2026-12-31', 'alice filters untouched by bob';
  update public.gmail_connections set last_scanned_at = now();
  assert (select count(*) from public.gmail_suggestions) = 2, 'a check keeps the suggestions';
  update public.gmail_connections set google_email = 'other@gmail.com';
  assert (select count(*) from public.gmail_suggestions) = 0, 'another mailbox starts without suggestions';
  insert into public.gmail_suggestions (user_id, email, kind, confidence) values ('00000000-0000-0000-0000-00000000000a', 'rita@x.test', 'unknown', 10);
  delete from public.gmail_connections;
  assert (select count(*) from public.gmail_suggestions) = 0, 'disconnecting deletes the suggestions';
end $$;

-- ---- Every table, also one that a later migration adds
do $$ declare found text; begin
  select string_agg(relname, ', ' order by relname) into found from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity;
  assert found is null, 'tables without row-level security: ' || found;

  -- Without security_invoker, a view shows everyone the records that its owner may see. A materialized view cannot have it.
  select string_agg(relname, ', ' order by relname) into found from pg_class c
    where relnamespace = 'public'::regnamespace and relkind in ('v', 'm')
      and not exists (select 1 from pg_options_to_table(c.reloptions) where option_name = 'security_invoker' and option_value::boolean);
  assert found is null, 'views without security_invoker: ' || found;

  select string_agg(relname, ', ' order by relname) into found from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')
      and (has_table_privilege('anon', oid, 'select, insert, update, delete, truncate, references, trigger')
        or has_any_column_privilege('anon', oid, 'select, insert, update, references'));
  assert found is null, 'signed-out visitors have rights on: ' || found;

  -- Add a function here only when signed-out visitors need it. Trigger functions are left out: Postgres refuses to run them directly.
  select string_agg(oid::regprocedure::text, ', ' order by proname) into found from pg_proc
    where pronamespace = 'public'::regnamespace and prorettype <> 'trigger'::regtype and has_function_privilege('anon', oid, 'execute')
      and oid not in ('public.record_error(text, text, text)'::regprocedure, 'public.health()'::regprocedure, 'public.take_auth_try(text, text, text, text)'::regprocedure);
  assert found is null, 'signed-out visitors may run: ' || found;
  assert has_function_privilege('anon', 'public.record_error(text, text, text)', 'execute')
    and has_function_privilege('anon', 'public.health()', 'execute'), 'signed-out visitors can report errors and ask for health';
end $$;

rollback;
\echo 'ALL RLS TESTS PASSED'
