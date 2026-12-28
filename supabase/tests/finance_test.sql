-- Every calculation, and who can see and change money. Run with scripts/test-db.sh (local Postgres only).
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(who text, scope text default null) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = who || '@test.invalid'), true);
  perform set_config('request.headers', case when scope is null then '' else json_build_object('x-workspace', scope)::text end, true);
  set local role authenticated;
end $$;
create function pg_temp.id_of(who text) returns uuid language sql security definer as
$$ select id from auth.users where email = who || '@test.invalid' $$;
create function pg_temp.refused(sql text, reason text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like '%' || reason || '%' then raise exception 'Wrong refusal for [%]: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'Should have been refused: %', sql;
end $$;
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;
create function pg_temp.v(key text) returns uuid language sql as $$ select v from t where k = key $$;

insert into auth.users (email) select n || '@test.invalid' from unnest(array['ann', 'rita', 'mia', 'fred', 'omar']) n;
select pg_temp.act_as('ann');
insert into t values ('acme', public.create_workspace('organization', 'Acme'));
select pg_temp.act_as('omar');
insert into t values ('other', public.create_workspace('organization', 'Other'));
reset role;
insert into public.workspace_members select pg_temp.v('acme'), pg_temp.id_of(n), r from (values ('rita', 'recruiter'), ('mia', 'member'), ('fred', 'finance')) x(n, r);

-- Placements to bill. Made directly, because recruiting_test.sql covers how they come about.
create function pg_temp.place(key text, person text, how text, client uuid, vendor uuid) returns void language plpgsql as $$
declare w uuid := pg_temp.v('acme'); c uuid; k uuid; j uuid; s uuid; p uuid;
begin
  insert into public.contacts (workspace_id, full_name) values (w, person) returning id into c;
  insert into public.candidates (workspace_id, contact_id, arrangement) values (w, c, how) returning id into k;
  insert into public.jobs (workspace_id, title, end_client_id) values (w, 'Dev', client) returning id into j;
  insert into public.submissions (workspace_id, job_id, candidate_id, vendor_id) values (w, j, k, vendor) returning id into s;
  insert into public.placements (workspace_id, submission_id, candidate_id, arrangement, start_date, end_date) values (w, s, k, how, '2026-01-01', '2026-06-30') returning id into p;
  insert into t values (key, p);
end $$;
alter table public.submissions disable trigger submissions_guard;
with c as (insert into public.companies (workspace_id, name, kind) values (pg_temp.v('acme'), 'Bank', 'client') returning id) insert into t select 'bank', id from c;
with c as (insert into public.companies (workspace_id, name, kind) values (pg_temp.v('acme'), 'Vendor', 'vendor') returning id) insert into t select 'vendor', id from c;
select pg_temp.place('cara', 'Cara', 'c2c', pg_temp.v('bank'), null), pg_temp.place('dan', 'Dan', 'w2', pg_temp.v('bank'), pg_temp.v('vendor')),
  pg_temp.place('dina', 'Dina', 'direct_hire', pg_temp.v('bank'), null), pg_temp.place('nobody', 'Nora', 'w2', null, null);
alter table public.submissions enable trigger submissions_guard;

-- ---- rates
select pg_temp.act_as('fred');
do $$ begin
  assert (select array_agg(person || '>' || coalesce(bill_to_name, '') order by person) from public.finance_placements(pg_temp.v('acme'))) = array['Cara>Bank', 'Dan>Vendor', 'Dina>Bank', 'Nora>'], 'finance sees who is billed for whom';
  assert not exists (select 1 from public.candidates) and not exists (select 1 from public.placements), 'and still no candidate records';
end $$;
insert into t values ('h1', public.add_hours(pg_temp.v('cara'), '2026-01-05', '2026-01-11', 37.33, 2.5, 'Week 1'));
select pg_temp.refused($$select public.approve_entry(pg_temp.v('h1'))$$, 'Set the rates');
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('cara'), '2026-01-01', 8000, 9000, null, null, 0, 0, 0, null)$$, 'above the bill rate');
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('cara'), '2026-01-01', 8000, 7000, 12000, null, 0, 0, 0, null)$$, 'both overtime rates');
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('cara'), '2026-01-01', 8000, 7000, null, null, 0, 0, 1000, null)$$, 'who earns the commission');
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('cara'), '2026-01-01', 8000, 7000, null, null, 0, 0, 1000, pg_temp.id_of('omar'))$$, 'who earns the commission');
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('dina'), '2026-01-01', 8000, 7000, null, null, 0, 0, 0, null)$$, 'one-time fee');
select public.set_placement_terms(pg_temp.v('cara'), '2026-01-01', 8015, 6005, 12023, 9008, 125, 765, 1000, pg_temp.id_of('rita'));

