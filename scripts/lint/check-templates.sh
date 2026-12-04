#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

# Get the directory of this script:
# https://stackoverflow.com/questions/59895/getting-the-source-directory-of-a-bash-script-from-within
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
REPO_ROOT=$(cd -- "$DIR/../.." &> /dev/null && pwd)

cd "$REPO_ROOT"

bunx --bun --no-install complete-cli check --ignore "action.yml,ci.yml,build.ts,eslint.config.mjs,knip.config.js,LICENSE,lint.ts,tsconfig.json"

# Each file that a template loads from the Vite dev server must exist. Only "bun run dev" loads
# these files, so no other check fails when one moves. "/src/..." is in "packages/client", and
# "/@id/@hanabi-live/<package>/..." is in the "src" directory of that package.
DEV_SERVER_ORIGIN="http://localhost:5173"
missing=()
while read -r url; do
  url_path="${url#"$DEV_SERVER_ORIGIN"/}"
  case "$url_path" in
    @vite/* | @react-refresh)
      # Vite serves these itself.
      continue
      ;;
    @id/@hanabi-live/*)
      package_path="${url_path#@id/@hanabi-live/}"
      file="packages/${package_path%%/*}/src/${package_path#*/}"
      ;;
    *)
      file="packages/client/$url_path"
      ;;
  esac
  if [[ ! -f $file ]]; then
    missing+=("$url")
  fi
done < <(grep --only-matching --no-filename "$DEV_SERVER_ORIGIN/[^\"]*" server/templates/*.html | sort --unique)

if ((${#missing[@]} > 0)); then
  echo "The templates load files from the Vite dev server that do not exist: ${missing[*]}" >&2
  exit 1
fi
