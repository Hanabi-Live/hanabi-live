#!/usr/bin/env bash

# Delete a user and every game that they played. The other players of those games lose them too.

set -o errexit -o nounset -o pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $(basename "$0") [username]"
  exit 1
fi

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
source "$DIR/common.sh"
admin_request "http://localhost:$LOCALHOST_PORT/deleteUser" --data-urlencode "username=$1"
