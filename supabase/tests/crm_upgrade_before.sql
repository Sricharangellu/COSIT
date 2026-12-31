-- Records as the app stored them before workspaces. crm_upgrade_after.sql checks them after the migration.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'eve@test.invalid'), ('00000000-0000-0000-0000-0000000000e2', 'ed@test.invalid');
insert into public.workspaces (id, type, name, created_by)
  values ('90000000-0000-0000-0000-0000000000e2', 'personal', 'Ed made this one', '00000000-0000-0000-0000-0000000000e2');
insert into public.workspace_members values ('90000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e2', 'owner');
insert into public.companies (id, user_id, name, updated_at) values
  ('10000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1', 'Vendor', '2026-01-02'),
  ('10000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e2', 'Vendor', '2026-01-02');
insert into public.contacts (id, user_id, company_id, full_name) values
  ('20000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e1', 'Rick');
insert into public.jobs (id, user_id, title) values ('30000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e1', 'Dev');
insert into public.submissions (user_id, job_id, vendor_id, recruiter_id, rate, updated_at) values ('00000000-0000-0000-0000-0000000000e1',
  '30000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 65.50, '2026-01-02');
insert into public.tasks (user_id, title, contact_id) values ('00000000-0000-0000-0000-0000000000e1', 'Call', '20000000-0000-0000-0000-0000000000e1');
insert into public.activities (user_id, summary, contact_id) values ('00000000-0000-0000-0000-0000000000e1', 'Note', '20000000-0000-0000-0000-0000000000e1');
-- The live database has this rule from pull request 9, which was applied by hand and is not one of the migrations here.
create unique index contacts_user_email_uniq on public.contacts (user_id, lower(email)) where email is not null;
