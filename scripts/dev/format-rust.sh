#!/usr/bin/env bash

# Formats the Rust code, and wraps its comments at the line width. With "--check", it fails when
# the code is not formatted. The comment options are unstable, so a "rustfmt.toml" cannot set them
# on the stable toolchain, but the command line can. It fails when rustfmt ignores them.

set -o errexit -o nounset -o pipefail

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck source=../lib/check-flag.sh
source "$DIR/../lib/check-flag.sh"

cd "$REPO_ROOT/server"

output=$(mktemp)
trap 'rm -f "$output"' EXIT

status=0
cargo fmt --all ${CHECK:+"$CHECK"} -- --config wrap_comments=true,comment_width=100 2>&1 \
  | tee "$output" || status=$?

if grep --quiet "unstable features" "$output"; then
  echo "rustfmt ignored the options that wrap comments." >&2
  exit 1
fi

exit "$status"
