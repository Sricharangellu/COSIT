-- Finance for organizations: rates, hours and fees, invoices, payments, commissions, expenses and revenue splits.
-- Run once, after 20261225000000_recruiting.sql. It is one transaction: if anything fails, nothing changes.
-- Adds tables and functions. No existing record is changed or deleted.
--
-- Amounts are whole cents (bigint) and percentages are hundredths of a percent (765 = 7.65%). Nothing is a float.
-- Browsers can only READ these tables, and only with the finance.read permission. Every change goes through a function
-- below. Amounts are fixed when hours are approved, so a later rate never rewrites the past. A mistake is cancelled with
-- a reason and entered again; nothing is overwritten or deleted.
begin;

-- ---------- 1. tables ----------
create table public.placement_terms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  placement_id uuid not null,
  effective_from date not null,
  bill_cents bigint not null check (bill_cents between 1 and 10000000),            -- per hour
  pay_cents bigint not null check (pay_cents between 0 and 10000000),
  ot_bill_cents bigint check (ot_bill_cents between 1 and 10000000),               -- empty: no overtime
  ot_pay_cents bigint check (ot_pay_cents between 0 and 10000000),
  vendor_cents bigint not null default 0 check (vendor_cents between 0 and 10000000),
  burden_bp int not null default 0 check (burden_bp between 0 and 10000),          -- of pay: payroll tax, insurance
  commission_bp int not null default 0 check (commission_bp between 0 and 10000),  -- of bill minus pay
  commission_to uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (placement_id, effective_from),
  check (pay_cents <= bill_cents),
  check ((ot_bill_cents is null) = (ot_pay_cents is null) and ot_pay_cents <= ot_bill_cents),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  number int not null,
  bill_to uuid not null,
  bill_to_name text not null,                                                      -- as it was on the day
  issued_on date not null,
  due_on date not null,
  total_cents bigint not null check (total_cents > 0),
  status text not null default 'open' check (status in ('open', 'void')),
  void_reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, number),
  check (due_on >= issued_on),
  foreign key (bill_to, workspace_id) references public.companies (id, workspace_id)
);

-- Hours worked in a period, or a one-time fee. The *_cents columns are filled in when it is approved.
create table public.work_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  placement_id uuid not null,
  kind text not null check (kind in ('hours', 'fee')),
  period_start date not null,
  period_end date not null,
  hours numeric(6, 2) not null default 0 check (hours >= 0),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  fee_cents bigint check (fee_cents between 1 and 100000000),
  note text check (char_length(note) <= 500),
  status text not null default 'entered' check (status in ('entered', 'approved', 'void')),
  void_reason text,
  term_id uuid references public.placement_terms (id),
  bill_cents bigint, pay_cents bigint, burden_cents bigint, vendor_cents bigint, commission_cents bigint,
  commission_to uuid references auth.users (id) on delete set null,
  commission_paid_on date,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  invoice_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (period_end >= period_start),
  check ((kind = 'fee') = (fee_cents is not null)),
  check (status <> 'approved' or num_nonnulls(bill_cents, pay_cents, burden_cents, vendor_cents, commission_cents) = 5),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id)
);
create index work_entries_workspace_idx on public.work_entries (workspace_id, status, period_end desc);
create index work_entries_placement_idx on public.work_entries (placement_id, period_start);
create index work_entries_invoice_idx on public.work_entries (invoice_id);

create table public.invoice_lines (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  entry_id uuid not null,
  description text not null,
  hours numeric(6, 2),
  rate_cents bigint,
  amount_cents bigint not null,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id),
  foreign key (entry_id, workspace_id) references public.work_entries (id, workspace_id)
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents <> 0),                          -- negative: refund or correction
  received_on date not null,
  note text check (char_length(note) <= 500),
  request_key uuid not null,                                                       -- the same request twice saves once
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, request_key),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id)
);
create index payments_invoice_idx on public.payments (invoice_id, seq);
create index payments_workspace_idx on public.payments (workspace_id, received_on);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  spent_on date not null,
  category text not null check (char_length(category) between 1 and 60),
  description text check (char_length(description) <= 300),
  amount_cents bigint not null check (amount_cents between 1 and 10000000000),
  request_key uuid not null,
  voided_at timestamptz,
  void_reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, request_key)
);
create index expenses_workspace_idx on public.expenses (workspace_id, spent_on desc);

