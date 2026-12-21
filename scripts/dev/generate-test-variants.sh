#!/usr/bin/env bash

# Writes the catalog entries of the variants that the TypeScript tests use. Add a recipe to
# "packages/game/test/testRecipes.txt" when a test needs its variant. With "--check", it fails when
# the entries are out of date.

set -o errexit -o nounset -o pipefail

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck source=../lib/check-flag.sh
source "$DIR/../lib/check-flag.sh"
OUTPUT="packages/game/test/testVariants.json"

cd "$REPO_ROOT"

temporary=$(mktemp)
trap 'rm -f "$temporary"' EXIT

(
  cd "$REPO_ROOT/server/engine"
  cargo run --quiet --locked --example test_variants
) \
  | bunx --bun --no-install prettier --stdin-filepath "$OUTPUT" > "$temporary"

if ! update_file "$OUTPUT" "$temporary"; then
  echo "The test variants are stale. Run: bash scripts/dev/generate-test-variants.sh" >&2
  exit 1
fi
