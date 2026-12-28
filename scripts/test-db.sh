#!/usr/bin/env bash
# Applies the migrations to a throwaway database and runs the RLS test suite.
# Connects with the standard PG* environment variables (PGHOST, PGPORT, PGUSER, ...)
# as a superuser, e.g. PGHOST=/tmp PGPORT=5433 PGUSER=postgres npm run test:db
set -euo pipefail
DB="cosit_test_$$"
psql -d postgres -qc "create database $DB" >/dev/null
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null' EXIT
psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/stub_auth.sql
for f in supabase/migrations/*.sql; do
  # Records from before workspaces, to check that the migration keeps them.
  if [[ "$f" == *_workspace_crm.sql ]]; then psql -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/tests/crm_upgrade_before.sql; fi
  psql -d "$DB" -q -v ON_ERROR_STOP=1 -f "$f"
done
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
