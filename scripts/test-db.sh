#!/usr/bin/env bash
# Compares the release scripts and src/lib/types.ts with the migrations, applies the migrations to a throwaway database and runs the
# RLS test suite. Needs npm ci first.
# Connects with the standard PG* environment variables (PGHOST, PGPORT, PGUSER, ...)
# as a superuser, e.g. PGHOST=/tmp PGPORT=5433 PGUSER=postgres npm run test:db
set -euo pipefail
node scripts/local-only.mjs

# A release script is one comment, "begin;", the migrations without their own begin and commit lines, and an end. The end of a trial run
# must stop with an error before "commit;", so that nothing is saved.
same_as_migrations() { # <apply or trial script> <expected middle part>
  local lines end
  lines=$(wc -l < "$2")
  if ! diff "$2" <(sed -n "3,$((lines + 2))p" "$1") || [[ "$(sed -n 1p "$1")" != "-- "* || "$(sed -n 2p "$1")" != "begin;" ]]; then
    echo "$1 no longer matches its migrations." >&2; return 1
  fi
  end=$(tail -n "+$((lines + 3))" "$1")
  case "$1" in
    # One block, one "commit;" as the last line, and nothing that could skip the error.
    *trial.sql) [[ "$end" == 'do $$ '*"raise exception 'TRIAL OK, nothing saved."*'end $$;'$'\n''commit;' &&
      "$end" != *'commit'*'commit'* && "$end" != *'$$'*'$$'*'$$'* ]] && ! grep -qiwE 'if|case|loop|exit|return|when' <<< "$end" ;;
    # "commit;" and one line with one statement that only reads.
    *) [[ "$end" == 'commit;'$'\n''select '*';' && "$end" != *$'\n'*$'\n'* && "$end" != *';'*';'*';'* ]] ;;
  esac || { echo "$1 does not end as expected." >&2; return 1; }
}
body=$(mktemp)
trap 'rm -f "$body"' EXIT
# The scripts of 20261227000000 to 20261230200000 are made and tried by scripts/release-sql.mjs, further down.
for v in 20261222000000 20261223000000 20261224000000 20261225000000 20261226000000; do
  f=$(ls supabase/migrations/"$v"_*.sql)
  echo "-- ===== $(basename "$f" .sql)"
  grep -vxE 'begin;|commit;' "$f"
done > "$body"
same_as_migrations supabase/release/apply.sql "$body"
same_as_migrations supabase/release/trial.sql "$body"
for v in 20261226100000 20261226200000; do
  f=$(ls supabase/migrations/"$v"_*.sql)
  echo "-- ===== $(basename "$f" .sql)"
  grep -vxE 'begin;|commit;' "$f"
done > "$body"
same_as_migrations supabase/release/fixes_apply.sql "$body"
same_as_migrations supabase/release/fixes_trial.sql "$body"
for pair in "20261226300000 suggestions" "20261226400000 filters"; do
  read -r v name <<< "$pair"
  f=$(ls supabase/migrations/"$v"_*.sql)
  { echo "-- ===== $(basename "$f" .sql)"; grep -vxE 'begin;|commit;' "$f"; } > "$body"
  same_as_migrations "supabase/release/${name}_apply.sql" "$body"
  same_as_migrations "supabase/release/${name}_trial.sql" "$body"
done
node scripts/release-sql.mjs --check