-- ---- hours: 37.33 h and 2.5 h overtime at 80.15 / 60.05 and 120.23 / 90.08, vendor 1.25, burden 7.65%, commission 10% of the difference
select public.approve_entry(pg_temp.v('h1'));
do $$ declare e public.work_entries; begin
  select * into e from public.work_entries where id = pg_temp.v('h1');
  assert e.bill_cents = 299200 + 30058, 'bill ' || e.bill_cents;            -- 2991.99995 and 300.575, each rounded
  assert e.pay_cents = 224167 + 22520, 'pay ' || e.pay_cents;               -- 2241.6665 and 225.20
  assert e.burden_cents = 18872, 'burden ' || e.burden_cents;               -- 246687 x 7.65% = 18871.5555
  assert e.vendor_cents = 4979, 'vendor ' || e.vendor_cents;                -- 39.83 x 125 = 4978.75
  assert e.commission_cents = 8257, 'commission ' || e.commission_cents;    -- (329258 - 246687) x 10% = 8257.1
end $$;
select pg_temp.refused($$select public.approve_entry(pg_temp.v('h1'))$$, 'already approved');
select pg_temp.refused($$select public.add_hours(pg_temp.v('cara'), '2026-01-11', '2026-01-17', 40, 0, null)$$, 'already have hours');
select pg_temp.refused($$select public.add_hours(pg_temp.v('cara'), '2026-01-12', '2026-01-12', 25, 0, null)$$, 'fit in these days');
select pg_temp.refused($$select public.add_hours(pg_temp.v('cara'), '2026-01-12', '2026-01-18', 41, -1, null)$$, 'fit in these days');
select pg_temp.refused($$select public.add_hours(pg_temp.v('cara'), '2025-12-29', '2026-01-04', 40, 0, null)$$, 'outside the placement');
select pg_temp.refused($$select public.add_hours(pg_temp.v('cara'), '2026-06-29', '2026-07-05', 40, 0, null)$$, 'outside the placement');
select pg_temp.refused($$select public.add_hours(pg_temp.v('dina'), '2026-01-12', '2026-01-18', 40, 0, null)$$, 'one-time fee');

-- A new rate never touches approved hours, and a period cannot mix two rates.
select pg_temp.refused($$select public.set_placement_terms(pg_temp.v('cara'), '2026-01-11', 9000, 7000, null, null, 0, 0, 0, null)$$, 'already approved');
select public.set_placement_terms(pg_temp.v('cara'), '2026-01-14', 10000, 7000, null, null, 0, 0, 0, null);
insert into t values ('h2', public.add_hours(pg_temp.v('cara'), '2026-01-12', '2026-01-18', 40, 0, null));
select pg_temp.refused($$select public.approve_entry(pg_temp.v('h2'))$$, 'rates change during this period');
select pg_temp.refused($$select public.void_entry(pg_temp.v('h2'), ' ')$$, 'Enter a reason');
select public.void_entry(pg_temp.v('h2'), 'Split at the new rate');
insert into t values ('h2', public.add_hours(pg_temp.v('cara'), '2026-01-14', '2026-01-18', 30, 0, null)) on conflict (k) do update set v = excluded.v;
select public.approve_entry(pg_temp.v('h2'));
insert into t values ('h3', public.add_hours(pg_temp.v('cara'), '2026-01-19', '2026-01-25', 40, 1, null));
select pg_temp.refused($$select public.approve_entry(pg_temp.v('h3'))$$, 'no overtime rates');
do $$ begin
  assert (select bill_cents = 300000 and pay_cents = 210000 from public.work_entries where id = pg_temp.v('h2')), 'the new rate';
  assert (select bill_cents = 329258 from public.work_entries where id = pg_temp.v('h1')), 'the old hours keep the old rate';
