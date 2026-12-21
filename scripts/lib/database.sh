# Source this file to query the database in the repository's ".env" file. "sql" passes its
# arguments to psql and prints rows without headers or alignment. Pass values with
# "--set=name=value" and refer to them as :'name' in SQL read from standard input, so that psql
# quotes them.

# shellcheck source=env.sh
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &> /dev/null && pwd)/env.sh"

function sql {
  psql --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 "$@"
}

# Exits if no user has the username. Otherwise, prints the user's last IP address, and sets
# "last_ip" to it.
function require_user {
  local exists
  exists=$(sql --set=username="$1" <<< "SELECT EXISTS (SELECT 1 FROM users WHERE username = :'username');")
  if [[ $exists != "t" ]]; then
    echo "The username of \"$1\" does not exist in the database."
    exit 1
  fi

  last_ip=$(sql --set=username="$1" <<< "SELECT host(last_ip) FROM users WHERE username = :'username';")
  echo "Their last IP address is: $last_ip"
}
