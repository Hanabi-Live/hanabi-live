#!/usr/bin/env bash

# Rename a user. The server checks the new name with the rules of a new account's name.

set -o errexit -o nounset -o pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $(basename "$0") [username] [new username]"
  exit 1
fi

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
source "$DIR/common.sh"
admin_request "http://localhost:$LOCALHOST_PORT/renameUser" \
  --data-urlencode "username=$1" \
  --data-urlencode "newUsername=$2"