-- Who shares what, for example 90/10. Approved agreements never change: end one and add another.
create table public.split_agreements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  placement_id uuid,                                                               -- empty: every placement
  basis text not null check (basis in ('revenue', 'margin')),
  counted_on text not null check (counted_on in ('invoiced', 'collected')),
  effective_from date not null,
  effective_to date,
  status text not null default 'draft' check (status in ('draft', 'approved', 'ended', 'discarded')),
  notes text check (char_length(notes) <= 2000),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (effective_to >= effective_from),
  foreign key (placement_id, workspace_id) references public.placements (id, workspace_id)
);
create table public.split_shares (
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  share_bp int not null check (share_bp between 1 and 10000),
  primary key (agreement_id, position),
  foreign key (agreement_id, workspace_id) references public.split_agreements (id, workspace_id) on delete cascade
);
create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null,
  through date not null,
  base_cents bigint not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'void')),
  void_reason text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (agreement_id, workspace_id) references public.split_agreements (id, workspace_id)
);
create index allocations_agreement_idx on public.allocations (agreement_id);
create table public.allocation_lines (
  allocation_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position int not null,
  name text not null,
  share_bp int not null,
  amount_cents bigint not null,
  primary key (allocation_id, position),
  foreign key (allocation_id, workspace_id) references public.allocations (id, workspace_id)
);
-- Which invoice or payment an allocation covers, so that no money is shared twice.
create table public.allocation_items (
  id bigint generated always as identity primary key,
  allocation_id uuid not null,
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  payment_id uuid,
  base_cents bigint not null,
  live boolean not null default true,
  foreign key (allocation_id, workspace_id) references public.allocations (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id),
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id)
);
create unique index allocation_items_once on public.allocation_items (agreement_id, invoice_id, payment_id) nulls not distinct where live;

