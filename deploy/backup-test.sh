#!/bin/sh
# Checks a backup, a restore, the commands for the key, and the upgrade of an instance without friends. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
name=$(basename "$root" | tr 'A-Z_.' 'a-z--')
project=al-$name-backup

usage() {
  cat <<TEXT
Usage: deploy/backup-test.sh [--project NAME] [--all-in-one]

Builds the images and starts two new instances on free ports: NAME, and NAME-restored with the backup of the first one. It removes
their containers, volumes, and images, also after a failure. With separate services, it first makes the instance as an upgrade from
the version without friends.

  --project NAME  The name of the Compose project. The default for this worktree is $project.
                  Use a name that starts with "al-", so that tools/compose-remove.sh accepts it.
  --all-in-one    One container for all services instead of one for each service.
TEXT
}

service=gateway keys=federation mode=
while [ $# -gt 0 ]; do
  case $1 in
    --project | -p) project=${2:?"--project needs a name"}; shift 2 ;;
    --all-in-one) service=all-in-one keys=all-in-one mode=all-in-one; shift ;;
    --help | -h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
restored=$project-restored

# This script removes both projects at the end, so it never uses one that exists already.
for name in "$project" "$restored"; do
  label=label=com.docker.compose.project=$name
  if [ -n "$(docker ps --all --quiet --filter "$label")$(docker volume ls --quiet --filter "$label")" ]; then
    echo "The project $name exists already. Remove it with tools/compose-remove.sh, or select another name." >&2
    exit 1
  fi
done

"$root/tools/docker-space.sh" --check

free_port() {
  node -e 'const s = require("net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })'
}
# The variables win over deploy/.env. The domain has no address, so the copy never calls a friend of a real instance.
export FEDERATION_DOMAIN='' FEDERATION_MODE='' FEDERATION_PUBLIC_ENDPOINT='' GATEWAY_PORT POSTGRES_PORT COMPOSE_PROJECT_NAME
domain=backup-test.invalid
first_port=$(free_port) first_database_port=$(free_port) second_port=$(free_port) second_database_port=$(free_port)

# The scripts use it too. deploy/two-instances-test.sh has a backup with the files for a server.
export COMPOSE_FILE="$root/deploy/compose.yaml"
compose() {
  docker compose "$@"
}
# Selects the instance for all later commands.
use_first() {
  COMPOSE_PROJECT_NAME=$project GATEWAY_PORT=$first_port POSTGRES_PORT=$first_database_port
  api=http://127.0.0.1:$GATEWAY_PORT/api/v1
}
use_second() {
  COMPOSE_PROJECT_NAME=$restored GATEWAY_PORT=$second_port POSTGRES_PORT=$second_database_port
  api=http://127.0.0.1:$GATEWAY_PORT/api/v1
}

