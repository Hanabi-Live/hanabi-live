#!/usr/bin/env bash

# Installs the system updates. Cron runs it as root every day, at the quietest hour of the site.
# Upgrading PostgreSQL restarts it, which stops the game server, so the server stops gracefully
# before and starts after. When an update needs a reboot, such as a new kernel, the server stops
# gracefully and the machine reboots. The server starts on its own at boot.

set -o errexit -o nounset -o pipefail

DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)
# shellcheck source=../localhost/common.sh
source "$DIR/../localhost/common.sh"

SERVICE="hanabi-live"
# How long the server may take to stop or to start.
WAIT_SECONDS=180

# Cron gives a short "PATH", but the scripts of the packages need the system directories.
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export DEBIAN_FRONTEND="noninteractive"
# List the services that need a restart, instead of restarting them.
export NEEDRESTART_MODE="l"
APT_OPTIONS=(--yes -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)

STOPPED=false
REBOOTING=false

function main {
  # A deployment holds this lock while it works. Do not stop the server under it. Open it only to
  # read, because a lock file that root makes stops the app user from deploying. Without the file,
  # no deployment has run yet.
  local lock_file="$REPO_ROOT/backups/.deploy.lock"
  if [[ -f $lock_file ]]; then
    exec {lock}< "$lock_file"
    if ! flock --nonblock "$lock"; then
      echo "A deployment is running, so the updates wait until tomorrow."
      exit 0
    fi
  fi
  trap start_server EXIT

  apt-get update
  # "--with-new-pkgs" installs the package of a new kernel, which "apt-get upgrade" holds back.
  local packages
  packages=$(apt-get --simulate --with-new-pkgs upgrade | awk '/^Inst / { print $2 }')
  if [[ -n $packages ]]; then
    echo "Upgrading: $(tr '\n' ' ' <<< "$packages")"
    if grep --quiet '^postgresql-' <<< "$packages"; then
      # The same stop may also last through a reboot, so the message covers both.
      stop_server "Installing system updates. The site will be back in about 2 minutes."
    fi
    apt-get "${APT_OPTIONS[@]}" --with-new-pkgs upgrade
    # Remove old kernels, so that "/boot" does not fill up.
    apt-get "${APT_OPTIONS[@]}" autoremove --purge
  fi

  if [[ -f /run/reboot-required ]]; then
    stop_server "Restarting the server machine for system updates. The site will be back in about 2 minutes."
    REBOOTING=true
    echo "Rebooting for: $(paste --serial --delimiters=' ' /run/reboot-required.pkgs 2> /dev/null)"
    systemctl reboot
  fi
}

function stop_server {
  if ! systemctl is-active --quiet "$SERVICE"; then
    return
  fi
  STOPPED=true
  "$DIR/../localhost/gracefulStop.sh" "$1"
  local seconds
  for ((seconds = 0; seconds < WAIT_SECONDS; seconds++)); do
    if ! systemctl is-active --quiet "$SERVICE"; then
      return
    fi
    sleep 1
  done
  echo "Error: The server did not stop within $WAIT_SECONDS seconds." >&2
  exit 1
}

# Starts the server again after a stop, also when the upgrade failed.
function start_server {
  if [[ $STOPPED == false || $REBOOTING == true ]]; then
    return
  fi
  systemctl start "$SERVICE"
  curl --silent --show-error --fail --output /dev/null --retry "$WAIT_SECONDS" --retry-connrefused --retry-delay 1 \
    --retry-max-time "$WAIT_SECONDS" "http://127.0.0.1:$LOCALHOST_PORT/version"
  echo "The server is running again."
}

main "$@"
