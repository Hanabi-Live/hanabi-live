#!/usr/bin/env bash

set -o errexit -o nounset -o pipefail

# Get the directory of this script:
# https://stackoverflow.com/questions/59895/getting-the-source-directory-of-a-bash-script-from-within
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)

check=false
rollback=false
for argument in "$@"; do
  case "$argument" in
    --check) check=true ;;
    --apply-migrations) ;;
    --rollback) rollback=true ;;
    -h | --help)
      echo "Usage: $0 [--check] [--apply-migrations] | --rollback [--check]"
      echo "Build main, then deploy it to root@hanab.live:/home/hanabi/hanabi-live over SSH once CI passes."
      echo "--check verifies without deploying; --apply-migrations approves pending migrations."
      echo "--rollback puts back the release that the last deployment replaced, with no build or CI wait;"
      echo "with --check, it only checks that the previous release can start."
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$argument" >&2
      exit 2
      ;;
  esac
done

# How long the replacement server must run without logging a failure after the restart.
FAILURE_SCAN_SECONDS=30

upload=""
archive=""
if [[ $rollback == false ]]; then
  # Build the pushed main in a worktree that only this script uses, so that local changes cannot
  # reach production. A checkout rewrites only the files that changed. Cargo compares file times,
  # so it rebuilds only the crates whose files changed.
  cache="${XDG_CACHE_HOME:-$HOME/.cache}/hanabi-live"
  checkout="$cache/deploy-source"
  mkdir -p "$cache"
  exec {lock}> "$cache/deploy-source.lock"
  if ! flock -n "$lock"; then
    echo "Another deployment is building in: $checkout" >&2
    exit 1
  fi
  git -C "$DIR" fetch --quiet origin main
  revision=$(git -C "$DIR" rev-parse FETCH_HEAD)
  build=$(mktemp --directory)
  trap 'rm -rf -- "$build"' EXIT
  echo "Building main: $revision"
  if ! git -C "$checkout" rev-parse --git-dir &> /dev/null; then
    rm -rf -- "$checkout"
    git -C "$DIR" worktree prune
    git -C "$DIR" worktree add --quiet --detach "$checkout" "$revision"
  fi
  git -C "$checkout" checkout --quiet --force --detach "$revision"
  git -C "$checkout" clean --quiet --force --force -d -x --exclude=node_modules
  (
    cd "$checkout"
    # Show the install output only when it fails or warns.
    install_output=$(bun install --frozen-lockfile 2>&1) || {
      printf '%s\n' "$install_output" >&2
      exit 1
    }
    if grep --quiet --ignore-case --extended-regexp 'warn|error' <<< "$install_output"; then
      printf '%s\n' "$install_output" >&2
    fi
    CARGO_TARGET_DIR="$cache/release-target" \
      bash install/build-release.sh "$build/release"
  )
  archive="hanabi-live-$revision-linux-amd64.tar.gz"
fi

echo "Deployment target: root@hanab.live:/home/hanabi/hanabi-live"
started=$(date +%s)
if [[ $rollback == false ]]; then
  # Upload the release as the account that owns the installation.
  upload=$(ssh -T root@hanab.live \
    'sudo --user=hanabi mktemp --directory /home/hanabi/hanabi-live/backups/upload-XXXXXXXX')
  for file in "$archive" "$archive.sha256"; do
    ssh -T root@hanab.live "sudo --user=hanabi tee $upload/$file > /dev/null" < "$build/release/$file"
  done
fi
token=${GH_TOKEN:-${GITHUB_TOKEN_PERSONAL_CLASSIC:-${GITHUB_TOKEN:-}}}
# Send credentials on encrypted stdin, never in SSH command-line arguments.
if {
  if [[ -n $token ]]; then
    printf 'export GH_TOKEN=%q\n' "$token"
  fi
  printf 'UPLOAD=%q ARCHIVE=%q\n' "$upload" "$archive"
  cat << 'REMOTE'
set -o errexit -o nounset -o pipefail
cd /home/hanabi/hanabi-live
tools=$(mktemp -d)
chmod 755 "$tools"
trap 'rm -f "$tools/deploy.py" "$tools/release.py"; rmdir "$tools"; [[ -z $UPLOAD ]] || rm -rf -- "$UPLOAD"' EXIT
REMOTE
  # Run this checkout's deployment tools, which may be newer than the production checkout.
  for name in deploy release; do
    printf '%s\n' "cat > \"\$tools/$name.py\" << 'HANABI_DEPLOY_TOOL'"
    cat "$DIR/install/$name.py"
    printf '\nHANABI_DEPLOY_TOOL\n'
  done
  cat << 'REMOTE'
# Deploy as the account that owns the installation, so it can read what is published.
# A rollback uploads no release. It reads no input, which is the rest of this script.
start_request=backups/.start-request
rm -f -- "$start_request"
sudo --user=hanabi --preserve-env=GH_TOKEN python3 -B "$tools/deploy.py" \
  ${ARCHIVE:+--archive "$UPLOAD/$ARCHIVE"} "$@" < /dev/null &
deployer=$!
# A migration that needs a stopped server stops it, and only root can start it again.
while kill -0 "$deployer" 2> /dev/null; do
  if [[ -e $start_request ]]; then
    rm -f -- "$start_request"
    systemctl start hanabi-live
  fi
  sleep 1
done
wait "$deployer"
REMOTE
} | ssh -T root@hanab.live "bash -l -s -- $*"; then
  if [[ $check == false ]]; then
    # The check imports the data package, which needs the version file that client builds write.
    if [[ ! -f "$DIR/packages/data/src/version.js" ]]; then
      bash "$DIR/scripts/dev/set-version.sh"
    fi
    # Sign in and join the lobby the way a returning player does.
    bun run --cwd "$DIR" check-deployment
    # Migrations can block live queries before the restart, so scan the whole deployment.
    echo "Checking that the server logged no failures during the deployment and the $FAILURE_SCAN_SECONDS seconds after its restart."
    failures=$(
      ssh -T root@hanab.live "bash -s -- $started $FAILURE_SCAN_SECONDS" << 'REMOTE'
set -o errexit -o nounset -o pipefail
journal() { journalctl --unit=hanabi-live --since="@$1" "${@:2}" --no-pager --output=short-unix; }
# The first start of a replacement server, or the deployment's start if it did not restart.
restarted=$(journal "$1" | awk '/ Server listening at / && start == "" { start = $1 } END { print start }')
restarted=${restarted:-$1}
restarted=${restarted%.*}
remaining=$((restarted + $2 - $(date +%s)))
if ((remaining > 0)); then
  sleep "$remaining"
fi
journal "$1" --until="@$((restarted + $2))" | grep -F " Server failure: " || true
REMOTE
    )
    if [[ -n $failures ]]; then
      echo "Deployment check failed: the server logged failures during the deployment:" >&2
      echo "$failures" >&2
      exit 1
    fi
    # A successful deployment prints one result. Checks that pass print nothing.
    if [[ $rollback == false ]]; then
      echo "Deployed: $revision"
    fi
  fi
else
  status=$?
  if [[ $status == 255 ]]; then
    echo "SSH failed; deployment outcome is unknown. Do not retry or roll back automatically." >&2
    echo "Inspect /home/hanabi/hanabi-live/backups/deploy-*/deployment.json and server health on production first." >&2
  fi
  exit "$status"
fi