directory=$(mktemp -d)
cookies=$directory/cookies output=$directory/output
finish() {
  code=$?
  trap - EXIT
  trap '' INT TERM HUP
  for select in use_first use_second; do
    $select
    if [ $code -ne 0 ]; then compose --profile all-in-one logs --tail 40 >&2 || true; fi
    compose --profile all-in-one down --volumes --rmi local || code=1
  done
  # The backups have a private key and hashes of passwords.
  for backup in old stopped backup; do
    for file in catalog.dump library.dump federation.dump sync.dump covers.tar keys/instance.key keys/instance.key.next; do
      rm -f "$directory/$backup/$file"
    done
    for part in "$directory/$backup/keys" "$directory/$backup"; do [ ! -d "$part" ] || rmdir "$part" || code=1; done
  done
  rm -f "$cookies" "$output"
  rmdir "$directory" || code=1
  exit $code
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

expect() {
  if [ "$1" != "$2" ]; then
    echo "Expected \"$2\", but it is \"$1\"." >&2
    exit 1
  fi
}
expect_text() {
  grep -q "$1" "$output" || { echo "The output has no \"$1\":" >&2; cat "$output" >&2; exit 1; }
}
# Usage: expect_status STATUS COMMAND...
expect_status() {
  expected=$1 status=0
  shift
  "$@" > "$output" 2>&1 || status=$?
  if [ "$status" != "$expected" ]; then cat "$output" >&2; fi
  expect "$status" "$expected"
}
get() {
  curl --fail-with-body --silent --show-error --max-time 20 --cookie "$cookies" --cookie-jar "$cookies" "$@"
}
sign_in() {
  : > "$cookies"
  get --header 'Content-Type: application/json' --data '{"userName":"smoke","password":"smoke-test-password"}' "$api/auth/login" > /dev/null
}
# Prints the ID of the key, the names of the shelves, and the first book.
state() {
  sign_in
  get "$api/admin/federation" | jq --raw-output '.key.id'
  get "$api/library?wing=BOOKS" | jq --compact-output '[.shelves, .items]'
}
key_command() {
  compose run --rm --no-deps -T "$keys" "$@"
}
backup() {
  # `mode` is empty for separate services.
  "$root/deploy/backup.sh" "$1" ${mode:+"$mode"}
}
is_running() {
  [ -n "$(compose ps --quiet --status running "$service")" ]
}

echo "Projects $project and $restored, gateways on the ports $first_port and $second_port"
use_first

if [ -z "$mode" ]; then
  echo 'An instance of the version without friends: no image and no database for federation and for sync.'
  compose up --build --detach --wait --wait-timeout 180 --no-deps postgres catalog library gateway
  compose exec -T postgres psql --quiet --username postgres --command 'DROP DATABASE federation' --command 'DROP ROLE federation' \
    --command 'DROP DATABASE sync' --command 'DROP ROLE sync'
  expect_status 0 backup "$directory/old"
  expect_text 'The backup is complete'
  is_running || { echo 'The backup did not start the services again.' >&2; exit 1; }

  echo 'The upgrade script runs two times.'
  for _ in 1 2; do compose exec -T postgres sh /docker-entrypoint-initdb.d/init-databases.sh; done
  rights=$(compose exec -T postgres psql --username postgres --tuples-only --no-align \
    --command "SELECT has_database_privilege('library', 'federation', 'CONNECT')")
  expect "$rights" f
  rights=$(compose exec -T postgres psql --username postgres --tuples-only --no-align \
    --command "SELECT has_database_privilege('library', 'sync', 'CONNECT')")
  expect "$rights" f
fi

echo 'A new domain prepares the instance and turns nothing on.'
FEDERATION_DOMAIN=$domain
compose up --build --detach --wait --wait-timeout 180 "$service"
"$root/deploy/smoke-test.sh" "http://127.0.0.1:$GATEWAY_PORT"
sign_in
expect "$(get "$api/admin/federation" | jq --raw-output '.domain + " " + .mode')" "$domain OFF"
status=$(curl --silent --max-time 20 --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$GATEWAY_PORT/.well-known/art-library")
expect "$status" 404

echo 'A stopped backup starts the services again.'
# Not with the function: the signal would only reach its shell.
"$root/deploy/backup.sh" "$directory/stopped" ${mode:+"$mode"} > "$output" 2>&1 &
running=$!
tries=0
while is_running; do
  tries=$((tries + 1))
  [ $tries -lt 300 ] || { echo 'The backup did not stop the services.' >&2; exit 1; }
done
kill -TERM $running
status=0
wait $running || status=$?
expect "$status" 143
expect_text 'NOT complete'
is_running || { echo 'The stopped backup did not start the services again.' >&2; exit 1; }

# `docker start` returns before the gateway answers.
compose up --detach --wait --wait-timeout 180 --no-build "$service"
sign_in
get --request POST "$api/friends/invites" > /dev/null
# An open password link for each account. The restore must delete them.
compose exec -T postgres psql --quiet --username postgres --dbname library --set ON_ERROR_STOP=1 --command \
  "INSERT INTO password_link SELECT id, sha256(id::text::bytea), now() + interval '1 day' FROM account"
expect_status 0 backup "$directory/backup"
expect_text 'The backup is complete'
[ -s "$directory/backup/sync.dump" ] || { echo 'The backup has no imports.' >&2; exit 1; }
[ -s "$directory/backup/keys/instance.key" ] || { echo 'The backup has no key.' >&2; exit 1; }
compose up --detach --wait --no-build "$service"
before=$(state)

use_second
compose build --quiet "$service" "$keys"
"$root/deploy/restore.sh" "$directory/backup" ${mode:+"$mode"}
expect_status 1 "$root/deploy/restore.sh" "$directory/backup" ${mode:+"$mode"}
expect_text 'has data already'
links=$(compose exec -T postgres psql --username postgres --dbname federation --tuples-only --no-align --command 'SELECT count(*) FROM friend_invite')
expect "$links" 0
links=$(compose exec -T postgres psql --username postgres --dbname library --tuples-only --no-align --command 'SELECT count(*) FROM password_link')
expect "$links" 0
compose up --build --detach --wait --wait-timeout 180 "$service"
expect "$(state)" "$before"

# A command that needs a stopped service refuses. Without the confirmation, it changes nothing.
expect_status 1 key_command new-identity "$domain"
compose stop "$keys"
expect_status 2 key_command new-identity "$domain"
key=$(echo "$before" | head -n 1)
key_command new-identity "$domain" --confirm "$key"
compose up --detach --wait "$service"
# The gateway doesn't wait for federation.
compose up --detach --wait "$keys"
new=$(state)
[ "$(echo "$new" | head -n 1)" != "$key" ] || { echo 'The key is still the old one.' >&2; exit 1; }
expect "$(echo "$new" | tail -n 1)" "$(echo "$before" | tail -n 1)"
echo 'The backup and the restore work.'
