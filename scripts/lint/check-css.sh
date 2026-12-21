#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

# Get the directory of this script:
# https://stackoverflow.com/questions/59895/getting-the-source-directory-of-a-bash-script-from-within
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
REPO_ROOT=$(cd -- "$DIR/../.." &> /dev/null && pwd)

# Minify the CSS bundle as the client build does, which fails on any CSS that the minifier cannot
# parse.
OUTPUT_DIR=$(mktemp -d)
trap 'rm -rf "$OUTPUT_DIR"' EXIT
bun "$REPO_ROOT/packages/scripts/src/buildCss.ts" "$OUTPUT_DIR/main.min.css"

# The rules of the stylesheets, and the classes that the code uses.
bun "$REPO_ROOT/packages/scripts/src/checkCss.ts"
