-- Counts tries to sign in, sign up, reset and change a password, so that COSIT can refuse too many of them. src/lib/auth-limit.ts asks before
-- each try. Nothing is counted until the owner stores the digest of AUTH_LIMIT_KEY (docs/engineering/RUNBOOK.md).
-- Run once, after 20270102000000_keep_sent_companies.sql. One transaction. No record changes. The app works with and without it.
-- Switch off in an emergency: delete from public.auth_limit_key;
-- Way back: drop function public.take_auth_try(text, text, text, text); drop table public.auth_tries, public.auth_limit_key;
begin;

-- One row: the SHA-256 digest of the proof that COSIT's server sends. The key itself is never in the database.
create table public.auth_limit_key (
  only_one boolean primary key default true check (only_one),
  digest text not null check (digest ~ '^[0-9a-f]{64}$')
);
-- Keyed codes only: no address, no email. Rows older than a day are deleted by later tries.
create table public.auth_tries (
  bucket text primary key,
  started_at timestamptz not null,
  tries integer not null
);
create index auth_tries_started_idx on public.auth_tries (started_at);
-- No policies and no rights: the function is the only way in.
alter table public.auth_limit_key enable row level security;
alter table public.auth_tries enable row level security;
revoke all on public.auth_limit_key, public.auth_tries from public, anon, authenticated;

/* Counts one try and says whether it may go on.
   null: not switched on. 0: go on. Above 0: wait so many seconds. -1: go on, and this account has just passed 100 tries in an hour. That is
   only reported, never refused, or anyone could lock a person out by guessing at their account.
   p_visitor can be null, when the server does not know where the try came from. Then only the limits without it count. */
create function public.take_auth_try(p_proof text, p_kind text, p_visitor text, p_account text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  code constant text := '^[0-9a-f]{64}$';
  moment constant timestamptz := clock_timestamp();
  stored text;
  rule record;
  used integer;
  since timestamptz;
  answer integer := 0;
begin
  select digest into stored from public.auth_limit_key;
  if not found then return null; end if;
  -- Otherwise anyone could fill the counters of someone else.
  if stored is distinct from encode(sha256(convert_to(coalesce(p_proof, ''), 'UTF8')), 'hex') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('sign_in', 'sign_up', 'reset', 'reset_link', 'password')
     or (p_account is null and p_kind <> 'reset_link') or p_account !~ code or p_visitor !~ code then
    raise exception 'This try is not described as expected.' using errcode = '22023';
  end if;

  -- Always in this order: every try locks its counters in the same one, so two tries never wait for each other.
  for rule in
    select r.most, r.per, r.refuse, p_kind || ' ' || r.part || ' ' || r.who as bucket
    from (values
      ('sign_in',    1, 'visitor', p_visitor,                     30, interval '15 minutes', true),
      ('sign_in',    2, 'both',    p_visitor || ' ' || p_account, 10, interval '15 minutes', true),
      ('sign_in',    3, 'account', p_account,                    100, interval '1 hour',     false),
      ('sign_up',    1, 'visitor', p_visitor,                     30, interval '1 hour',     true),
      ('sign_up',    2, 'both',    p_visitor || ' ' || p_account,  5, interval '1 hour',     true),
      ('reset',      1, 'visitor', p_visitor,                     10, interval '1 hour',     true),
      ('reset',      2, 'both',    p_visitor || ' ' || p_account,  5, interval '1 hour',     true),
      ('reset_link', 1, 'visitor', p_visitor,                     20, interval '1 hour',     true),
      ('password',   1, 'account', p_account,                     10, interval '15 minutes', true)
    ) r (kind, turn, part, who, most, per, refuse)
    where r.kind = p_kind and r.who is not null order by r.turn
  loop
    -- Above the limit a try only reads, so that a flood stays cheap.
    select t.tries, t.started_at into used, since from public.auth_tries t where t.bucket = rule.bucket and t.started_at > moment - rule.per;
    if not (found and rule.refuse and used >= rule.most) then
      insert into public.auth_tries as t (bucket, started_at, tries) values (rule.bucket, moment, 1)
        on conflict (bucket) do update set
          tries = case when t.started_at > moment - rule.per then least(t.tries, 1000000) + 1 else 1 end,
          started_at = case when t.started_at > moment - rule.per then t.started_at else moment end
        returning t.tries, t.started_at into used, since;
      if used <= rule.most then continue; end if;
    end if;
    if rule.refuse then return greatest(1, ceil(extract(epoch from since + rule.per - moment)))::integer; end if;
    if used = rule.most + 1 then answer := -1; end if;
  end loop;

  delete from public.auth_tries where bucket in
    (select bucket from public.auth_tries where started_at < moment - interval '1 day' order by started_at limit 100 for update skip locked);
  return answer;
end $$;
revoke all on function public.take_auth_try(text, text, text, text) from public, anon, authenticated;
-- As a visitor, because nobody is signed in yet. The proof is what protects it.
grant execute on function public.take_auth_try(text, text, text, text) to anon;

commit;