DB="cosit_test_$$"
psql -d postgres -qc "create database $DB" >/dev/null
trap 'rm -f "$body"; psql -d postgres -qc "drop database if exists $DB" >/dev/null' EXIT
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/stub_auth.sql
for f in supabase/migrations/*.sql; do
  # Records from before workspaces, to check that the migration keeps them.
  if [[ "$f" == *_workspace_crm.sql ]]; then psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/crm_upgrade_before.sql; fi
  psql -d "$DB" -q -v ON_ERROR_STOP=1 -f "$f"
done
PGDATABASE="$DB" node scripts/check-types.mjs
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/crm_upgrade_after.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/workspaces_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/crm_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/recruiting_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/finance_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/monitoring_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/job_search_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/job_intake_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/resume_files_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/submission_integrity_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/submission_workflow_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/kept_companies_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/auth_limits_test.sql
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/search_views_test.sql

# Eight people pressing "Add" at the same moment, in eight connections. Each keeps its transaction open for a moment, so that they overlap.
# Last, because these records stay in the database until it is dropped.
at_once() { # <what> <columns> <values>: exactly one of eight inserts is saved, and the others get 23505
  local when before saved i errors pids=()
  errors=$(mktemp)
  before=$(psql -d "$DB" -XAtqc "select count(*) from public.submissions")
  when=$(psql -d "$DB" -XAtqc "select clock_timestamp() + interval '600 ms'")
  for i in 1 2 3 4 5 6 7 8; do
    psql -d "$DB" -Xq -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -o /dev/null -c "begin" \
      -c "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true), pg_sleep(greatest(0, extract(epoch from '$when'::timestamptz - clock_timestamp())))" \
      -c "set local role authenticated" -c "insert into public.submissions (user_id, job_id, vendor_id, $2) values (auth.uid(), '30000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-0000000000f1', $3)" \
      -c "select pg_sleep(0.1)" -c "commit" 2>> "$errors" &
    pids+=($!)
  done
  for i in "${pids[@]}"; do wait "$i" || true; done
  saved=$(($(psql -d "$DB" -XAtqc "select count(*) from public.submissions") - before))
  if [[ $saved != 1 || $(grep -c 'ERROR:  23505' "$errors") != 7 ]]; then echo "8 at once, $1: $saved saved" >&2; cat "$errors" >&2; rm -f "$errors"; return 1; fi
  rm -f "$errors"
}
psql -d "$DB" -q -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'race@test.invalid');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false) \g /dev/null
insert into public.companies (id, user_id, name) values ('10000000-0000-0000-0000-0000000000f1', auth.uid(), 'Vendor');
insert into public.jobs (id, user_id, title) values ('30000000-0000-0000-0000-0000000000f1', auth.uid(), 'Job');
SQL
at_once "the same vendor" "status" "'submitted'"
at_once "the same exception" "duplicate_of, duplicate_reason" "(select id from public.submissions where duplicate_of is null), 'Asked again'"
echo "Simultaneous submissions passed"

# A company is deleted while another connection, which is not finished yet, makes it the vendor or the client of a sent submission.
# The delete has to wait and then refuse, or the submission loses who sent the person, or where to.
RACED="'10000000-0000-0000-0000-0000000000f2'"
sent_meanwhile() { # <what> <statement of the other connection>
  local output pid
  output=$(mktemp)
  psql -d "$DB" -Xq -v ON_ERROR_STOP=1 -o /dev/null <<SQL
set session_replication_role = replica; -- a sent submission cannot be deleted
delete from public.submissions where user_id = '00000000-0000-0000-0000-0000000000f1';
set session_replication_role = origin;
update public.jobs set end_client_id = null where id = '30000000-0000-0000-0000-0000000000f1';
delete from public.companies where id = $RACED;
insert into public.companies (id, user_id, workspace_id, name) select $RACED, user_id, workspace_id, 'Raced' from public.companies where id = '10000000-0000-0000-0000-0000000000f1';
insert into public.submissions (user_id, workspace_id, job_id) select user_id, workspace_id, id from public.jobs where id = '30000000-0000-0000-0000-0000000000f1';
$3
SQL
  psql -d "$DB" -Xq -v ON_ERROR_STOP=1 -o /dev/null -c "begin" -c "$2" -c "select pg_sleep(1)" -c "commit" &
  pid=$!
  for _ in $(seq 50); do
    [[ $(psql -d "$DB" -XAtqc "select count(*) from pg_stat_activity where datname = current_database() and query like 'select pg_sleep(1)%'") == 1 ]] && break
    sleep 0.05
  done
  psql -d "$DB" -Xq -v VERBOSITY=sqlstate -c "delete from public.companies where id = $RACED" > "$output" 2>&1 || true
  wait "$pid"
  if ! grep -q 'P0001' "$output" || [[ $(psql -d "$DB" -XAtqc "select count(*) from public.companies where id = $RACED") != 1 ]]; then
    echo "Deleted at the same moment, $1: not refused" >&2; cat "$output" >&2; rm -f "$output"; return 1
  fi
  rm -f "$output"
}
RACER="where user_id = '00000000-0000-0000-0000-0000000000f1'"
SEND="update public.submissions set status = 'submitted', submitted_at = now() $RACER"
sent_meanwhile "a submission through it is sent" "$SEND" "update public.submissions set vendor_id = $RACED $RACER;"
sent_meanwhile "a submission to its job is sent" "$SEND" "update public.jobs set end_client_id = $RACED $RACER;"
sent_meanwhile "a submission that was sent is added to its job" "insert into public.submissions (user_id, workspace_id, job_id, status, submitted_at) select user_id, workspace_id, id, 'submitted', now() from public.jobs $RACER" "delete from public.submissions $RACER; update public.jobs set end_client_id = $RACED $RACER;"
echo "Companies of sent submissions are kept"