end $$;
select public.set_placement_terms(pg_temp.v('dan'), '2026-01-01', 10000, 6667, null, null, 0, 0, 0, null);
insert into t values ('d1', public.add_hours(pg_temp.v('dan'), '2026-01-05', '2026-01-11', 1, 0, null));
select public.approve_entry(pg_temp.v('d1'));
insert into t values ('fee', public.add_fee(pg_temp.v('dina'), '2026-01-10', 1500000, '15% of salary'));
select pg_temp.refused($$select public.add_fee(pg_temp.v('dina'), '2026-01-10', 100, null)$$, 'already has a fee');
select pg_temp.refused($$select public.add_fee(pg_temp.v('cara'), '2026-01-10', 100, null)$$, 'direct hires');
select public.approve_entry(pg_temp.v('fee'));

-- ---- invoices
select pg_temp.refused($$select public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1'), pg_temp.v('d1')], '2026-01-31', '2026-03-02')$$, 'only bill one company');
select pg_temp.refused($$select public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1'), pg_temp.v('h3')], '2026-01-31', '2026-03-02')$$, 'Choose approved hours');
select pg_temp.refused($$select public.create_invoice(pg_temp.v('acme'), '{}', '2026-01-31', '2026-03-02')$$, 'Choose approved hours');
select pg_temp.refused($$select public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1')], '2026-01-31', '2026-01-30')$$, 'due date');
insert into t values ('i1', public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1'), pg_temp.v('h2')], '2026-01-31', '2026-03-02'));
do $$ begin
  assert (select number = 1 and total_cents = 629258 and bill_to_name = 'Bank' from public.invoices where id = pg_temp.v('i1')), 'total is approved hours x rate';
  assert (select count(*) = 3 and sum(amount_cents) = 629258 from public.invoice_lines where invoice_id = pg_temp.v('i1')), 'and so are its lines';
end $$;
select pg_temp.refused($$select public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1')], '2026-01-31', '2026-03-02')$$, 'not on an invoice yet');
select pg_temp.refused($$select public.void_entry(pg_temp.v('h1'), 'Wrong')$$, 'on an invoice');
select public.void_invoice(pg_temp.v('i1'), 'Wrong date');
insert into t values ('i2', public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1'), pg_temp.v('h2')], '2026-02-01', '2026-03-03'));
insert into t values ('i3', public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('d1')], '2026-02-01', '2026-03-03'));
do $$ begin
  assert (select number from public.invoices where id = pg_temp.v('i2')) = 2, 'a cancelled number is never used again';
  assert (select count(*) from public.invoice_lines where invoice_id = pg_temp.v('i1')) = 3, 'a cancelled invoice keeps its lines';
end $$;

-- ---- a 90/10 split of the margin, counted when the money arrives
select pg_temp.refused($$select public.create_split(pg_temp.v('acme'), 'X', null, 'margin', 'collected', '2026-01-01', null, '{Firm,Partner}', '{9000,900}')$$, 'add up to 99.00 percent');
select pg_temp.refused($$select public.create_split(pg_temp.v('acme'), 'X', null, 'margin', 'collected', '2026-01-01', null, '{Firm,Partner}', '{11000,-1000}')$$, 'every party');
insert into t values ('split', public.create_split(pg_temp.v('acme'), 'Partners', null, 'margin', 'collected', '2026-01-01', null, '{Firm,Partner}', '{9000,1000}'));
select pg_temp.refused($$select public.create_allocation(pg_temp.v('split'), '2026-12-31')$$, 'Approve the agreement');
select public.decide_split(pg_temp.v('split'), 'approve', null);
insert into t values ('split2', public.create_split(pg_temp.v('acme'), 'Again', pg_temp.v('cara'), 'revenue', 'invoiced', '2026-02-01', null, '{Firm}', '{10000}'));
select pg_temp.refused($$select public.decide_split(pg_temp.v('split2'), 'approve', null)$$, 'share the same money twice');
select pg_temp.refused($$select public.create_allocation(pg_temp.v('split'), '2026-12-31')$$, 'nothing new to share');

-- ---- payments. Margin of invoice 2: 329258-246687-18872-4979-8257 = 50463, plus 300000-210000 = 90000, so 140463
select public.record_payment(pg_temp.v('i2'), 200000, '2026-02-10', 'Check 1', '00000000-0000-0000-0000-000000000001');
select public.record_payment(pg_temp.v('i2'), 200000, '2026-02-10', 'Check 1', '00000000-0000-0000-0000-000000000001');
do $$ begin assert (select public.paid_cents(i) = 200000 from public.invoices i where id = pg_temp.v('i2')), 'the same request twice is one payment'; end $$;
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), 429259, '2026-02-10', null, gen_random_uuid())$$, 'more than the $4,292.58');
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), 0, '2026-02-10', null, gen_random_uuid())$$, 'Enter an amount');
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), 100, current_date + 5, null, gen_random_uuid())$$, 'in the future');
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), -200001, '2026-02-10', 'Refund', gen_random_uuid())$$, 'at most the $2,000.00');
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), -100, '2026-02-10', null, gen_random_uuid())$$, 'Enter a reason');
select pg_temp.refused($$select public.void_invoice(pg_temp.v('i2'), 'Wrong')$$, 'has payments');
select pg_temp.refused($$select public.mark_commission(pg_temp.v('h1'), '2026-02-11')$$, 'not paid this invoice in full');
insert into t values ('a1', public.create_allocation(pg_temp.v('split'), '2026-02-28'));
do $$ begin
  assert (select base_cents = 44644 from public.allocations where id = pg_temp.v('a1')), 'part payment, part of the margin';   -- 140463 x 200000 / 629258 = 44644.0...
  assert (select array_agg(amount_cents order by position) from public.allocation_lines where allocation_id = pg_temp.v('a1')) = array[40180, 4464]::bigint[], '90/10 to the cent';
