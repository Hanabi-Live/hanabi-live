#!/usr/bin/env bash

# This file is sourced, so it must not overwrite the caller's "DIR".
LOCALHOST_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)

# Import the localhost port.
# shellcheck source=../lib/env.sh
source "$LOCALHOST_DIR/../lib/env.sh"
if [[ -z ${LOCALHOST_PORT-} ]]; then
  LOCALHOST_PORT=8081
fi

# Sends a request to the path "$1" of the server's localhost port. The other arguments go to curl.
function admin_request {
  local url="http://localhost:$LOCALHOST_PORT/$1"
  shift
  # Omit --fail to preserve HTTP error bodies; check the status below for a nonzero exit.
  local response status
  if response=$(curl --silent --show-error --location --write-out $'\n%{http_code}' "$url" "$@"); then
    status=${response##*$'\n'}
    printf '%s\n' "${response%$'\n'*}"
    if ((status >= 400)); then
      printf 'Admin request failed with HTTP status: %s\n' "$status" >&2
      return 22
    fi
  else
    return "$?"
  fi
}
