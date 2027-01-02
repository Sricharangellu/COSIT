#!/bin/bash
# Installs the daily backup of the live database on the owner's Mac. The owner runs it, and types the two secrets: the database password goes into
# the Mac's keychain, the private key into the owner's password manager. Run it again after a change to these scripts, or to change a setting.
#   scripts/backup/install.sh                installs, makes a first backup, opens it with the private key, and only then starts the schedule
#   scripts/backup/install.sh --remove       stops the schedule. Backups and settings stay
set -euo pipefail
umask 077
cd "$(dirname "$0")"
to=$HOME/Backups/cosit
agents=$HOME/Library/LaunchAgents
stop() { echo "STOPPED: $*" >&2; exit 1; }
[ "$(uname)" = Darwin ] || stop "this is for the owner's Mac."
[ -t 0 ] || stop "run it in Terminal, because it asks questions."

unload() { local a; for a in cosit-backup cosit-backup-watch; do launchctl bootout "gui/$(id -u)/$a" 2> /dev/null || true; done; }
if [ "${1:-}" = --remove ]; then
  unload; "$to/bin/cosit-backup.sh" clean || true
  rm -f "${agents:?}/cosit-backup.plist" "${agents:?}/cosit-backup-watch.plist"
  echo "The schedule is off. Backups and settings are still in $to."; exit 0
fi

[[ "$(fdesetup status)" == *'FileVault is On'* ]] || stop "turn on FileVault first (System Settings, Privacy & Security). A run keeps readable data on the disk for a moment."
[ -x "$to/tools/pgsql/bin/pg_dump" ] || stop "the programs of Postgres 17 are missing in $to/tools/pgsql/bin."
"$to/tools/pgsql/bin/pg_dump" --version | awk '{ split($3, v, "."); exit !(v[1] == 17 && v[2] >= 6) }' || stop "the programs in $to/tools/pgsql must be Postgres 17.6 or a later 17: older ones can run commands hidden in a backup."
# What runs every day with the live password has been reviewed: it is in dev or main on GitHub, and nobody changed it here.
git fetch -q origin dev main
git diff --quiet HEAD -- . ../../supabase/tests/structure.sql || stop "there are unsaved changes in scripts/backup."
git merge-base --is-ancestor HEAD origin/dev || git merge-base --is-ancestor HEAD origin/main || stop "this branch is not merged. Switch to dev first."
mkdir -p "$to/bin" "$to/tools/age" "$to/state"; chmod 700 "$to"

# The schedule uses this copy and never the repository, where switching a branch would change what runs with the live password.
# Put in place by renaming, so that a run in progress keeps reading its old file.
for f in cosit-backup.sh recover.sh contents.sql sequences.sql differences.awk ../../supabase/tests/structure.sql; do
  cp "$f" "$to/bin/new"; chmod 700 "$to/bin/new"; mv "$to/bin/new" "$to/bin/$(basename "$f")"
done

# The encryption program, from its official release. For a new version, change the version and both checksums together, also in ci.yml.
if ! [ -x "$to/tools/age/age" ]; then
  case "$(uname -m)" in
    arm64) cpu=arm64 sum=e2020b073c44f692685a24d6abc378817eb81ffaaf49fd0531ef8565f767f2f5 ;;
    *) cpu=amd64 sum=1d1e4bc66e1427edad7739ae7616157de0e79db8b6d2a1497d7d9925fb06a539 ;;
  esac
  echo "Downloading age 1.3.2 ..."
  curl -fsSL -o "$to/tools/age.tgz" "https://github.com/FiloSottile/age/releases/download/v1.3.2/age-v1.3.2-darwin-$cpu.tar.gz"
  echo "$sum  $to/tools/age.tgz" | shasum -a 256 -c - > /dev/null || stop "the download is not the expected file."
  tar -xzf "$to/tools/age.tgz" -C "$to/tools"; rm "${to:?}/tools/age.tgz"
fi

