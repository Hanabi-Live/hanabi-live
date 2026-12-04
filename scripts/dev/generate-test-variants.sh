#!/usr/bin/env bash

# Writes the catalog entries of the variants that the TypeScript tests use. Add a recipe to
# "packages/game/test/testRecipes.txt" when a test needs its variant. With "--check", it fails when
# the entries are out of date.

set -o errexit -o nounset -o pipefail

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
REPO_ROOT="$DIR/../.."
OUTPUT="packages/game/test/testVariants.json"

cd "$REPO_ROOT"

if (($# > 1)) || [[ ${1:-} != "" && ${1:-} != --check ]]; then
  echo "Usage: $0 [--check]" >&2
  exit 1
fi

temporary=$(mktemp)
trap 'rm -f "$temporary"' EXIT

(
  cd "$REPO_ROOT/server/engine"
  cargo run --quiet --locked --example test_variants
) \
  | bunx --bun --no-install prettier --stdin-filepath "$OUTPUT" > "$temporary"

if [[ ${1:-} == --check ]]; then
  if ! diff -u "$OUTPUT" "$temporary"; then
    echo "The test variants are stale. Run: bash scripts/dev/generate-test-variants.sh" >&2
    exit 1
  fi
else
  cp "$temporary" "$OUTPUT"
fi
