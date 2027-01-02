#!/bin/bash
# Saves an encrypted copy of COSIT's live database on this computer, after restoring it into a throwaway database and comparing the two.
# It only reads from live. How to install and use it: docs/engineering/RUNBOOK.md, "Back up and restore".
#   cosit-backup.sh run [--if-due]                     back up now, or only if the last good backup is 20 hours old
#   cosit-backup.sh check [--try file.sql]... [file]   open a saved backup with the private key, restore and compare it. --try runs SQL on the copy
#   cosit-backup.sh open <new folder> [file]           opens a saved backup into a folder, to bring the data back. It is readable there
#   cosit-backup.sh status                             what exists
#   cosit-backup.sh watch                              shows an alert when there is no good backup of the last 30 hours
# Works with the bash 3.2 of macOS. Messages name tables and numbers, never records.
set -euo pipefail
umask 077
export LC_ALL=C COPYFILE_DISABLE=1
here=$(cd "$(dirname "$0")" && pwd)
home=${COSIT_BACKUP_HOME:-$(dirname "$here")}
case "$home" in /?*) ;; *) echo "COSIT_BACKUP_HOME must be a full path to a folder." >&2; exit 1 ;; esac
state=$home/state log=$home/backup.log
structure=$here/structure.sql
[ -f "$structure" ] || structure=$here/../../supabase/tests/structure.sql # when it runs from the repository
# What the terminal has set for another database must not count here.
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD PGPASSFILE PGSSLMODE PGSSLROOTCERT PGDATABASE PGUSER PGHOST PGPORT

