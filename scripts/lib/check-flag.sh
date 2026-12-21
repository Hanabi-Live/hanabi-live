# Source this file in a script that writes a file, or with "--check", checks it. It sets
# "REPO_ROOT", and sets "CHECK" to "--check" or to nothing. It exits for any other argument.

# This file is sourced, so it must not overwrite the caller's "DIR".
LIB_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck disable=SC2034 # The scripts that source this file use it.
REPO_ROOT=$(cd -- "$LIB_DIR/../.." &> /dev/null && pwd)

if (($# > 1)) || [[ ${1:-} != "" && ${1:-} != --check ]]; then
  echo "Usage: $0 [--check]" >&2
  exit 1
fi
CHECK=${1:-}

# Copies the new contents in "$2" to the file "$1". With "--check", it shows how the file differs
# instead, and fails when it does.
function update_file {
  if [[ $CHECK == --check ]]; then
    diff -u "$1" "$2"
  else
    mkdir -p "$(dirname "$1")"
    cp "$2" "$1"
  fi
}