do $$ declare t text; begin
  foreach t in array array['placement_terms', 'invoices', 'work_entries', 'invoice_lines', 'payments', 'expenses', 'split_agreements',
    'split_shares', 'allocations', 'allocation_lines', 'allocation_items'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants every new table to anon and authenticated, so take that away first.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "workspace: select" on public.%I for select to authenticated using (workspace_id in (select public.workspaces_with(''finance.read'')))', t);
  end loop;
end $$;

-- ---------- 2. helpers ----------
-- Messages raised with errcode P0001 (the default) are written for the person using the app.
create function public.require_finance(ws uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  -- The same answer for "does not exist" and "not yours", so ids cannot be probed.
  if ws is null or ws not in (select public.workspaces_with('finance.write'))
     or not exists (select 1 from public.workspaces where id = ws and type = 'organization') then
    raise exception 'You do not have access to do this.';
  end if;
end $$;
create function public.require_reason(p_reason text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'Enter a reason of 3 to 500 characters.'; end if;
  return btrim(p_reason);
end $$;
create function public.usd(cents bigint) returns text language sql immutable set search_path = '' as
$$ select case when cents < 0 then '-' else '' end || '$' || trim(to_char(abs(cents) / 100.0, 'FM999,999,999,990.00')) $$;

-- What finance may know about a placement: who, where, when and who is billed. No checks, notes or documents.
create function public.finance_placements(ws uuid)
returns table (id uuid, person text, job text, client text, bill_to uuid, bill_to_name text, arrangement text, start_date date, end_date date, status text)
language sql stable security definer set search_path = '' as $$
  select p.id, c.full_name, j.title, cl.name, b.id, b.name, p.arrangement, p.start_date, p.end_date, p.status
  from public.placements p
  join public.submissions s on s.id = p.submission_id
  join public.jobs j on j.id = s.job_id
  join public.candidates k on k.id = p.candidate_id
  join public.contacts c on c.id = k.contact_id
  left join public.companies cl on cl.id = j.end_client_id
  left join public.companies b on b.id = coalesce(s.vendor_id, j.end_client_id)   -- a vendor in between is the one who pays
  where p.workspace_id = ws and ws in (select public.workspaces_with('finance.read'))
  order by p.status = 'active' desc, p.start_date desc
$$;

-- ---------- 3. rates, hours and fees ----------
create function public.lock_placement(p_id uuid) returns public.placements language plpgsql security definer set search_path = '' as $$
declare p public.placements;
begin
  select * into p from public.placements where id = p_id for update;
  perform public.require_finance(p.workspace_id);
  return p;
end $$;

create function public.set_placement_terms(p_placement uuid, p_from date, p_bill bigint, p_pay bigint, p_ot_bill bigint, p_ot_pay bigint,
  p_vendor bigint, p_burden_bp int, p_commission_bp int, p_commission_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); last_day date;
begin
  if p.arrangement = 'direct_hire' then raise exception 'The client pays a direct hire. Add a one-time fee instead.'; end if;
  if p_from is null or p_bill is null or p_pay is null then raise exception 'Enter the start date, bill rate and pay rate.'; end if;
  if p_pay > p_bill then raise exception 'The pay rate is above the bill rate.'; end if;
  if (p_ot_bill is null) <> (p_ot_pay is null) then raise exception 'Enter both overtime rates, or neither.'; end if;
  if p_ot_pay > p_ot_bill then raise exception 'The overtime pay rate is above the overtime bill rate.'; end if;
  if coalesce(p_commission_bp, 0) > 0 and not exists (select 1 from public.workspace_members where workspace_id = p.workspace_id and user_id = p_commission_to) then
    raise exception 'Choose who earns the commission.';
  end if;
  select max(period_end) into last_day from public.work_entries where placement_id = p.id and status = 'approved' and kind = 'hours';
  if p_from <= last_day then
    raise exception 'Hours up to % are already approved. New rates must start after that day.', to_char(last_day, 'FMMon FMDD, YYYY');
  end if;
  insert into public.placement_terms (workspace_id, placement_id, effective_from, bill_cents, pay_cents, ot_bill_cents, ot_pay_cents, vendor_cents, burden_bp, commission_bp, commission_to, created_by)
  values (p.workspace_id, p.id, p_from, p_bill, p_pay, p_ot_bill, p_ot_pay, coalesce(p_vendor, 0), coalesce(p_burden_bp, 0), coalesce(p_commission_bp, 0),
    case when p_commission_bp > 0 then p_commission_to end, auth.uid())
  -- Same first day and nothing approved since: this corrects a typing mistake.
  on conflict (placement_id, effective_from) do update set bill_cents = excluded.bill_cents, pay_cents = excluded.pay_cents,
    ot_bill_cents = excluded.ot_bill_cents, ot_pay_cents = excluded.ot_pay_cents, vendor_cents = excluded.vendor_cents, burden_bp = excluded.burden_bp,
    commission_bp = excluded.commission_bp, commission_to = excluded.commission_to, created_by = excluded.created_by, created_at = now();
  perform public.write_audit(p.workspace_id, 'finance.rates_set', public.placement_label(p.id)
    || jsonb_build_object('from', p_from, 'bill', public.usd(p_bill), 'pay', public.usd(p_pay)));
end $$;

create function public.placement_label(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.submission_label(s) from public.placements p join public.submissions s on s.id = p.submission_id where p.id = p_id
$$;

create function public.add_hours(p_placement uuid, p_start date, p_end date, p_hours numeric, p_ot numeric, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); days int := p_end - p_start + 1; eid uuid; total numeric := coalesce(p_hours, 0) + coalesce(p_ot, 0);
begin
  if p.arrangement = 'direct_hire' then raise exception 'The client pays a direct hire. Add a one-time fee instead.'; end if;
  if p.status = 'cancelled' then raise exception 'This placement never started.'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Enter the first and last day of the period.'; end if;
  if days > 31 then raise exception 'Enter at most one month at a time.'; end if;
  if p_start < p.start_date or p_end > p.end_date then raise exception 'These days are outside the placement.'; end if;
  if coalesce(p_hours, 0) < 0 or coalesce(p_ot, 0) < 0 or total <= 0 or total > days * 24 then raise exception 'Enter hours that fit in these days.'; end if;
  if exists (select 1 from public.work_entries where placement_id = p.id and kind = 'hours' and status <> 'void' and period_start <= p_end and period_end >= p_start) then
    raise exception 'Some of these days already have hours. Cancel that entry first if it is wrong.';
  end if;
  insert into public.work_entries (workspace_id, placement_id, kind, period_start, period_end, hours, ot_hours, note, created_by)
  values (p.workspace_id, p.id, 'hours', p_start, p_end, coalesce(p_hours, 0), coalesce(p_ot, 0), nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into eid;
  return eid;
end $$;

create function public.add_fee(p_placement uuid, p_day date, p_amount bigint, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.placements := public.lock_placement(p_placement); eid uuid;
begin
  if p.arrangement <> 'direct_hire' then raise exception 'Fees are for direct hires. Enter hours for this placement.'; end if;
  if p.status = 'cancelled' then raise exception 'This placement never started.'; end if;
  if p_day is null or p_amount is null or p_amount <= 0 then raise exception 'Enter the day and the amount of the fee.'; end if;
  if exists (select 1 from public.work_entries where placement_id = p.id and kind = 'fee' and status <> 'void') then
    raise exception 'This placement already has a fee. Cancel it first if it is wrong.';
  end if;
  insert into public.work_entries (workspace_id, placement_id, kind, period_start, period_end, fee_cents, note, created_by)
  values (p.workspace_id, p.id, 'fee', p_day, p_day, p_amount, nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into eid;
  return eid;
end $$;

create function public.lock_entry(p_id uuid) returns public.work_entries language plpgsql security definer set search_path = '' as $$
declare e public.work_entries;
begin
  select * into e from public.work_entries where id = p_id;
  perform public.require_finance(e.workspace_id);
  perform 1 from public.placements where id = e.placement_id for update;   -- the same lock as new rates and new hours
  select * into e from public.work_entries where id = p_id for update;
  return e;
end $$;

-- Fixes the amounts. Every amount is rounded to the cent once, here.
create function public.approve_entry(p_entry uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); t public.placement_terms; bill bigint; pay bigint;
begin
  if e.status <> 'entered' then raise exception 'This entry is already approved or cancelled.'; end if;
  if e.period_end > current_date + 1 then raise exception 'This period has not ended yet.'; end if;
  if e.kind = 'fee' then
    update public.work_entries set status = 'approved', bill_cents = e.fee_cents, pay_cents = 0, burden_cents = 0, vendor_cents = 0, commission_cents = 0,
      approved_by = auth.uid(), approved_at = now() where id = e.id;
    bill := e.fee_cents;
  else
    select * into t from public.placement_terms where placement_id = e.placement_id and effective_from <= e.period_start order by effective_from desc limit 1;
    if t.id is null then raise exception 'Set the rates of this placement first, starting on or before the first day of these hours.'; end if;
    if exists (select 1 from public.placement_terms where placement_id = e.placement_id and effective_from > e.period_start and effective_from <= e.period_end) then
      raise exception 'The rates change during this period. Cancel it and enter the days before and after the change separately.';
    end if;
    if e.ot_hours > 0 and t.ot_bill_cents is null then raise exception 'This placement has no overtime rates.'; end if;
    bill := round(e.hours * t.bill_cents) + round(e.ot_hours * coalesce(t.ot_bill_cents, 0));
    pay := round(e.hours * t.pay_cents) + round(e.ot_hours * coalesce(t.ot_pay_cents, 0));
    update public.work_entries set status = 'approved', term_id = t.id, bill_cents = bill, pay_cents = pay,
      burden_cents = round(pay * t.burden_bp / 10000.0), vendor_cents = round((e.hours + e.ot_hours) * t.vendor_cents),
      commission_cents = round((bill - pay) * t.commission_bp / 10000.0), commission_to = t.commission_to,
      approved_by = auth.uid(), approved_at = now() where id = e.id;
  end if;
  perform public.write_audit(e.workspace_id, 'finance.entry_approved', public.placement_label(e.placement_id)
    || jsonb_build_object('until', e.period_end, 'amount', public.usd(bill)));
end $$;

create function public.void_entry(p_entry uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); r text := public.require_reason(p_reason);
begin
  if e.status = 'void' then raise exception 'This entry is already cancelled.'; end if;
  if e.invoice_id is not null then raise exception 'These hours are on an invoice. Cancel the invoice first.'; end if;
  if e.commission_paid_on is not null then raise exception 'The commission for these hours is marked as paid. Undo that first.'; end if;
  update public.work_entries set status = 'void', void_reason = r where id = e.id;
  perform public.write_audit(e.workspace_id, 'finance.entry_cancelled', public.placement_label(e.placement_id) || jsonb_build_object('until', e.period_end, 'reason', r));
end $$;

-- A placement cannot be shortened or cancelled past hours that are already entered.
create function public.keep_worked_days() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.work_entries where placement_id = new.id and status <> 'void' and (new.status = 'cancelled' or (kind = 'hours' and period_end > new.end_date))) then
    raise exception 'Finance has hours or a fee for this placement after that date.';
  end if;
  return new;
end $$;
create trigger placements_keep_worked_days before update of status, end_date on public.placements for each row execute function public.keep_worked_days();

-- ---------- 4. invoices and payments ----------
create function public.create_invoice(ws uuid, p_entries uuid[], p_issued date, p_due date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv uuid; n int; company uuid; company_name text; payers int; found_entries int; total bigint;
begin
  perform public.require_finance(ws);
  if p_issued is null or p_due is null or p_due < p_issued then raise exception 'Enter the invoice date and a due date that is not earlier.'; end if;
  perform 1 from public.workspaces where id = ws for update;   -- one invoice at a time, so numbers have no gaps or repeats
  perform 1 from public.work_entries where id = any (p_entries) and workspace_id = ws order by id for update;
  select count(*), sum(bill_cents) into found_entries, total from public.work_entries
    where id = any (p_entries) and workspace_id = ws and status = 'approved' and invoice_id is null;
  if coalesce(cardinality(p_entries), 0) = 0 or found_entries <> (select count(distinct x) from unnest(p_entries) x) then
    raise exception 'Choose approved hours or fees that are not on an invoice yet. Refresh the page if someone else just invoiced them.';
  end if;
  select count(distinct coalesce(s.vendor_id, j.end_client_id)), min(coalesce(s.vendor_id, j.end_client_id)::text)::uuid
    into payers, company
  from public.work_entries e join public.placements p on p.id = e.placement_id join public.submissions s on s.id = p.submission_id join public.jobs j on j.id = s.job_id
  where e.id = any (p_entries);
  if payers > 1 then raise exception 'One invoice can only bill one company.'; end if;
  if company is null then raise exception 'There is no company to bill. Add a client to the job first.'; end if;
  select name into company_name from public.companies where id = company;
  select coalesce(max(number), 0) + 1 into n from public.invoices where workspace_id = ws;
  insert into public.invoices (workspace_id, number, bill_to, bill_to_name, issued_on, due_on, total_cents, created_by)
  values (ws, n, company, company_name, p_issued, p_due, total, auth.uid()) returning id into inv;
  insert into public.invoice_lines (workspace_id, invoice_id, entry_id, description, hours, rate_cents, amount_cents)
  select ws, inv, e.id, l.what || ', ' || (public.placement_label(e.placement_id) ->> 'name') || ', ' || (public.placement_label(e.placement_id) ->> 'job')
      || case when e.kind = 'hours' then ', ' || to_char(e.period_start, 'FMMon FMDD') || ' to ' || to_char(e.period_end, 'FMMon FMDD, YYYY') else '' end,
    l.h, l.rate, l.amount
  from public.work_entries e left join public.placement_terms t on t.id = e.term_id
  cross join lateral (values ('Hours', e.hours, t.bill_cents, round(e.hours * t.bill_cents)::bigint, e.kind = 'hours' and e.hours > 0),
    ('Overtime', e.ot_hours, t.ot_bill_cents, round(e.ot_hours * t.ot_bill_cents)::bigint, e.ot_hours > 0),
    ('Placement fee', null, null, e.fee_cents, e.kind = 'fee')) l(what, h, rate, amount, used)
  where e.id = any (p_entries) and l.used order by e.period_start, e.id;
  if (select sum(amount_cents) from public.invoice_lines where invoice_id = inv) <> total then raise exception 'The invoice lines do not add up. Nothing was saved.'; end if;
  update public.work_entries set invoice_id = inv where id = any (p_entries);
  perform public.write_audit(ws, 'finance.invoice_created', jsonb_build_object('number', n, 'company', company_name, 'amount', public.usd(total)));
  return inv;
end $$;

create function public.lock_invoice(p_id uuid) returns public.invoices language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id for update;
  perform public.require_finance(i.workspace_id);
  return i;
end $$;
create function public.paid_cents(i public.invoices) returns bigint language sql stable set search_path = '' as
$$ select coalesce(sum(amount_cents), 0)::bigint from public.payments where invoice_id = i.id $$;

create function public.void_invoice(p_invoice uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices := public.lock_invoice(p_invoice); r text := public.require_reason(p_reason);
begin
  if i.status = 'void' then raise exception 'This invoice is already cancelled.'; end if;
  if public.paid_cents(i) <> 0 then raise exception 'This invoice has payments. Record a refund for them first.'; end if;
  if exists (select 1 from public.allocation_items where invoice_id = i.id and payment_id is null and live) then
    raise exception 'This invoice is part of a revenue split. Cancel that split first.';
  end if;
  if exists (select 1 from public.work_entries where invoice_id = i.id and commission_paid_on is not null) then
    raise exception 'A commission for this invoice is marked as paid. Undo that first.';
  end if;
  update public.invoices set status = 'void', void_reason = r where id = i.id;
  update public.work_entries set invoice_id = null where invoice_id = i.id;   -- free to go on a new invoice
  perform public.write_audit(i.workspace_id, 'finance.invoice_cancelled', jsonb_build_object('number', i.number, 'reason', r));
end $$;

create function public.record_payment(p_invoice uuid, p_amount bigint, p_received date, p_note text, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices := public.lock_invoice(p_invoice); paid bigint := public.paid_cents(i);
begin
  if p_key is null then raise exception 'Refresh the page and try again.'; end if;
  if exists (select 1 from public.payments where workspace_id = i.workspace_id and request_key = p_key) then return; end if;   -- sent twice
  if i.status = 'void' then raise exception 'This invoice is cancelled.'; end if;
  if coalesce(p_amount, 0) = 0 then raise exception 'Enter an amount.'; end if;
  if p_received is null or p_received > current_date + 1 then raise exception 'Enter the day of the payment. It cannot be in the future.'; end if;
  if paid + p_amount > i.total_cents then raise exception 'That is more than the % still open on this invoice.', public.usd(i.total_cents - paid); end if;
  if p_amount < 0 then
    if paid + p_amount < 0 then raise exception 'You can refund at most the % that was paid.', public.usd(paid); end if;
    perform public.require_reason(p_note);
    if exists (select 1 from public.work_entries where invoice_id = i.id and commission_paid_on is not null) then
      raise exception 'A commission for this invoice is marked as paid. Undo that first.';
    end if;
  end if;
  insert into public.payments (workspace_id, invoice_id, amount_cents, received_on, note, request_key, created_by)
  values (i.workspace_id, i.id, p_amount, p_received, nullif(btrim(coalesce(p_note, '')), ''), p_key, auth.uid());
  perform public.write_audit(i.workspace_id, case when p_amount > 0 then 'finance.payment' else 'finance.refund' end,
    jsonb_build_object('number', i.number, 'amount', public.usd(abs(p_amount))));
end $$;

-- A commission can be paid once the client has paid the whole invoice. The payout itself happens outside the app.
create function public.mark_commission(p_entry uuid, p_paid_on date) returns void language plpgsql security definer set search_path = '' as $$
declare e public.work_entries := public.lock_entry(p_entry); i public.invoices;
begin
  if coalesce(e.commission_cents, 0) = 0 or e.status <> 'approved' then raise exception 'There is no commission here.'; end if;
  if p_paid_on is not null then
    if e.commission_paid_on is not null then raise exception 'This commission is already marked as paid.'; end if;
    if p_paid_on > current_date + 1 then raise exception 'The day cannot be in the future.'; end if;
    select * into i from public.invoices where id = e.invoice_id for update;
    if i.id is null or public.paid_cents(i) < i.total_cents then raise exception 'The client has not paid this invoice in full yet.'; end if;
  end if;
  update public.work_entries set commission_paid_on = p_paid_on where id = e.id;
  perform public.write_audit(e.workspace_id, case when p_paid_on is null then 'finance.commission_reopened' else 'finance.commission_paid' end,
    public.placement_label(e.placement_id) || jsonb_build_object('amount', public.usd(e.commission_cents)));
end $$;

-- ---------- 5. expenses ----------
create function public.add_expense(ws uuid, p_day date, p_category text, p_description text, p_amount bigint, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_finance(ws);
  if p_key is null then raise exception 'Refresh the page and try again.'; end if;
  if p_day is null or coalesce(p_amount, 0) <= 0 or btrim(coalesce(p_category, '')) = '' then raise exception 'Enter the day, category and amount.'; end if;
  insert into public.expenses (workspace_id, spent_on, category, description, amount_cents, request_key, created_by)
  values (ws, p_day, btrim(p_category), nullif(btrim(coalesce(p_description, '')), ''), p_amount, p_key, auth.uid())
  on conflict (workspace_id, request_key) do nothing;
  if found then perform public.write_audit(ws, 'finance.expense_added', jsonb_build_object('category', btrim(p_category), 'amount', public.usd(p_amount))); end if;
end $$;
create function public.void_expense(p_expense uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare x public.expenses; r text;
begin
  select * into x from public.expenses where id = p_expense for update;
  perform public.require_finance(x.workspace_id);
  r := public.require_reason(p_reason);
  if x.voided_at is not null then raise exception 'This expense is already cancelled.'; end if;
  update public.expenses set voided_at = now(), void_reason = r where id = x.id;
  perform public.write_audit(x.workspace_id, 'finance.expense_cancelled', jsonb_build_object('category', x.category, 'amount', public.usd(x.amount_cents), 'reason', r));
end $$;

-- ---------- 6. revenue splits ----------
create function public.create_split(ws uuid, p_name text, p_placement uuid, p_basis text, p_counted_on text, p_from date, p_notes text, p_names text[], p_shares int[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  perform public.require_finance(ws);
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 160 then raise exception 'Give the agreement a name.'; end if;
  if p_from is null then raise exception 'Enter the first day of the agreement.'; end if;
  if p_basis is null or p_basis not in ('revenue', 'margin') or p_counted_on is null or p_counted_on not in ('invoiced', 'collected') then raise exception 'Choose what is shared and when.'; end if;
  if coalesce(cardinality(p_names), 0) not between 1 and 20 or cardinality(p_names) <> coalesce(cardinality(p_shares), 0)
     or exists (select 1 from unnest(p_names, p_shares) x(n, s) where btrim(coalesce(n, '')) = '' or coalesce(s, 0) <= 0) then
    raise exception 'Give every party a name and a share.';
  end if;
  if (select sum(s) from unnest(p_shares) s) <> 10000 then
    raise exception 'The shares add up to % percent. They must add up to 100.', trim(to_char((select sum(s) from unnest(p_shares) s) / 100.0, 'FM99990.00'));
  end if;
  if p_placement is not null and not exists (select 1 from public.placements where id = p_placement and workspace_id = ws) then raise exception 'Choose a placement from the list.'; end if;
  insert into public.split_agreements (workspace_id, name, placement_id, basis, counted_on, effective_from, notes, created_by)
  values (ws, btrim(p_name), p_placement, p_basis, p_counted_on, p_from, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()) returning id into a;
  insert into public.split_shares (agreement_id, workspace_id, position, name, share_bp)
  select a, ws, x.i, btrim(x.n), x.s from unnest(p_names, p_shares) with ordinality x(n, s, i);
  return a;
end $$;

create function public.lock_split(p_id uuid) returns public.split_agreements language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements;
begin
  select * into a from public.split_agreements where id = p_id;
  perform public.require_finance(a.workspace_id);
  perform 1 from public.workspaces where id = a.workspace_id for update;   -- so two agreements cannot be approved at once
  select * into a from public.split_agreements where id = p_id for update;
  return a;
end $$;

-- p_action: approve, discard (a draft) or end (p_last_day).
create function public.decide_split(p_agreement uuid, p_action text, p_last_day date) returns void language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements := public.lock_split(p_agreement); other text;
begin
  if p_action = 'approve' and a.status = 'draft' then
    -- Every agreement shares out 100%, so two for the same money would share it twice.
    select name into other from public.split_agreements o where o.workspace_id = a.workspace_id and o.id <> a.id and o.status in ('approved', 'ended')
      and (o.placement_id is null or a.placement_id is null or o.placement_id = a.placement_id) and coalesce(o.effective_to, 'infinity') >= a.effective_from limit 1;
    if other is not null then raise exception 'This would share the same money twice, because "%" covers it too. End that agreement first.', other; end if;
    update public.split_agreements set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = a.id;
  elsif p_action = 'discard' and a.status = 'draft' then
    update public.split_agreements set status = 'discarded' where id = a.id;
  elsif p_action = 'end' and a.status = 'approved' then
    if p_last_day is null or p_last_day < a.effective_from then raise exception 'Enter a last day on or after the first day.'; end if;
    if exists (select 1 from public.allocation_items x join public.invoices i on i.id = x.invoice_id left join public.payments p on p.id = x.payment_id
               where x.agreement_id = a.id and x.live and coalesce(p.received_on, i.issued_on) > p_last_day) then
      raise exception 'Money after that day was already shared under this agreement.';
    end if;
    update public.split_agreements set status = 'ended', effective_to = p_last_day where id = a.id;
  else
    raise exception 'This agreement was already decided. Refresh the page.';
  end if;
  perform public.write_audit(a.workspace_id, 'finance.split_' || p_action, jsonb_build_object('name', a.name));
end $$;

-- Collects everything the agreement covers up to a day that was not shared before, and works out each share.
create function public.create_allocation(p_agreement uuid, p_through date) returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.split_agreements := public.lock_split(p_agreement); aid uuid; base bigint;
begin
  if a.status not in ('approved', 'ended') then raise exception 'Approve the agreement first.'; end if;
  if p_through is null then raise exception 'Enter the day to share up to.'; end if;
  if exists (select 1 from public.allocations where agreement_id = a.id and status = 'draft') then raise exception 'Approve or cancel the open draft first.'; end if;
  insert into public.allocations (workspace_id, agreement_id, through, base_cents, created_by) values (a.workspace_id, a.id, p_through, 0, auth.uid()) returning id into aid;

  with worth as (   -- what each invoice is worth to this agreement
    select i.id, i.total_cents, i.issued_on, i.status, sum(case when a.basis = 'revenue' then e.bill_cents
        else e.bill_cents - e.pay_cents - e.burden_cents - e.vendor_cents - e.commission_cents end) as value
    from public.invoices i
    join (select distinct invoice_id, entry_id from public.invoice_lines) l on l.invoice_id = i.id
    join public.work_entries e on e.id = l.entry_id
    where i.workspace_id = a.workspace_id and (a.placement_id is null or e.placement_id = a.placement_id)
    group by i.id),
  money as (
    select w.id as invoice_id, null::uuid as payment_id, w.issued_on as day, w.value as base from worth w where a.counted_on = 'invoiced' and w.status = 'open'
    union all
    -- A part payment counts for its part. Working from the running total makes the parts add up to the cent.
    select w.id, p.id, p.received_on, (round(w.value * p.after / w.total_cents::numeric) - round(w.value * (p.after - p.amount_cents) / w.total_cents::numeric))::bigint
    from worth w join (select *, sum(amount_cents) over (partition by invoice_id order by seq) as after from public.payments) p on p.invoice_id = w.id
    where a.counted_on = 'collected')
  insert into public.allocation_items (allocation_id, agreement_id, workspace_id, invoice_id, payment_id, base_cents)
  select aid, a.id, a.workspace_id, m.invoice_id, m.payment_id, m.base from money m
  where m.day between a.effective_from and least(p_through, coalesce(a.effective_to, p_through))
    and not exists (select 1 from public.allocation_items x where x.agreement_id = a.id and x.live and x.invoice_id = m.invoice_id and x.payment_id is not distinct from m.payment_id)
    -- An older agreement that counted the invoice itself already shared its payments, and the other way around.
    and not exists (select 1 from public.allocation_items x join public.split_agreements o on o.id = x.agreement_id
      where x.invoice_id = m.invoice_id and x.live and o.id <> a.id and (x.payment_id is null) <> (m.payment_id is null)
        and (o.placement_id is null or a.placement_id is null or o.placement_id = a.placement_id));

  select sum(base_cents) into base from public.allocation_items where allocation_id = aid;
  if base is null then raise exception 'There is nothing new to share up to that day.'; end if;
  update public.allocations set base_cents = base where id = aid;
  insert into public.allocation_lines (allocation_id, workspace_id, position, name, share_bp, amount_cents)
  select aid, a.workspace_id, position, name, share_bp, round(base * upto / 10000.0) - round(base * (upto - share_bp) / 10000.0)
  from (select *, sum(share_bp) over (order by position) as upto from public.split_shares where agreement_id = a.id) s;
  return aid;
end $$;

create function public.decide_allocation(p_allocation uuid, p_approve boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare x public.allocations; r text;
begin
  select * into x from public.allocations where id = p_allocation for update;
  perform public.require_finance(x.workspace_id);
  if p_approve then
    if x.status <> 'draft' then raise exception 'This split was already decided. Refresh the page.'; end if;
    update public.allocations set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = x.id;
  elsif x.status = 'void' or p_approve is null then
    raise exception 'This split was already decided. Refresh the page.';
  else
    r := public.require_reason(p_reason);
    update public.allocations set status = 'void', void_reason = r where id = x.id;
    update public.allocation_items set live = false where allocation_id = x.id;
  end if;
  perform public.write_audit(x.workspace_id, case when p_approve then 'finance.allocation_approved' else 'finance.allocation_cancelled' end,
    jsonb_build_object('name', (select name from public.split_agreements where id = x.agreement_id), 'amount', public.usd(x.base_cents)) || jsonb_strip_nulls(jsonb_build_object('reason', r)));
end $$;

-- ---------- 7. report ----------
-- Work counts on the last day of its period, invoices on their date, payments on the day they arrived.
create function public.finance_summary(ws uuid, p_from date, p_to date)
returns table (revenue bigint, pay bigint, burden bigint, vendor bigint, commission bigint, expenses bigint, invoiced bigint, collected bigint, outstanding bigint, overdue bigint)
language sql stable set search_path = '' as $$
  select w.revenue, w.pay, w.burden, w.vendor, w.commission,
    (select coalesce(sum(amount_cents), 0)::bigint from public.expenses where workspace_id = ws and voided_at is null and spent_on between p_from and p_to),
    (select coalesce(sum(total_cents), 0)::bigint from public.invoices where workspace_id = ws and status = 'open' and issued_on between p_from and p_to),
    (select coalesce(sum(amount_cents), 0)::bigint from public.payments where workspace_id = ws and received_on between p_from and p_to),
    o.outstanding, o.overdue
  from (select coalesce(sum(bill_cents), 0)::bigint as revenue, coalesce(sum(pay_cents), 0)::bigint as pay, coalesce(sum(burden_cents), 0)::bigint as burden,
          coalesce(sum(vendor_cents), 0)::bigint as vendor, coalesce(sum(commission_cents), 0)::bigint as commission
        from public.work_entries where workspace_id = ws and status = 'approved' and period_end between p_from and p_to) w,
    (select coalesce(sum(total_cents - public.paid_cents(i)), 0)::bigint as outstanding,
          coalesce(sum(total_cents - public.paid_cents(i)) filter (where due_on < current_date), 0)::bigint as overdue
        from public.invoices i where workspace_id = ws and status = 'open') o
$$;

-- PostgreSQL lets everyone run a new function, and Supabase also grants it to anon, so remove both.
do $$ declare f record; open_to_app constant text[] := array['finance_placements', 'set_placement_terms', 'add_hours', 'add_fee', 'approve_entry', 'void_entry',
  'create_invoice', 'paid_cents', 'void_invoice', 'record_payment', 'mark_commission', 'add_expense', 'void_expense', 'create_split', 'decide_split',
  'create_allocation', 'decide_allocation', 'finance_summary'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (open_to_app
    || array['require_finance', 'require_reason', 'usd', 'lock_placement', 'placement_label', 'lock_entry', 'keep_worked_days', 'lock_invoice', 'lock_split']) loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname = any (open_to_app) then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;
commit;