end $$;
select pg_temp.refused($$select public.create_allocation(pg_temp.v('split'), '2026-12-31')$$, 'open draft');
select public.decide_allocation(pg_temp.v('a1'), true, null);
select public.record_payment(pg_temp.v('i2'), 429258, '2026-03-05', null, gen_random_uuid());
insert into t values ('a2', public.create_allocation(pg_temp.v('split'), '2026-03-31'));
do $$ begin
  assert (select base_cents = 140463 - 44644 from public.allocations where id = pg_temp.v('a2')), 'the parts add up to the whole margin';
  assert (select sum(l.amount_cents) = sum(distinct a.base_cents) from public.allocations a join public.allocation_lines l on l.allocation_id = a.id where a.id = pg_temp.v('a2')), 'the shares add up to the base';
end $$;
select pg_temp.refused($$select public.decide_allocation(pg_temp.v('a2'), false, null)$$, 'Enter a reason');
select public.decide_allocation(pg_temp.v('a2'), false, 'Wait for the quarter');
insert into t values ('a2', public.create_allocation(pg_temp.v('split'), '2026-03-31')) on conflict (k) do update set v = excluded.v;
select public.decide_allocation(pg_temp.v('a2'), true, null);
select pg_temp.refused($$select public.decide_split(pg_temp.v('split'), 'end', '2026-02-28')$$, 'already shared');
select public.mark_commission(pg_temp.v('h1'), '2026-03-06');
select pg_temp.refused($$select public.mark_commission(pg_temp.v('h1'), '2026-03-06')$$, 'already marked');
select pg_temp.refused($$select public.record_payment(pg_temp.v('i2'), -100, '2026-03-07', 'Bank error', gen_random_uuid())$$, 'commission');
select public.mark_commission(pg_temp.v('h1'), null);
-- A refund takes the shared money back in the next split.
select public.record_payment(pg_temp.v('i2'), -629258, '2026-03-07', 'Client dispute', gen_random_uuid());
insert into t values ('a3', public.create_allocation(pg_temp.v('split'), '2026-03-31'));
do $$ begin
  assert (select sum(base_cents) = 0 from public.allocations where status <> 'void'), 'a full refund brings the shared total back to zero';
  assert (select array_agg(amount_cents order by position) from public.allocation_lines where allocation_id = pg_temp.v('a3')) = array[-126417, -14046]::bigint[], 'taken back 90/10';
