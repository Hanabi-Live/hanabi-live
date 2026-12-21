#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck source=../lib/check-flag.sh
source "$DIR/../lib/check-flag.sh"

cd "$REPO_ROOT"

temporary=$(mktemp)
trap 'rm -f "$temporary"' EXIT
status=0

# The data package imports the game library's schemas, so the game library's module comes first.
for target in "packages/game/src/generated/protocol.ts --game" "packages/data/src/generated/protocol.ts"; do
  read -r output flag <<< "$target"
  (
    cd "$REPO_ROOT/server/protocol"
    cargo run --quiet --locked --bin generate -- ${flag:+"$flag"}
  ) \
    | bunx --bun --no-install prettier --stdin-filepath "$output" > "$temporary"
  update_file "$output" "$temporary" || status=1
done

if ((status != 0)); then
  echo "Wire contracts are stale. Run: bash scripts/dev/generate-protocol.sh" >&2
fi
exit "$status"
