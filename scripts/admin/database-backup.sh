#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail
umask 077

# Redirect all output to syslog (but skip this if we are on Windows).
# https://www.urbanautomaton.com/blog/2014/09/09/redirecting-bash-script-output-to-syslog/
if uname -a | grep -v MINGW64 > /dev/null 2>&1; then
  exec 1> >(logger -s -t "$(basename "$0")") 2>&1
fi

# Get the directory of this script:
# https://stackoverflow.com/questions/59895/getting-the-source-directory-of-a-bash-script-from-within
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
REPO_ROOT=$(cd -- "$DIR/../.." &> /dev/null && pwd)

# Get the name of the repository:
# https://stackoverflow.com/questions/23162299/how-to-get-the-last-part-of-dirname-in-bash/23162553
REPO_NAME="$(basename "$REPO_ROOT")"

# Configuration
BACKUPS_DIR="$REPO_ROOT/backups"
FILENAME=$REPO_NAME-$(date +%s).sql.zst # "date +%s" returns the epoch timestamp.

# shellcheck source=../lib/database.sh
source "$REPO_ROOT/scripts/lib/database.sh"

# Failures only reach syslog otherwise, where nobody will see them.
function report_failure {
  local status=$1 reason=${FAILURE:-"The cause is unknown."}
  if [[ -z ${DISCORD_TOKEN-} || -z ${DISCORD_CHANNEL_WEBSITE_DEVELOPMENT-} ]]; then
    echo "Discord is not configured, so this failure was not reported." >&2
    return
  fi
  # Shorten, then escape the reason for JSON.
  reason=${reason:0:300}
  reason=${reason//\\/\\\\}
  reason=${reason//\"/\\\"}
  reason=${reason//[$'\t\n\r']/ }
  # Send the token on stdin so that it does not appear in the process list.
  printf 'header = "Authorization: Bot %s"\n' "$DISCORD_TOKEN" \
    | curl --silent --show-error --fail --output /dev/null --max-time 15 --config - \
      --header "Content-Type: application/json" \
      --data "{\"content\":\"The database backup failed with exit code $status: $reason\\nCheck the logs with: \`journalctl -t database-backup.sh\`\"}" \
      "https://discord.com/api/v10/channels/$DISCORD_CHANNEL_WEBSITE_DEVELOPMENT/messages" \
    || echo "Failed to report the backup failure to Discord." >&2
}

# Expected failures explain themselves. Others are named by the ERR trap, which records commands as
# written, without expanding variables, so no secrets reach the alert.
FAILURE=""
function fail {
  FAILURE=$1
  echo "$1" >&2
  exit 1
}
set -o errtrace
trap 'FAILURE=${FAILURE:-"Line $LINENO failed: $BASH_COMMAND"}' ERR

PARTIAL_PATH=""
function on_exit {
  local status=$?
  if [[ -n $PARTIAL_PATH ]]; then
    rm -f -- "$PARTIAL_PATH"
  fi
  if ((status != 0)); then
    report_failure "$status"
  fi
}
trap on_exit EXIT
trap 'FAILURE="The backup was interrupted."; exit 130' INT
trap 'FAILURE="The backup was terminated."; exit 143' TERM

mkdir -p "$BACKUPS_DIR"
MAX_BACKUP_KB=""
if uname -a | grep -v MINGW64 > /dev/null 2>&1; then
  exec 9> "$BACKUPS_DIR/.backup.lock"
  if ! flock -n 9; then
    fail "Another database backup is already running."
  fi
  AVAILABLE_KB=$(df -Pk "$BACKUPS_DIR" | awk 'NR == 2 { print $4 }')
  # Leave at least 1 GiB for PostgreSQL and application writes.
  MAX_BACKUP_KB=$((AVAILABLE_KB - 1048576))
  if ((MAX_BACKUP_KB <= 0)); then
    fail "Not enough disk space for a backup while preserving 1 GiB of free space."
  fi
fi

# How long the database keeps chat messages, as a PostgreSQL interval.
CHAT_RETENTION="6 months"

# Delete older chat in small batches, so that no single transaction holds many row locks or much WAL.
function delete_old_chat {
  local table=$1 cutoff deleted total=0 batches=0
  # Fix the cutoff once so that every batch uses the same boundary.
  cutoff=$(sql --set=retention="$CHAT_RETENTION" <<< "SELECT NOW() - :'retention'::interval")
  echo "Deleting $table messages sent before: $cutoff"
  while true; do
    deleted=$(
      sql --set=table="$table" --set=cutoff="$cutoff" << 'SQL'
WITH deleted AS (
  DELETE FROM :"table"
  WHERE ctid = ANY(ARRAY(
    SELECT ctid FROM :"table"
    WHERE datetime_sent < :'cutoff'
    LIMIT 10000
  ))
  RETURNING 1
)
SELECT COUNT(*) FROM deleted;
SQL
    )
    if ((deleted == 0)); then
      break
    fi
    total=$((total + deleted))
    batches=$((batches + 1))
    if ((batches % 100 == 0)); then
      echo "Deleted $total $table messages so far; vacuuming."
      sql --command="VACUUM $table"
    fi
  done
  if ((total > 0)); then
    sql --command="VACUUM (ANALYZE) $table"
  fi
  local messages="messages"
  if ((total == 1)); then
    messages="message"
  fi
  echo "Deleted $total $table $messages older than $CHAT_RETENTION."
}
delete_old_chat lobby_chat
delete_old_chat table_chat

PARTIAL_PATH=$(mktemp "$BACKUPS_DIR/.$FILENAME.XXXXXX.partial")

function compress_dump {
  if [[ -n $MAX_BACKUP_KB ]]; then
    # Bash uses KiB for this limit unless POSIXLY_CORRECT is set.
    unset POSIXLY_CORRECT || return
    ulimit -f "$MAX_BACKUP_KB" || return
  fi
  # zstd uses about a ninth of the CPU time of gzip for a file of the same size. It uses one core at a
  # low priority, so that the server keeps the other core for players.
  nice zstd -3 --threads=1 --quiet --stdout
}

echo "Streaming a compressed database backup..."
if ! PGPASSWORD="$DB_PASSWORD" pg_dump --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$DB_NAME" \
  | compress_dump > "$PARTIAL_PATH"; then
  fail "pg_dump or compression failed; the incomplete file was removed."
fi
zstd --test --quiet "$PARTIAL_PATH"
mv -- "$PARTIAL_PATH" "$BACKUPS_DIR/$FILENAME"
echo "Completed database backup: $FILENAME"

KEEP_LOCAL_BACKUPS=2 # Google Drive keeps the history.

# Delete all but the newest local backups. The names contain fixed-width epoch timestamps, so the
# glob lists them from oldest to newest. Incomplete backups are hidden and do not match.
function delete_old_local_backups {
  local backups=("$BACKUPS_DIR/$REPO_NAME-"*.sql.*)
  local index
  for ((index = 0; index < ${#backups[@]} - KEEP_LOCAL_BACKUPS; index++)); do
    rm -- "${backups[index]}"
    echo "Deleted an old local backup: ${backups[index]}"
  done
}
delete_old_local_backups

# Google Drive holds a restic repository with a snapshot of each day, and a full dump of each month.
# Only a few backups are kept locally, so a backup that is not uploaded is a failure.
if [[ -z ${GOOGLE_DRIVE_SERVICE_ACCOUNT_FILENAME-} || -z ${GOOGLE_DRIVE_PARENT_DIRECTORY_ID-} || -z ${RESTIC_PASSWORD-} ]]; then
  fail "Backups are not configured: set GOOGLE_DRIVE_SERVICE_ACCOUNT_FILENAME, GOOGLE_DRIVE_PARENT_DIRECTORY_ID, and RESTIC_PASSWORD in .env."
fi
for program in rclone restic; do
  if ! command -v "$program" > /dev/null; then
    fail "The $program program is not on the PATH, so the backup was not uploaded."
  fi
done

# rclone reads the remote "drive" from these variables, and restic starts rclone to reach it. Deleted
# files skip the trash, which would still count against the storage quota.
export RCLONE_CONFIG="/dev/null"
export RCLONE_CONFIG_DRIVE_TYPE="drive"
export RCLONE_CONFIG_DRIVE_SCOPE="drive"
export RCLONE_CONFIG_DRIVE_SERVICE_ACCOUNT_FILE="$HOME/.gdrive/$GOOGLE_DRIVE_SERVICE_ACCOUNT_FILENAME"
export RCLONE_CONFIG_DRIVE_ROOT_FOLDER_ID="$GOOGLE_DRIVE_PARENT_DIRECTORY_ID"
export RCLONE_CONFIG_DRIVE_USE_TRASH="false"
export RESTIC_REPOSITORY="rclone:drive:restic"
export RESTIC_PASSWORD
# restic and rclone use one core, so that the server keeps the other one for players.
export GOMAXPROCS=1

# Every snapshot restores the whole database. restic stores only the parts of a dump that are not in
# an earlier snapshot, which is about 35 MB a day, so the repository keeps years of snapshots.
RESTIC_HOST="hanabi-live"
# Older snapshots are kept further apart. Pruning one frees the old versions of rows that change in
# place, such as those of "users", while data that is still in the database is stored only once.
KEEP_SNAPSHOTS=(--keep-daily 30 --keep-weekly 52 --keep-monthly 24 --keep-yearly unlimited)
# The full dumps do not depend on restic, so they still restore the database if its repository is
# damaged or its password is lost.
KEEP_FULL_BACKUPS=3

function snapshot {
  local status=0
  # Exit code 10 means that the repository does not exist yet.
  nice restic cat config > /dev/null 2>&1 || status=$?
  if ((status == 10)); then
    nice restic init
  elif ((status != 0)); then
    fail "Failed to open the restic repository on Google Drive (exit code $status)."
  fi
  # restic saves no snapshot when the command fails. It needs the plain SQL to find the parts that
  # an earlier snapshot already has.
  nice restic backup --quiet --host "$RESTIC_HOST" --stdin-filename "$REPO_NAME.sql" \
    --stdin-from-command -- zstd --decompress --stdout --quiet "$BACKUPS_DIR/$FILENAME"
  echo "Saved a snapshot in the restic repository."
  nice restic forget --quiet --host "$RESTIC_HOST" "${KEEP_SNAPSHOTS[@]}" --prune
  # Each day reads a different 28th of the stored data, so that every part is checked each month.
  local day
  day=$(date +%-d)
  nice restic check --quiet --read-data-subset="$(((day - 1) % 28 + 1))/28"
}
snapshot

# Upload a full dump on the first day of each month, and when there is none yet. Its name contains a
# fixed-width epoch timestamp, so sorted names list the dumps from oldest to newest.
function upload_full_backup {
  local fulls index
  rclone mkdir drive:full
  mapfile -t fulls < <(rclone lsf --files-only drive:full | sort)
  if [[ $(date +%-d) != 1 && ${#fulls[@]} -gt 0 ]]; then
    return
  fi
  nice rclone copyto "$BACKUPS_DIR/$FILENAME" "drive:full/$FILENAME"
  echo "Uploaded a full backup to Google Drive: $FILENAME"
  fulls+=("$FILENAME")
  for ((index = 0; index < ${#fulls[@]} - KEEP_FULL_BACKUPS; index++)); do
    rclone deletefile "drive:full/${fulls[index]}"
    echo "Deleted an old full backup from Google Drive: ${fulls[index]}"
  done
}
upload_full_backup