end $$;
select public.decide_allocation(pg_temp.v('a3'), true, null);
select public.void_invoice(pg_temp.v('i2'), 'Client dispute');

-- After a change from "collected" to "invoiced", the same invoice is still shared only once.
select public.decide_split(pg_temp.v('split'), 'end', '2026-03-31');
insert into t values ('split3', public.create_split(pg_temp.v('acme'), 'New terms', null, 'revenue', 'invoiced', '2026-04-01', null, '{A,B,C}', '{3333,3333,3334}'));
select public.decide_split(pg_temp.v('split3'), 'approve', null);
insert into t values ('i4', public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('fee')], '2026-04-02', '2026-05-02'));
select public.record_payment(pg_temp.v('i4'), 500000, '2026-03-30', 'Paid early', gen_random_uuid());
insert into t values ('a4', public.create_allocation(pg_temp.v('split3'), '2026-04-30'));
do $$ begin
  assert (select array_agg(amount_cents order by position) from public.allocation_lines where allocation_id = pg_temp.v('a4')) = array[499950, 499950, 500100]::bigint[], 'three shares';
end $$;
select pg_temp.refused($$select public.create_allocation(pg_temp.v('split'), '2026-03-31')$$, 'nothing new to share');

-- ---- expenses and the report
select public.add_expense(pg_temp.v('acme'), '2026-01-20', 'Software', 'Job board', 9999, '00000000-0000-0000-0000-000000000002');
select public.add_expense(pg_temp.v('acme'), '2026-01-20', 'Software', 'Job board', 9999, '00000000-0000-0000-0000-000000000002');
select public.add_expense(pg_temp.v('acme'), '2026-01-21', 'Travel', null, 5000, gen_random_uuid());
select public.void_expense(id, 'Entered twice') from public.expenses where category = 'Travel';
do $$ declare r record; begin
  select * into r from public.finance_summary(pg_temp.v('acme'), '2026-01-01', '2026-01-31');
  assert r.revenue = 329258 + 300000 + 10000 + 1500000 and r.pay = 246687 + 210000 + 6667 and r.burden = 18872 and r.vendor = 4979 and r.commission = 8257, 'work in January';
  assert r.expenses = 9999 and r.invoiced = 0 and r.collected = 0, 'cancelled entries do not count';
  select * into r from public.finance_summary(pg_temp.v('acme'), '2026-01-01', '2026-12-31');
  assert r.invoiced = 10000 + 1500000 and r.collected = 500000 and r.outstanding = 10000 + 1000000, 'invoiced, collected and open';
end $$;

-- ---- recruiting cannot cut off hours that finance has
select pg_temp.act_as('rita');
select pg_temp.refused($$select public.close_placement(pg_temp.v('cara'), 'cancelled', null, 'Never started')$$, 'Finance has hours');
select pg_temp.refused($$select public.close_placement(pg_temp.v('cara'), 'ended', '2026-01-10', 'Left')$$, 'Finance has hours');
select public.close_placement(pg_temp.v('cara'), 'ended', '2026-01-25', 'Contract ended');