old() { [ ! -f "$to/config" ] || sed -n "s/^$1=//p" "$to/config" | tail -1; }
ask() { # <setting> <question> <default>
  local default answer; default=$(old "$1"); default=${default:-$3}
  printf '%s%s: ' "$2" "${default:+ [$default]}" >&2; IFS= read -r answer; printf '%s' "${answer:-$default}"
}
echo; echo "From the live project in Supabase: Connect, Session pooler."
host=$(ask HOST "Host" ""); user=$(ask DBUSER "User (postgres. and the project's id)" "")
[ -n "$host" ] && [ -n "$user" ] || stop "host and user are needed."
echo; echo "From Supabase, Database, Settings, SSL Configuration: download the certificate."
ca=$(ask CA_FILE "Full path of that file" "$HOME/Downloads/prod-ca-2021.crt")
grep -q 'BEGIN CERTIFICATE' "$ca" 2> /dev/null || stop "$ca is not a certificate."
[ "$ca" = "$to/supabase-ca.crt" ] || cp "$ca" "$to/supabase-ca.crt"
echo; echo "A second copy of each encrypted file, for when this Mac is lost: a folder on another disk or in a cloud drive. Empty for none."
second=$(ask SECOND_FOLDER "Full path of that folder" "")
case "$second" in "") ;; /*) [ -d "$second" ] || stop "there is no folder $second." ;; *) stop "that is not a full path." ;; esac

recipient=$(old RECIPIENT)
if [ -z "$recipient" ]; then
  echo; echo "Your private key. Without it nobody can open a backup, not even you. It is shown once and not kept on this Mac."
  key=$("$to/tools/age/age-keygen" 2> /dev/null | grep '^AGE-SECRET-KEY-')
  printf '\n%s\n\n' "$key"
  echo "Save this line in your password manager now, and keep a second copy on paper or in another safe place."
  recipient=$(printf '%s\n' "$key" | "$to/tools/age/age-keygen" -y -); key=
  printf 'Then copy it back from the password manager and paste it here (nothing appears): '; IFS= read -rs again; echo
  [ "$(printf '%s\n' "$again" | "$to/tools/age/age-keygen" -y - 2> /dev/null)" = "$recipient" ] || stop "that is not the same key. Nothing was set up: run this again for a new one."
  again=; clear; printf '\033[3J'
fi
printf '%s\n' "HOST=$host" PORT=5432 "DBUSER=$user" DATABASE=postgres "CA_FILE=$to/supabase-ca.crt" "RECIPIENT=$recipient" "SECOND_FOLDER=$second" > "$to/config"

if ! security find-generic-password -s cosit-backup -a "$user" > /dev/null 2>&1 || [ "$(ask NONE "Type new to replace the saved database password, or press Enter" keep)" = new ]; then
  echo "The password of the live database. It goes into the Mac's keychain (nothing appears while you type):"
  security add-generic-password -U -s cosit-backup -a "$user" -T /usr/bin/security -w
fi

echo; echo "The first backup. It only reads from live."
"$to/bin/cosit-backup.sh" run || stop "the first backup did not work. The schedule was not changed: if there was none, there is still none."
echo; echo "Now open it, as you would after an accident."
"$to/bin/cosit-backup.sh" check || stop "the first backup could not be opened. The schedule was not changed: if there was none, there is still none."

mkdir -p "$agents"
agent() { # <name> <seconds between two starts> <arguments>
  local name=$1 every=$2 a; shift 2
  { echo '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>'
    echo "<key>Label</key><string>$name</string><key>ProgramArguments</key><array><string>/bin/bash</string><string>$to/bin/cosit-backup.sh</string>"
    for a in "$@"; do echo "<string>$a</string>"; done
    echo "</array><key>StartInterval</key><integer>$every</integer><key>RunAtLoad</key><true/><key>AbandonProcessGroup</key><true/><key>ProcessType</key><string>Background</string></dict></plist>"
  } > "$agents/$name.plist"
  plutil -lint "$agents/$name.plist" > /dev/null || stop "$agents/$name.plist is not valid."
  if launchctl bootout "gui/$(id -u)/$name" 2> /dev/null; then sleep 2; fi
  # A run that is being stopped may need a while to clean up.
  for a in 1 2 3 4 5 6 7 8 9 10; do
    if launchctl bootstrap "gui/$(id -u)" "$agents/$name.plist" 2> /dev/null; then return 0; fi
    sleep 3
  done
  stop "macOS did not accept the schedule $name, so it does NOT run now. Run this again."
}
# The message comes from the schedule here too, because macOS can forbid there what works in Terminal.
end_test() { launchctl bootout "gui/$(id -u)/cosit-backup-test" 2> /dev/null || true; rm -f "${agents:?}/cosit-backup-test.plist"; }
trap end_test EXIT
agent cosit-backup-test 86400 test-alert; sleep 3
printf 'A test message should be on the screen now. Do you see it, and does it call the second folder fine, if you chose one? (yes/no) '; read -r seen
end_test
[ "$seen" = yes ] || stop "without the message nobody notices a failed backup, and without the folder there is no second copy. The schedule was not changed."
# Every hour it looks whether a backup is due, so that a Mac that was asleep or offline catches up. The second one only watches the first.
agent cosit-backup 3600 run --if-due
agent cosit-backup-watch 21600 watch
echo; echo "DONE. One backup a day while this Mac is on. Once a month, when it asks: $to/bin/cosit-backup.sh check"
