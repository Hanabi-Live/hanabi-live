#!/usr/bin/env bash

# Sets and exports "VERSION" to the revision of the repository. Source this file, or run it to print
# the revision.

set -o errexit -o nounset -o pipefail

# This file is sourced, so it must not overwrite the caller's "DIR" or change its directory.
VERSION_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)

# Embed the source revision so the server can reject clients from a different release.
export VERSION
VERSION=$(git -C "$VERSION_DIR" rev-parse HEAD)
if [[ ! $VERSION =~ ^[a-f0-9]{40}$ ]]; then
  echo "The build revision must be a full lowercase Git SHA." >&2
  exit 1
fi
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  printf '%s\n' "$VERSION"
fi