-- ---- everyone else: no numbers at all
do $$ declare who text; tab text; n int; begin
  foreach who in array array['rita', 'mia', 'omar'] loop
    perform pg_temp.act_as(who, case when who = 'omar' then pg_temp.v('acme')::text end);
    foreach tab in array array['placement_terms', 'work_entries', 'invoices', 'invoice_lines', 'payments', 'expenses', 'split_agreements', 'split_shares',
      'allocations', 'allocation_lines', 'allocation_items'] loop
      execute format('select count(*) from public.%I', tab) into n;
      assert n = 0, who || ' must not see ' || tab;
    end loop;
    assert not exists (select 1 from public.finance_placements(pg_temp.v('acme'))), who || ' gets no placement list';
    assert (select revenue + expenses + invoiced + collected + outstanding = 0 from public.finance_summary(pg_temp.v('acme'), '2026-01-01', '2026-12-31')), who || ' gets an empty report';
    perform pg_temp.refused(s, 'do not have access') from unnest(array[
      $q$select public.set_placement_terms(pg_temp.v('cara'), '2026-05-01', 2, 1, null, null, 0, 0, 0, null)$q$,
      $q$select public.add_hours(pg_temp.v('dan'), '2026-02-02', '2026-02-03', 8, 0, null)$q$, $q$select public.add_fee(pg_temp.v('dina'), '2026-02-02', 1, null)$q$,
      $q$select public.approve_entry(pg_temp.v('h3'))$q$, $q$select public.void_entry(pg_temp.v('h1'), 'because')$q$,
      $q$select public.create_invoice(pg_temp.v('acme'), array[pg_temp.v('h1')], '2026-01-31', '2026-03-02')$q$, $q$select public.void_invoice(pg_temp.v('i3'), 'because')$q$,
      $q$select public.record_payment(pg_temp.v('i3'), 1, '2026-02-02', null, gen_random_uuid())$q$, $q$select public.mark_commission(pg_temp.v('h1'), null)$q$,
      $q$select public.add_expense(pg_temp.v('acme'), '2026-02-02', 'x', null, 1, gen_random_uuid())$q$,
      $q$select public.create_split(pg_temp.v('acme'), 'X', null, 'margin', 'collected', '2026-01-01', null, '{Me}', '{10000}')$q$,
      $q$select public.decide_split(pg_temp.v('split2'), 'approve', null)$q$, $q$select public.create_allocation(pg_temp.v('split3'), '2026-12-31')$q$,
      $q$select public.decide_allocation(pg_temp.v('a4'), true, null)$q$, $q$select public.void_expense(gen_random_uuid(), 'because')$q$]) s;
  end loop;
end $$;
-- Finance in one company is nothing in another, and nobody writes the tables directly.
select pg_temp.act_as('omar');
select pg_temp.refused($$select public.create_split(pg_temp.v('other'), 'X', pg_temp.v('cara'), 'margin', 'collected', '2026-01-01', null, '{Me}', '{10000}')$$, 'from the list');
select pg_temp.refused($$select public.create_invoice(pg_temp.v('other'), array[pg_temp.v('h1')], '2026-01-31', '2026-03-02')$$, 'Choose approved hours');
select pg_temp.refused($$select public.add_expense(public.personal_workspace(), '2026-02-02', 'x', null, 1, gen_random_uuid())$$, 'do not have access');
select pg_temp.act_as('ann');
select pg_temp.refused(s, 'permission denied') from unnest(array['update public.work_entries set bill_cents = 1', 'update public.invoices set total_cents = 1', 'delete from public.payments',
  'update public.placement_terms set bill_cents = 1', 'insert into public.expenses (workspace_id) values (null)', 'update public.allocation_lines set amount_cents = 1',
  'select public.require_finance(null)', 'select public.lock_invoice(null)']) s;
do $$ declare a text[]; begin
  select array_agg(distinct action) into a from public.audit_logs where workspace_id = pg_temp.v('acme');
  assert a @> array['finance.rates_set', 'finance.entry_approved', 'finance.entry_cancelled', 'finance.invoice_created', 'finance.invoice_cancelled', 'finance.payment', 'finance.refund',
    'finance.commission_paid', 'finance.commission_reopened', 'finance.expense_added', 'finance.expense_cancelled', 'finance.split_approve', 'finance.split_end',
    'finance.allocation_approved', 'finance.allocation_cancelled'], 'every change is logged: ' || a::text;
end $$;
select set_config('role', 'anon', true);
select pg_temp.refused(s, 'permission denied') from unnest(array['select * from public.invoices', 'select * from public.finance_summary(null, null, null)']) s;
reset role;
delete from auth.users where email in ('fred@test.invalid', 'rita@test.invalid');
do $$ begin assert (select count(*) from public.payments) = 4, 'the books outlive the people'; end $$;
delete from public.workspaces where id = pg_temp.v('acme');
do $$ begin assert not exists (select 1 from public.invoices) and not exists (select 1 from public.allocations), 'a workspace takes its records with it'; end $$;
rollback;
select 'Finance test passed.' as status;
