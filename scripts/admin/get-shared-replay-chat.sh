#!/usr/bin/env bash

# Print the chat history for a shared replay.

set -o errexit -o nounset -o pipefail

if [[ $# -ne 1 || ! $1 =~ ^[1-9][0-9]*$ ]]; then
  echo "usage: $(basename "$0") [shared replay table ID]"
  exit 1
fi
TABLE_ID=$1

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck source=../lib/database.sh
source "$DIR/../lib/database.sh"

sql --set=table_id="$TABLE_ID" << 'SQL'
SELECT
  '[' || to_char(table_chat.datetime_sent AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '] '
  || COALESCE(users.username, 'Server')
  || ': ' || table_chat.message
FROM table_chat
LEFT JOIN users ON users.id = table_chat.user_id
WHERE table_chat.table_id = :'table_id'
ORDER BY table_chat.datetime_sent, table_chat.id;
SQL
