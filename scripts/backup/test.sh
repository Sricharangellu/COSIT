#!/bin/bash
# Tests the backup scripts with invented records and databases of its own, on this computer only. Needs the programs of Postgres 17 (PG_BIN), age
# and age-keygen (AGE_BIN), and a user who is not root. On macOS and in CI: docs/engineering/RUNBOOK.md, "Test the backup scripts".
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/../.."
unset PGHOSTADDR PGSERVICE PGOPTIONS PGPASSWORD PGPASSFILE PGSSLMODE PGUSER PGDATABASE
PG_BIN=${PG_BIN:-$(dirname "$(command -v initdb)")} AGE_BIN=${AGE_BIN:-$(dirname "$(command -v age)")}
export PG_BIN
t=$(mktemp -d /tmp/cosit-test.XXXXXX)
trap 'for d in live target; do "$PG_BIN/pg_ctl" -D "$t/$d/db" -m immediate stop > /dev/null 2>&1 || true; done; rm -r "$t"' EXIT
export COSIT_BACKUP_HOME=$t/home
B=("${TEST_BASH:-bash}" scripts/backup/cosit-backup.sh)
ok() { echo "  ok: $*"; }
bad() { echo "NOT OK: $*"; echo "--- last output"; cat "$t/out" 2> /dev/null; exit 1; }
passes() { "$@" > "$t/out" 2>&1 || bad "should pass: $*"; }
refuses() { if "$@" > "$t/out" 2>&1; then bad "should fail: $*"; fi; }
shows() { grep -qF -- "$1" "$t/out" || bad "should show: $1"; }
count() { find "$1" -maxdepth 1 -name "$2" | wc -l | tr -d ' '; }

# As on Supabase: a superuser of Supabase's own, and a "postgres" that is none but may read past the access rules.
server() { # <name>
  mkdir "$t/$1"
  "$PG_BIN/initdb" -D "$t/$1/db" -U supabase_admin -A trust -E UTF8 --locale=C > /dev/null
  "$PG_BIN/pg_ctl" -D "$t/$1/db" -l "$t/$1/log" -o "-p 5432 -k $t/$1 -c listen_addresses='' -c fsync=off" -w start > /dev/null
  db "$1" supabase_admin -c "create role postgres login createdb createrole bypassrls" -c "alter database postgres owner to postgres" \
    -c "grant set on parameter session_replication_role to postgres" -c "grant pg_read_all_data to postgres" \
    -c "grant create, usage on schema public to postgres" -f supabase/tests/stub_auth.sql -c "grant create, usage on schema auth to postgres" \
    -c "create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, provider text)" \
    -c "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade)" \
    -c "grant all on auth.users, auth.identities, auth.sessions to postgres" -c "grant anon, authenticated, service_role to postgres"
}
db() { local where=$1 who=$2; shift 2; "$PG_BIN/psql" -XAtq -v ON_ERROR_STOP=1 -h "$t/$where" -p 5432 -U "$who" -d postgres "$@"; }

