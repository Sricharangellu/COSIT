#!/bin/bash
# Brings an opened backup into a NEW, EMPTY Supabase project (or a local database, in the tests). It refuses a database that holds anything.
# The steps around it: docs/engineering/RUNBOOK.md, "Bring the data back". Never tried with a real Supabase project so far.
#   PGHOST=... PGUSER=... PGSSLROOTCERT=... recover.sh <folder made by "cosit-backup.sh open">
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
structure=$here/structure.sql
[ -f "$structure" ] || structure=$here/../../supabase/tests/structure.sql
bin=${PG_BIN:-$here/../tools/pgsql/bin}
from=${1:-}
[ -f "$from/dump" ] && [ -f "$from/manifest" ] || { echo "Give the folder with the opened backup." >&2; exit 1; }
# Only the address that the question below shows, and only a server that proves to be Supabase.
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
: "${PGHOST:?Set it to the host of the NEW project}" "${PGUSER:?Set it to the user of the NEW project}"
export PGHOST PGUSER PGPORT=${PGPORT:-5432} PGDATABASE=${PGDATABASE:-postgres}
case "$PGHOST" in
  /* | localhost | 127.0.0.1) ;; # a test
  *)
    [ -s "${PGSSLROOTCERT:-}" ] || { echo "Stopped: PGSSLROOTCERT must name Supabase's certificate." >&2; exit 1; }
    export PGSSLMODE=verify-full
    [ -t 0 ] || { echo "Stopped: run this in Terminal, because it asks first." >&2; exit 1; }
    printf 'This fills the database at %s as %s. It must be the NEW project, not live. Type the user again: ' "$PGHOST" "$PGUSER"; read -r answer
    [ "$answer" = "$PGUSER" ] || { echo "Stopped, nothing was done." >&2; exit 1; } ;;
esac
sql() { "$bin/psql" -XAtq -F ' ' -v ON_ERROR_STOP=1 "$@"; }

filled=$(sql -c "select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'p')) + (select count(*) from auth.users)")
[ "$filled" = 0 ] || { echo "Stopped, nothing was done: this database already has tables in public or accounts. Use a new project." >&2; exit 1; }

work=$(mktemp -d /tmp/cosit-recover.XXXXXX)
trap 'rm -r "${work:?}"' EXIT
part() { # <file> <pattern of the list> <pg_restore options>: SQL for the matching parts of the dump
  local file=$1 pattern=$2; shift 2
  "$bin/pg_restore" -l "$from/dump" | grep -E "$pattern" > "$work/list" || { echo "The backup lacks: $pattern" >&2; exit 1; }
  "$bin/pg_restore" --no-owner -L "$work/list" "$@" -f "$work/$file" "$from/dump"
}
# Accounts with their passwords and second steps. No sessions: everyone signs in again.
part accounts.sql ' TABLE DATA auth (users|identities|mfa_factors) '
# Everything of COSIT's own. What belongs to Supabase (auth, storage and so on) is in the new project already.
"$bin/pg_restore" -l "$from/dump" | grep -E '^[0-9]+; [0-9]+ [0-9]+ [A-Z ]+ public ' | grep -vE ' DEFAULT ACL .* supabase_admin$' > "$work/list.public"
"$bin/pg_restore" --no-owner --section=pre-data -L "$work/list.public" -f "$work/tables.sql" "$from/dump"
"$bin/pg_restore" --no-owner --section=data -L "$work/list.public" -f "$work/records.sql" "$from/dump"
"$bin/pg_restore" --no-owner --section=post-data -L "$work/list.public" -f "$work/rules.sql" "$from/dump"
part signup.sql ' TRIGGER auth users on_auth_user_created '
"$bin/pg_restore" -l "$from/dump" > "$work/list.all"
if grep -q ' TABLE supabase_migrations schema_migrations ' "$work/list.all"; then
  part history.sql ' supabase_migrations | SCHEMA - supabase_migrations '
  sed -i.bak 's/^CREATE SCHEMA supabase_migrations;/CREATE SCHEMA IF NOT EXISTS supabase_migrations;/' "$work/history.sql"
else : > "$work/history.sql"; fi

# One transaction: all or nothing.
cat > "$work/all.sql" <<SQL
begin;
-- A new project can give everyone rights on new tables and functions. COSIT's own rights come with the backup, and only those should count.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
-- No triggers while records arrive: a new account would otherwise get a second profile and workspace.
set session_replication_role = replica;
\i '$work/accounts.sql'
\i '$work/tables.sql'
\i '$work/records.sql'
\i '$work/rules.sql'
\i '$work/signup.sql'
\i '$work/history.sql'
set session_replication_role = origin;
commit;
SQL
sql -f "$work/all.sql" > /dev/null

# The same list as in the backup, for everything of COSIT's own, and the number of accounts.
ours() { awk '$1 == "rows" && $2 == "auth.users" { print $1, $2, $3; next } $1 == "rows" && $2 !~ /^public\./ { next } { print }' "$1"; }
sql -f "$here/contents.sql" -f "$structure" > "$work/now"
ours "$from/manifest" > "$work/a"; ours "$work/now" > "$work/b"
grep -q '^policies ' "$work/b"
awk -f "$here/differences.awk" "$work/a" "$work/b" > "$work/differences"
if [ -s "$work/differences" ]; then
  echo "RECOVERED, BUT IT DIFFERS from the backup. Do not connect the app. Different:"
  sort -u "$work/differences" | sed 's/^/  /'
  exit 1
fi
echo "RECOVERED: tables, records, rules and rights are the same as in the backup."