# A full disk must not silence anything, so a message that cannot be written down is still shown.
say() { echo "$*"; { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*" >> "$log"; } 2> /dev/null || true; }
fail() { say "FAILED: $*"; exit 1; }
age_of() { # <file with a time>: seconds since then. A huge number if there is none, or if the clock was wrong and it lies in the future
  local then=0 now; now=$(date +%s); [ ! -s "$1" ] || then=$(sed -n 1p "$1")
  case "$then" in "" | *[!0-9]*) then=0 ;; esac
  [ "$then" -le $((now + 300)) ] || then=0
  echo $((now - then))
}
days() { # <file with a time>
  if [ -s "$1" ]; then echo "$(($(age_of "$1") / 86400)) days ago"; else echo "never"; fi
}
# Each kind of alert at most once in 12 hours, so that alerts stay worth reading and none hides another.
alert() { # <kind> <message>
  say "ALERT: $2"
  if [ "$(age_of "$state/alert-$1")" -lt 43200 ]; then return 0; fi
  show_alert "$2"
  { date +%s > "$state/alert-$1"; } 2> /dev/null || true
}
show_alert() {
  command -v osascript > /dev/null || return 0
  osascript -e 'on run argv' -e 'display alert "COSIT backup" message (item 1 of argv) as critical giving up after 36000' -e 'end run' "$1" > /dev/null 2>&1 &
}

setting() { sed -n "s/^$1=//p" "$home/config" | tail -1; }
load_config() {
  [ -f "$home/config" ] || { alert setup "There is no $home/config. Run install.sh."; exit 1; }
  mkdir -p "$state"
  host=$(setting HOST) port=$(setting PORT) user=$(setting DBUSER) database=$(setting DATABASE) ca=$(setting CA_FILE)
  recipient=$(setting RECIPIENT) second=$(setting SECOND_FOLDER) pg=$(setting PG_BIN) age_bin=$(setting AGE_BIN)
  pg=${pg:-$home/tools/pgsql/bin} age_bin=${age_bin:-$home/tools/age}
}
need_tools() {
  local tool
  for tool in "$pg/psql" "$pg/pg_dump" "$pg/pg_dumpall" "$pg/pg_restore" "$pg/initdb" "$pg/pg_ctl" "$age_bin/age" "$age_bin/age-keygen"; do
    [ -x "$tool" ] || fail "$tool is missing."
  done
}

# ---------- one at a time, never for ever, nothing left behind ----------
# A run keeps readable data in a folder in /tmp. Its name belongs to this installation, so that one never removes the folder of another.
mine=cosit-backup-$(printf %s "$home" | cksum | cut -d' ' -f1)
remove_work() {
  local d
  for d in /tmp/"$mine".??????; do
    [ -d "$d" ] && [ -O "$d" ] && [ ! -L "$d" ] || continue
    [ ! -d "$d/db" ] || "$pg/pg_ctl" -D "$d/db" -m immediate stop > /dev/null 2>&1 || true
    rm -r "${d:?}"
  done
  find "$home" -maxdepth 1 -type f -name 'live-*.tar.age.partial' -delete
}
stale() { # the lock belongs to a run that was killed
  [ -d "$state/lock" ] || return 1
  # Just made: its number is not written yet.
  if [ ! -s "$state/lock/pid" ]; then [ -n "$(find "$state/lock" -prune -mmin +2)" ]; return; fi
  ! kill -0 "$(cat "$state/lock/pid")" 2> /dev/null || [ -n "$(find "$state/lock" -prune -mmin +180)" ]
}
unlock() { rm -f "${state:?}/lock/pid"; rmdir "$state/lock" 2> /dev/null || true; }
# Call it between "set +e" and "set -e": after "||" or "if", bash would switch "set -e" off inside the command too, and errors would pass.
limited() { # <minutes> <command>: runs it in a process group of its own and ends the group when the time is over
  local end=$(($(date +%s) + $1 * 60)) code=0; shift
  # Only one at a time may remove an old lock, and it looks again first: another run may have taken over in between.
  if stale; then
    [ -z "$(find "$state" -maxdepth 1 -name takeover -mmin +10)" ] || rmdir "$state/takeover" 2> /dev/null
    if mkdir "$state/takeover" 2> /dev/null; then if stale; then unlock; fi; rmdir "$state/takeover"; fi
  fi
  mkdir "$state/lock" 2> /dev/null || { say "Another run is still working. Nothing was done."; exit 4; }
  echo $$ > "$state/lock/pid"
  child=
  trap 'code=$?; [ -z "$child" ] || kill -KILL -- "-$child" 2> /dev/null || true; remove_work; unlock; exit $code' EXIT
  trap 'exit 130' INT TERM HUP
  remove_work
  work=$(mktemp -d "/tmp/$mine.XXXXXX") || exit 1
  if command -v caffeinate > /dev/null; then caffeinate -i -w $$ & fi
  set -m
  (set -e; "$@") < /dev/null &
  child=$!
  set +m
  while kill -0 "$child" 2> /dev/null; do
    if [ "$(date +%s)" -ge "$end" ]; then say "FAILED: stopped, because it took too long."; exit 5; fi
    sleep 1
  done
  wait "$child" || code=$?
  child=
  return $code
}

# ---------- restore into a throwaway database on this computer, and compare ----------
restored() { "$pg/psql" -XAtq -F ' ' -h "$work" -p 55499 -U restorer -d restored "$@"; }
# Expects dump, roles.sql and manifest in <folder>. Leaves the restored database running.
compare() { # <folder>
  local errors
  "$pg/initdb" -D "$work/db" -U restorer -A trust -E UTF8 --locale=C > /dev/null
  "$pg/pg_ctl" -D "$work/db" -l "$work/db.log" -o "-p 55499 -k $work -c listen_addresses='' -c fsync=off" -w start > /dev/null
  # Some of Supabase's own roles cannot be created outside Supabase. What COSIT needs of them, the comparison notices.
  "$pg/psql" -qX -h "$work" -p 55499 -U restorer -d postgres -f "$1/roles.sql" > /dev/null 2>&1 || true
  # As on Supabase, where postgres owns the database and may therefore create tables in public.
  "$pg/psql" -qX -v ON_ERROR_STOP=1 -h "$work" -p 55499 -U restorer -d postgres -c "create database restored owner postgres" > /dev/null
  # Supabase's vault extension does not exist outside Supabase. COSIT keeps nothing in it.
  "$pg/pg_restore" -l "$1/dump" > "$work/list.all"
  grep -viE 'supabase_vault| vault |SCHEMA - vault' "$work/list.all" > "$work/list"
  "$pg/pg_restore" -h "$work" -p 55499 -U restorer -d restored -L "$work/list" "$1/dump" 2> "$work/restore.err" || true
  # The messages themselves can quote records, so only the names of the parts are shown.
  errors=$(grep -c '^pg_restore: error' "$work/restore.err" || true)
  if [ "$errors" != 0 ]; then
    say "$errors errors while restoring, in:"
    sed -n -e 's/^Command was: \(.\{1,100\}\).*/  \1/p' -e 's/^pg_restore: error: COPY failed for table "\([^"]*\)".*/  the records of \1/p' "$work/restore.err" | sort -u | sed -n 1,20p | while IFS= read -r line; do say "$line"; done
  fi
  restored -v ON_ERROR_STOP=1 -f "$here/contents.sql" -f "$structure" > "$work/manifest.restored"
  grep -q '^policies ' "$work/manifest.restored"
  awk -f "$here/differences.awk" "$1/manifest" "$work/manifest.restored" > "$work/differences"
  # Names only, no numbers.
  if [ -s "$work/differences" ]; then
    say "The restored copy differs, in:"
    sort -u "$work/differences" | sed -n 1,20p | while IFS= read -r line; do say "  $line"; done
    return 1
  fi
  [ "$errors" = 0 ]
}
records() { awk '$1 == "rows" { n++; s += $3 } END { printf "%d tables, %d records", n, s }' "$1"; }

# ---------- run ----------
connect() { # the settings for live
  export PGHOST=$host PGPORT=$port PGUSER=$user PGDATABASE=$database PGCONNECT_TIMEOUT=30 PGAPPNAME=cosit-backup
  case "$host" in
    /* | localhost | 127.0.0.1) return 0 ;; # a test database on this computer
  esac
  # The server must prove that it is Supabase. There is no weaker way round.
  [ -s "$ca" ] || fail "Supabase's certificate (CA_FILE in $home/config) is missing."
  export PGSSLMODE=verify-full PGSSLROOTCERT=$ca PGPASSFILE=$work/pgpass
  # In a file that only this user can read, never in a command line. psql expects : and \ with a \ before them.
  printf '%s:%s:*:%s:' "$host" "$port" "$user" > "$work/pgpass"
  security find-generic-password -s cosit-backup -a "$user" -w 2> /dev/null | sed 's/[\\:]/\\&/g' >> "$work/pgpass" || fail "The database password is not in the keychain."
}
take() {
  local name file good=1
  name=live-$(date -u +%Y%m%dT%H%M%SZ)
  mkdir "$work/live"
  connect
  # The list and the dump see the same moment, also while people save: pg_dump uses the snapshot of this transaction. A failed \! does not
  # stop psql, so the result of pg_dump is checked by hand.
  export COSIT_DUMP=$work/live/dump COSIT_PG_DUMP=$pg/pg_dump
  cat > "$work/take.sql" <<SQL
\set ON_ERROR_STOP on
begin transaction isolation level repeatable read, read only;
set local statement_timeout = 0;
set local idle_in_transaction_session_timeout = 0;
select pg_catalog.pg_export_snapshot() as snapshot \gset
\setenv COSIT_SNAPSHOT :snapshot
\o '$work/live/manifest'
\set before sequence-before
\i '$here/sequences.sql'
\unset before
\! "\$COSIT_PG_DUMP" --format=custom --no-password --lock-wait-timeout=60000 --snapshot="\$COSIT_SNAPSHOT" --file="\$COSIT_DUMP"
\if :SHELL_ERROR
  do 'begin raise exception ''pg_dump failed''; end';
\endif
\i '$here/contents.sql'
\i '$structure'
\o
commit;
SQL
  "$pg/psql" -XAtq -F ' ' --no-password -f "$work/take.sql" > /dev/null 2> "$work/take.err" || fail "The copy could not be taken. $(tail -1 "$work/take.err" | cut -c1-300)"
  "$pg/pg_dumpall" --roles-only --no-role-passwords --no-password --file="$work/live/roles.sql" 2> "$work/take.err" || fail "The roles could not be read. $(tail -1 "$work/take.err" | cut -c1-300)"
  rm -f "$work/pgpass"
  [ -s "$work/live/dump" ] && grep -q '^rows auth.users ' "$work/live/manifest" && grep -q '^policies ' "$work/live/manifest" || fail "The copy is incomplete."

  # As a background job, so that "set -e" stays on inside.
  (compare "$work/live") &
  wait $! || good=0
  file=$name.tar.age
  [ $good = 1 ] || file=$name.UNVERIFIED.tar.age

  # Encrypted for the owner's key and for a key that lives only until the next lines have proven that the file can be opened.
  echo "$name" > "$work/live/name"
  tar -cf "$work/bundle.tar" -C "$work/live" name dump roles.sql manifest
  "$age_bin/age-keygen" -o "$work/once.key" 2> /dev/null
  "$age_bin/age" -r "$recipient" -r "$("$age_bin/age-keygen" -y "$work/once.key")" -o "$home/$file.partial" "$work/bundle.tar" || fail "The copy could not be encrypted."
  "$age_bin/age" -d -i "$work/once.key" "$home/$file.partial" | cmp -s - "$work/bundle.tar" || fail "The encrypted file could not be opened again."
  rm -f "$work/once.key"
  (cd "$home" && shasum -a 256 "$file.partial" | sed 's/\.partial$//' > "$file.sha256" && mv "$file.partial" "$file")
  if [ $good = 0 ]; then
    # Kept, because it may be all there is, but it never counts. Only the newest three of these stay.
    newest 'live-*.UNVERIFIED.tar.age' | tail -n +4 | while IFS= read -r old; do rm -f "${home:?}/${old:?}" "${home:?}/${old:?}.sha256"; done
    say "Kept as $file, NOT VERIFIED."
    return 3
  fi
  date +%s > "$state/last-good"
  say "BACKUP OK: $file, $(records "$work/live/manifest"), restored and compared."
  copy_to_second || good=0
  if shrank "$work/live/manifest"; then
    alert shrank "Live has far fewer records than before. If you did not expect that, stop and look at live. Old backups are not deleted until you have opened the newest one with: cosit-backup.sh check"
  else
    main_counts "$work/live/manifest" > "$state/records"
    expire $good
  fi
  [ $good = 1 ]
}
newest() { # <pattern> [folder]: names, newest first. The name holds the time
  (cd "${2:-$home}" && find . -maxdepth 1 -type f -name "$1" | sed 's|^\./||' | sort -r)
}
good_ones() { newest 'live-*.tar.age' "${1:-$home}" | grep -v UNVERIFIED || true; }
# Every good backup that the second folder lacks, so that a folder that was away for a while catches up.
copy_to_second() {
  local f
  [ -n "$second" ] || return 0
  for f in $(good_ones); do
    [ ! -f "$second/$f" ] || continue
    if [ -d "$second" ] && cp -p "$home/$f.sha256" "$second/" 2> /dev/null && cp -p "$home/$f" "$second/$f.partial" 2> /dev/null && cmp -s "$home/$f" "$second/$f.partial" && mv "$second/$f.partial" "$second/$f"; then continue; fi
    rm -f "${second:?}/${f:?}.partial" 2> /dev/null || true
    alert second "The second copy could not be saved in $second."
    return 1
  done
}
main_counts() { grep -E '^rows (auth\.users|public\.(companies|contacts|jobs|submissions)) ' "$1" | cut -d' ' -f2,3; }
# Accounts or a main table lost more than half since the last good backup: perhaps live was emptied, and the old copies are needed.
shrank() { # <manifest>
  [ -s "$state/records" ] || return 1
  main_counts "$1" | awk 'NR == FNR { before[$1] = $2; next } { now[$1] = $2 } END { for (t in before) if (now[t] * 2 < before[t]) bad = 1; exit !bad }' "$state/records" -
}
# Backups older than 30 days go, but never the newest three, never the one that was last opened with the private key, and none at all while no
# such test is younger than 35 days: a lost key would make the newer ones useless.
expire() { # <1 if the second folder has every copy>
  local folder folders old before
  if [ "$(age_of "$state/last-check")" -gt 3024000 ]; then
    alert key "No backup was opened with your private key in the last 35 days. Run: cosit-backup.sh check. Until then, old backups are not deleted."
    return 0
  fi
  # By the time in the name: a copy or a cloud folder can change the time of a file. First the way of macOS, then that of Linux.
  before=live-$(date -u -v-30d +%Y%m%dT%H%M%SZ 2> /dev/null || date -u -d '30 days ago' +%Y%m%dT%H%M%SZ)
  folders=("$home")
  [ -z "$second" ] || [ "$1" != 1 ] || folders+=("$second")
  for folder in "${folders[@]}"; do
    { good_ones "$folder" | tail -n +4; newest 'live-*.UNVERIFIED.tar.age' "$folder"; } | while IFS= read -r old; do
      [ "$old" != "$(sed -n 2p "$state/last-check")" ] && [[ "$old" < "$before" ]] || continue
      rm -f "${folder:?}/${old:?}" "${folder:?}/${old:?}.sha256"
      say "Deleted $folder/$old, older than 30 days."
    done
  done
}
run() {
  local code=0
  if [ "${1:-}" = --if-due ] && fresh 72000; then exit 0; fi
  set +e; limited 30 take; code=$?; set -e
  if [ $code = 3 ]; then alert differs "The newest backup could not be restored without differences. Older good ones are still there. See $log"
  elif [ $code != 0 ]; then watch; fi
  status
  return $code
}

# ---------- check and open: with the owner's private key ----------
pick() { # [file]: sets file, a name in the backup folder or a full path, such as one in the second folder
  file=${1:-$(good_ones | sed -n 1p)}
  case "$file" in /*) ;; *) file=$home/$file ;; esac
  [ -f "$file" ] || { echo "There is no such backup: $file"; exit 1; }
}
ask_key() {
  if [ -t 0 ]; then printf 'Private key from your password manager, the line that starts with AGE-SECRET-KEY (nothing appears): '; IFS= read -rs key; echo; else IFS= read -r key; fi
}
decrypt() { # <folder>: opens $file with $key into it. The key goes through a pipe and is never written down
  local name; name=$(basename "$file")
  (cd "$(dirname "$file")" && shasum -a 256 -c "$name.sha256" > /dev/null 2>&1) || fail "$name is damaged or incomplete."
  printf '%s\n' "$key" | "$age_bin/age" -d -i - "$file" 2> /dev/null > "$work/bundle.tar" || fail "This key does not open $name."
  tar -xf "$work/bundle.tar" -C "$1"
  # So that nobody can pass an old backup off as a new one.
  case "$name" in "$(cat "$1/name")".*) ;; *) fail "$name holds another backup." ;; esac
}
check() {
  local file="" key code name
  try=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --try) [ -f "${2:-}" ] || { echo "No such file: ${2:-}"; exit 1; }; try+=("$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"); shift ;;
      *) file=$1 ;;
    esac
    shift
  done
  pick "$file"; name=$(basename "$file")
  ask_key
  set +e; limited 30 open_and_compare; code=$?; set -e
  [ $code = 0 ] || { echo "CHECK FAILED"; exit 1; }
  case "$file" in *UNVERIFIED*) ;; "$home/$name")
    { date +%s; echo "$name"; } > "$state/last-check"
    # Whoever ran this has just seen the numbers of the newest backup, so later ones are compared with them.
    if [ "$name" = "$(good_ones | sed -n 1p)" ]; then cp "$work/records" "$state/records"; fi ;;
  esac
  say "CHECK OK: $name was opened with the private key, restored and compared."
  [ ! -f "$work/try.failed" ] || { say "But a file given with --try FAILED on the copy. Do not run it on live."; exit 1; }
}
open_and_compare() {
  local f
  mkdir "$work/live"
  decrypt "$work/live"
  compare "$work/live"
  main_counts "$work/live/manifest" > "$work/records"
  echo "Inside: $(records "$work/live/manifest"). In the main tables:"
  sed 's/^/  /' "$work/records"
  for f in ${try[@]+"${try[@]}"}; do
    echo "--- trying $(basename "$f") on the copy, as postgres. Live is not touched."
    # The trial scripts in supabase/release end with an error on purpose, so that nothing is saved. Short messages quote no records.
    if "$pg/psql" -qXAt -v ON_ERROR_STOP=1 -v VERBOSITY=terse -h "$work" -p 55499 -U postgres -d restored -f "$f" > "$work/try.out" 2>&1 || grep -q 'TRIAL OK, nothing saved' "$work/try.out"; then echo "--- it worked:"
    else echo "--- IT FAILED:"; : > "$work/try.failed"; fi
    tail -6 "$work/try.out" | cut -c1-300
  done
}
unpack() { mkdir "$work/live"; decrypt "$work/live"; }
open() {
  local file key code into=${1:-}
  case "$into" in /*) ;; *) echo "Give the full path of a new folder."; exit 1 ;; esac
  pick "${2:-}"
  mkdir "$into"
  ask_key
  set +e; limited 30 unpack; code=$?; set -e
  [ $code = 0 ] || { rmdir "$into" 2> /dev/null || true; exit 1; }
  # Only now, so that no readable records stay behind when the file is refused.
  mv "$work/live"/* "$into/"
  echo "Opened $(basename "$file") in $into. It is readable there: delete the folder when you are done."
}

# ---------- status and watch ----------
fresh() { [ "$(age_of "$state/last-good")" -lt "$1" ] && [ -n "$(good_ones)" ]; } # <seconds>
status() {
  local hours="no good backup yet" copies="ONE COPY ONLY, on this computer" good there
  good=$(good_ones | grep -c . || true)
  [ ! -s "$state/last-good" ] || [ "$good" = 0 ] || hours="last good backup $(($(age_of "$state/last-good") / 3600)) hours ago"
  if [ -n "$second" ]; then
    there=0; [ ! -d "$second" ] || there=$(good_ones "$second" | grep -c . || true)
    copies="in the second folder: $there"
  fi
  echo "$hours · good ones: $good · opened with your key: $(days "$state/last-check") · $copies"
}
watch() {
  if ! fresh 108000; then alert old "There is no good backup of the last 30 hours. See $log"; fi
}
# Started by the installer through the schedule, because macOS can forbid there what works in Terminal.
test_alert() {
  local folder="There is no second folder."
  if [ -n "$second" ]; then
    folder="The second folder CANNOT be used from the schedule: allow it in System Settings, Privacy & Security, or choose another."
    if { : > "$second/cosit-test.partial"; } 2> /dev/null; then rm -f "${second:?}/cosit-test.partial"; folder="The second folder works."; fi
  fi
  show_alert "This is a test. You will see a message like this when a backup fails. $folder"
}

command=${1:-}; [ $# = 0 ] || shift
case "$command" in
  run | check | open) load_config; need_tools; "$command" "$@" ;;
  status | watch) load_config; "$command" ;;
  test-alert) load_config; test_alert ;;
  clean) load_config; limited 1 true ;;
  *) sed -n '2,8p' "$0" | cut -c3-; exit 1 ;;
esac