server live
{ grep '^alter default privileges' supabase/tests/stub_auth.sql; cat supabase/migrations/*.sql; } > "$t/migrations.sql"
db live postgres -f "$t/migrations.sql" 2> "$t/out" > /dev/null || bad "the migrations should apply"
db live postgres > /dev/null <<'SQL'
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations values ('20261221000000', array['select 1'], 'init');
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || i)::uuid, 'person' || i || '@test.invalid', '{"full_name": "Invented Person"}' from generate_series(1, 4) i;
insert into auth.identities (user_id, provider) select id, 'email' from auth.users;
insert into auth.sessions (user_id) select id from auth.users;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
insert into public.companies (id, user_id, name) select ('10000000-0000-0000-0000-0000000000' || i)::uuid, auth.uid(), E'Invented "Vendor"\t\\ ü 株 ' || i from generate_series(10, 29) i;
insert into public.contacts (user_id, full_name) select auth.uid(), 'Invented Contact ' || i from generate_series(1, 20) i;
insert into public.jobs (id, user_id, title) select ('30000000-0000-0000-0000-0000000000' || i)::uuid, auth.uid(), 'Secret-Looking Job ' || i from generate_series(10, 29) i;
insert into public.submissions (user_id, job_id, vendor_id, status, rate) select auth.uid(), ('30000000-0000-0000-0000-0000000000' || i)::uuid, ('10000000-0000-0000-0000-0000000000' || i)::uuid, 'submitted', 71.25 from generate_series(10, 29) i;
create table public.odd (id int generated always as identity primary key, cosit_whole_row text, at timestamptz default now(), part real default 0.1, file bytea);
alter table public.odd enable row level security;
insert into public.odd (cosit_whole_row, file) select 'same', decode(repeat('00ff10', i), 'hex') from generate_series(1, 300) i;
SQL

"$AGE_BIN/age-keygen" -o "$t/owner.key" 2> /dev/null
"$AGE_BIN/age-keygen" -o "$t/other.key" 2> /dev/null
mkdir -p "$COSIT_BACKUP_HOME"
settings() { # <recipient> [second folder]
  printf '%s\n' "HOST=$t/live" PORT=5432 DBUSER=postgres DATABASE=postgres "RECIPIENT=$1" "SECOND_FOLDER=${2:-}" "PG_BIN=$PG_BIN" "AGE_BIN=$AGE_BIN" > "$COSIT_BACKUP_HOME/config"
}
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"
h=$COSIT_BACKUP_HOME
with_key() { local key=$1; shift; grep AGE-SECRET "$key" | "${B[@]}" check "$@"; }
# A stand-in for macOS: what would be on the screen goes into a file.
mkdir "$t/mac"; printf '#!/bin/bash\nfor a; do :; done; echo "$a" >> "%s"\n' "$t/screen" > "$t/mac/osascript"; chmod +x "$t/mac/osascript"; export PATH="$t/mac:$PATH"
on_screen() { for _ in 1 2 3 4 5 6 7 8 9 10; do if grep -qF "$1" "$t/screen" 2> /dev/null; then return 0; fi; sleep 0.1; done; bad "should be on the screen: $1"; }
all_alerts_again() { rm -f "$h"/state/alert-* "$t/screen"; }
# The names of backups have seconds in them.
next() { sleep 1.1; }

echo "A backup"
passes "${B[@]}" run
shows "BACKUP OK"; shows "ONE COPY ONLY"; shows "opened with your key: never"
[ "$(count "$h" 'live-*.tar.age')" = 1 ] || bad "one file should be there"
first=$(cd "$h" && ls live-*.tar.age)
ok "is taken from a running database, restored, compared and encrypted"
if grep -qaE 'PGDMP|Invented|person1@' "$h/$first"; then bad "the file is readable"; fi
[ -z "$(find "$h" -name 'live-*' \( -perm -040 -o -perm -004 \))" ] || { ls -la "$h" > "$t/out"; bad "others can read a file"; }
ok "is unreadable without the key and closed to other users"
passes "${B[@]}" run --if-due; [ "$(count "$h" 'live-*.tar.age')" = 1 ] || bad "20 hours are not over"
ok "is not repeated within 20 hours"

echo "Opening it"
echo "insert into public.companies (user_id, workspace_id, name) select user_id, workspace_id, 'Only on the copy' from public.companies limit 1; select 'tried: ' || count(*) from public.companies;" > "$t/try.sql"
passes with_key "$t/owner.key" --try "$t/try.sql"
shows "CHECK OK"; shows "public.companies 20"; shows "tried: 21"
[ "$(db live postgres -c 'select count(*) from public.companies')" = 20 ] || bad "a trial changed live"
ok "works with the private key, and a database change can be tried on the copy"
echo "select 1/0" > "$t/try.sql"; refuses with_key "$t/owner.key" --try "$t/try.sql"; shows "FAILED on the copy"
echo "do 'begin raise exception ''TRIAL OK, nothing saved.''; end'" > "$t/try.sql"; passes with_key "$t/owner.key" --try "$t/try.sql"
ok "a change that fails there is reported, and a trial script is understood"
refuses with_key "$t/other.key"; shows "This key does not open"; ok "fails with another key"
cp "$h/$first" "$t/kept"; printf 'x' | dd of="$h/$first" bs=1 seek=5000 conv=notrunc 2> /dev/null
refuses with_key "$t/owner.key"; shows "damaged or incomplete"; cp "$t/kept" "$h/$first"; ok "fails when the file is damaged"
mkdir "$t/apart"; cp "$h/$first" "$t/apart/live-20300101T000000Z.tar.age"; (cd "$t/apart" && shasum -a 256 live-*.age > live-20300101T000000Z.tar.age.sha256)
refuses with_key "$t/owner.key" "$t/apart/live-20300101T000000Z.tar.age"; shows "holds another backup"; ok "fails for an old backup under a new name"
cp "$h/$first.sha256" "$t/apart/"; printf 'x' > "$t/apart/$first"
refuses with_key "$t/owner.key" "$t/apart/$first"; shows "damaged or incomplete"; ok "looks at the file that was named, not at the one of the same name here"

echo "A wrong copy is noticed:"
# Each case in an installation of its own, several at once. Its pg_restore changes one thing after restoring.
wrong_bin() { mkdir -p "$1"; local f; for f in "$PG_BIN"/*; do ln -s "$f" "$1/"; done; }
cases=()
try_wrong() { # <what> <sql> <name that must appear>
  local n=${#cases[@]} w; w=$t/w$n; cases+=("$1"); mkdir -p "$w/home"; wrong_bin "$w/bin"; rm "$w/bin/pg_restore"
  echo "$2" > "$w/change.sql"; echo "$3" > "$w/expected"
  cat > "$w/bin/pg_restore" <<SH
#!/bin/bash
"$PG_BIN/pg_restore" "\$@" || exit 1
case "\$*" in *"-d restored"*) while [ "\$1" != -h ]; do shift; done; "$PG_BIN/psql" -Xq -h "\$2" -p 55499 -U restorer -d restored -f "$w/change.sql" ;; esac
SH
  chmod +x "$w/bin/pg_restore"; sed "s|^PG_BIN=.*|PG_BIN=$w/bin|" "$h/config" > "$w/home/config"
  (if COSIT_BACKUP_HOME=$w/home "${B[@]}" run > "$w/out" 2>&1; then echo "it was called good" >> "$w/out"; else : > "$w/refused"; fi) &
  if [ $((n % 3)) = 2 ]; then wait; fi
}
try_wrong "one changed letter in one record" "update public.odd set cosit_whole_row = 'sama' where id = 7" "rows public.odd"
try_wrong "a missing record" "delete from public.submissions where job_id = '30000000-0000-0000-0000-000000000010'" "rows public.submissions"
try_wrong "a missing access rule" "do \$\$ declare p record; begin select * into p from pg_policies where tablename = 'companies' limit 1; execute format('drop policy %I on public.companies', p.policyname); end \$\$" "policies"
try_wrong "access rules switched off for a table" "alter table public.contacts disable row level security" "row security"
try_wrong "a right that visitors should not have" "grant select on public.contacts to anon" "table rights anon"
try_wrong "a trigger that is switched off" "alter table auth.users disable trigger on_auth_user_created" "trigger auth.users"
try_wrong "a counter that starts again" "select setval('public.odd_id_seq', 1) \\g /dev/null" "sequence public.odd_id_seq"
try_wrong "a counter that is ahead" "select setval('public.odd_id_seq', 5000) \\g /dev/null" "sequence public.odd_id_seq"
wait
for n in "${!cases[@]}"; do
  cp "$t/w$n/out" "$t/out"; [ -f "$t/w$n/refused" ] || bad "${cases[$n]}"
  shows "NOT VERIFIED"; shows "  $(cat "$t/w$n/expected")"; [ "$(count "$t/w$n/home" 'live-*Z.tar.age')" = 0 ] || bad "a wrong copy has the name of a good one"
  ok "${cases[$n]}"
done
on_screen "could not be restored without differences"
for i in 1 2 3; do for f in "$t/w0/home"/live-*; do cp "$f" "$t/w0/home/live-2026123${i}T000000Z.UNVERIFIED${f#*UNVERIFIED}" 2> /dev/null || true; done; done
next; if COSIT_BACKUP_HOME=$t/w0/home "${B[@]}" run > "$t/out" 2>&1; then bad "still wrong"; fi
[ "$(count "$t/w0/home" '*UNVERIFIED.tar.age')" = 3 ] || bad "only the newest three should be left"; ok "such files are kept apart, at most three"

echo "People who save during a backup"
# A pg_dump after which someone saves before the list is made.
wrong_bin "$t/wrong"; rm "$t/wrong/pg_dump"; sed -i.bak "s|^PG_BIN=.*|PG_BIN=$t/wrong|" "$h/config"
cat > "$t/wrong/pg_dump" <<SH
#!/bin/bash
save() { PGOPTIONS= "$PG_BIN/psql" -Xq -c "insert into public.odd (cosit_whole_row) values ('saved meanwhile')"; }
save; "$PG_BIN/pg_dump" "\$@" || exit 1; save
SH
chmod +x "$t/wrong/pg_dump"; next
passes "${B[@]}" run; shows "BACKUP OK"; passes with_key "$t/owner.key"
ok "do not disturb it, also where a counter moves on"
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"

echo "When something fails"
before=$(count "$h" 'live-*Z.tar.age')
if grep -qE 'Invented|Secret-Looking|@test\.invalid|AGE-SECRET' "$h/backup.log" "$t/out"; then bad "a record or key is in the log"; fi
ok "the log holds no record and no key"
sed -i.bak "s|^HOST=.*|HOST=$t/nowhere|" "$h/config"; next
refuses "${B[@]}" run; shows "could not be taken"; [ "$(count "$h" 'live-*Z.tar.age')" = "$before" ] || bad "a failed run left a file"
ok "a database that does not answer leaves no file"
sed -i.bak "s|^HOST=.*|HOST=db.example.invalid|" "$h/config"
refuses "${B[@]}" run; shows "certificate"; ok "no connection to another computer without the certificate"
settings "age1notakey"; next
refuses "${B[@]}" run; shows "could not be encrypted"; [ "$(count "$h" 'live-*Z.tar.age')" = "$before" ] || bad "an unencrypted or broken file was left"
ok "a wrong public key leaves no file"
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"
# A pg_dump that never ends, and a run killed in the middle.
rm "$t/wrong/pg_dump"; printf '#!/bin/bash\ntouch "%s"; sleep 300\n' "$t/started" > "$t/wrong/pg_dump"; chmod +x "$t/wrong/pg_dump"
sed -i.bak "s|^PG_BIN=.*|PG_BIN=$t/wrong|" "$h/config"
"${B[@]}" run > "$t/out" 2>&1 & running=$!
for _ in $(seq 50); do [ -f "$t/started" ] && break; sleep 0.2; done
refuses "${B[@]}" run; shows "Another run is still working"; ok "two runs never overlap"
mine=cosit-backup-$(printf %s "$h" | cksum | cut -d' ' -f1)
[ "$(count /tmp "$mine.*")" = 1 ] || bad "the working folder should be there"
kill -KILL "$running"; wait "$running" 2> /dev/null || true
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"; next
passes "${B[@]}" run; [ "$(count /tmp "$mine.*")" = 0 ] || bad "readable data was left in /tmp"
ok "a killed run is cleaned up by the next one"
# The time limit, shortened in a copy of the script.
mkdir "$t/short"; cp scripts/backup/*.sql scripts/backup/*.awk supabase/tests/structure.sql "$t/short/"; sed 's/limited 30 take/limited 0 take/' scripts/backup/cosit-backup.sh > "$t/short/cosit-backup.sh"
next; refuses bash "$t/short/cosit-backup.sh" run; shows "took too long"; [ "$(count /tmp "$mine.*")" = 0 ] || bad "readable data was left after the time limit"
ok "a run that hangs is stopped and cleaned up"

echo "Old backups"
mkdir "$t/inside"; "$AGE_BIN/age" -d -i "$t/owner.key" "$t/kept" | tar -x -C "$t/inside"
for i in 1 2 3 4 5; do
  name=live-2026010${i}T000000Z; echo "$name" > "$t/inside/name"
  tar -c -C "$t/inside" name dump roles.sql manifest | "$AGE_BIN/age" -r "$("$AGE_BIN/age-keygen" -y "$t/owner.key")" -o "$h/$name.tar.age"
  (cd "$h" && shasum -a 256 "$name.tar.age" > "$name.tar.age.sha256")
done
cp "$h/live-20260101T000000Z.tar.age" "$h/live-20251231T000000Z.UNVERIFIED.tar.age"
mv "$h/state/last-check" "$t/last-check"; next
passes "${B[@]}" run; shows "private key in the last 35 days"; [ "$(count "$h" 'live-202601*.age')" = 5 ] || bad "deleted without a test of the key"
ok "stay while the private key was not tried"
mv "$t/last-check" "$h/state/last-check"; passes with_key "$t/owner.key" live-20260102T000000Z.tar.age
db live postgres -c "create table public.saved as table public.contacts" -c "delete from public.contacts"; next
all_alerts_again; settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")" "$t/not-there"
refuses "${B[@]}" run; on_screen "second copy could not be saved"; on_screen "far fewer records"
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"; ok "one alert does not hide another"; next
passes "${B[@]}" run; shows "far fewer records"; [ "$(count "$h" 'live-202601*.age')" = 5 ] || bad "deleted although live was emptied"
next; passes "${B[@]}" run; shows "far fewer records"
ok "stay when live suddenly holds far less, until someone looked"
passes with_key "$t/owner.key"
db live postgres -c "insert into public.contacts select * from public.saved" -c "drop table public.saved"
passes with_key "$t/owner.key" live-20260102T000000Z.tar.age
mkdir "$t/second"; cp "$h"/live-202601* "$t/second/"; settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")" "$t/second"; next
chmod 500 "$t/second"
refuses "${B[@]}" run; shows "second copy could not be saved"; [ "$(count "$t/second" 'live-202601*.age')" = 5 ] || bad "old copies were deleted although new ones could not be saved"
chmod 700 "$t/second"; next
passes "${B[@]}" run; shows "in the second folder: $(count "$h" 'live-*Z.tar.age')"
[ "$(count "$h" '*UNVERIFIED.tar.age')" = 0 ] || bad "old unverified files should go too"
[ "$(cd "$h" && ls live-202601*.age)" = live-20260102T000000Z.tar.age ] && [ "$(count "$t/second" 'live-202601*.age')" = 1 ] || { ls "$h" "$t/second" > "$t/out"; bad "only the one opened last should be left"; }
newest=$(cd "$h" && ls live-*Z.tar.age | tail -1); cmp "$h/$newest" "$t/second/$newest"
ok "go after 30 days, in both folders, except the one last opened with the key"
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")" "$t/not-there"; next
refuses "${B[@]}" run; shows "second copy could not be saved"; shows "BACKUP OK"
ok "a missing second folder is reported, and the first copy stays"
settings "$("$AGE_BIN/age-keygen" -y "$t/owner.key")"
good=$(cat "$h/state/last-good")
echo 1000 > "$h/state/last-good"; passes "${B[@]}" watch; on_screen "no good backup of the last 30 hours"; ok "a backup that is too old is reported"
all_alerts_again; echo $((good + 90000000)) > "$h/state/last-good"; passes "${B[@]}" watch; on_screen "no good backup"; ok "also when the clock was wrong"
echo "$good" > "$h/state/last-good"; all_alerts_again; passes "${B[@]}" watch; [ ! -e "$t/screen" ] || bad "a fresh backup needs no alert"
mkdir "$t/away"; mv "$h"/live-* "$t/away/"; passes "${B[@]}" watch; on_screen "no good backup"; mv "$t/away"/* "$h/"; ok "and when the files are gone"
all_alerts_again; echo 1000 > "$h/state/last-good"; chmod 500 "$h/state"; chmod 400 "$h/backup.log"; "${B[@]}" watch > "$t/out" 2>&1 || true; on_screen "no good backup"
chmod 700 "$h/state"; chmod 600 "$h/backup.log"; ok "and when nothing can be written, as on a full disk"
mkdir "$h/state/lock"; echo 999999 > "$h/state/lock/pid"; for i in 1 2 3 4 5 6; do "${B[@]}" clean > "$t/clean$i" 2>&1 & done; wait
[ ! -d "$h/state/lock" ] && [ ! -d "$h/state/takeover" ] || bad "the lock should be gone"; ok "a dead lock is removed once"

echo "Bringing it back into a new project"
server target
# A new project can give everyone rights on every new table and function.
db target postgres -c "alter default privileges in schema public grant all on tables to anon, authenticated, service_role" -c "alter default privileges in schema public grant all on functions to anon, authenticated, service_role"
next; passes "${B[@]}" run
passes eval 'grep AGE-SECRET "$t/owner.key" | "${B[@]}" open "$t/opened"'; shows "delete the folder"
newest=$(cd "$h" && ls live-*Z.tar.age | tail -1); other=$t/live-20300101T000000Z.tar.age; cp "$h/$newest" "$other"; (cd "$t" && shasum -a 256 "$(basename "$other")" > "$other.sha256")
refuses eval 'grep AGE-SECRET "$t/owner.key" | "${B[@]}" open "$t/refused" "$other"'; shows "holds another backup"; [ ! -e "$t/refused" ] || bad "nothing readable should stay"
ok "opens a backup, and leaves nothing readable of one that is refused"
recover() { PGHOST=$t/$1 PGPORT=5432 PGUSER=postgres PGDATABASE=postgres "${TEST_BASH:-bash}" scripts/backup/recover.sh "$t/opened" < /dev/null; }
passes recover target; shows "RECOVERED: tables, records, rules and rights are the same"
[ "$(db target postgres -c "select count(*) from auth.users" -c "select count(*) from public.profiles" -c "select count(*) from auth.sessions" | tr '\n' ' ')" = "4 4 0 " ] || bad "accounts, profiles or sessions are wrong"
db target postgres -c "insert into auth.users (email) values ('new@test.invalid')"; [ "$(db target postgres -c 'select count(*) from public.profiles')" = 5 ] || bad "a new account gets no profile"
ok "gives the same tables, records, rules and rights, without doubled profiles, and people can sign up again"
refuses recover live; shows "nothing was done"; ok "is refused for a database that holds anything"
refuses env PGHOST=db.example.invalid PGUSER=postgres bash scripts/backup/recover.sh "$t/opened"; shows "certificate"; ok "is refused without the certificate of the server"
echo "BACKUP TESTS PASSED on $("$PG_BIN/postgres" --version)"
