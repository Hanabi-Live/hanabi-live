#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

if [[ $# -ne 1 || -z $1 ]]; then
  echo "usage: $(basename "$0") <message>"
  echo "The message explains the downtime to connected users and on Discord."
  exit 1
fi

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
source "$DIR/common.sh"
# The command takes only POST, with the message in the query string.
admin_request "gracefulStop" --request POST --get --data-urlencode "message=$1"
