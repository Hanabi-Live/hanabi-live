#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

# Get the directory of this script:
# https://stackoverflow.com/questions/59895/getting-the-source-directory-of-a-bash-script-from-within
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)

# shellcheck disable=SC1091
source "$DIR/get-version.sh"

VERSION_PATH="$REPO_ROOT/packages/data/src/version.js"
# Write a temporary file and rename it, so that two runs at the same time (such as test suites that
# build the client in parallel) cannot mix their lines.
TEMP_PATH=$(mktemp "$VERSION_PATH.XXXXXX")
printf '// @ts-nocheck\n\nexport const VERSION = "%s";\n' "$VERSION" > "$TEMP_PATH"
chmod 644 "$TEMP_PATH"
mv -- "$TEMP_PATH" "$VERSION_PATH"
