#!/bin/sh
# Checks a backup and a restore. It copies the instance of smoke-test.sh to a second Compose project and removes this project at the end.
# Usage: backup-test.sh [all-in-one], after a successful smoke-test.sh. The instance needs FEDERATION_DOMAIN.
# The ports of the second project are RESTORED_GATEWAY_PORT and RESTORED_POSTGRES_PORT.
set -eu

deploy=$(dirname "$0")
project=${COMPOSE_PROJECT_NAME:-art-library}
restored=$project-restored
directory=$(mktemp -d)
cookies=$(mktemp)
port=${RESTORED_GATEWAY_PORT:-18490}

expect() {
  if [ "$1" != "$2" ]; then
    echo "Expected \"$2\", but it is \"$1\"." >&2
    exit 1
  fi
}
second() {
  COMPOSE_PROJECT_NAME=$restored GATEWAY_PORT=$port POSTGRES_PORT=${RESTORED_POSTGRES_PORT:-18491} "$@"
}
get() {
  curl --fail-with-body --silent --show-error --max-time 20 --cookie "$cookies" --cookie-jar "$cookies" "$@"
}
# Prints the ID of the key, the names of the shelves, and the first book.
state() {
  : > "$cookies"
  get --header 'Content-Type: application/json' --data '{"userName":"smoke","password":"smoke-test-password"}' "$1/auth/login" > /dev/null
  get "$1/admin/federation" | jq --raw-output '.key.id'
  get "$1/library" | jq --compact-output '[.shelves, .items]'
}
# `down` finds the container of the profile only with its name.
trap 'rm -f "$cookies"; second docker compose --profile all-in-one --file "$deploy/compose.yaml" down --rmi local --volumes' EXIT

COMPOSE_PROJECT_NAME=$project "$deploy/backup.sh" "$directory/backup" "$@"
[ -s "$directory/backup/keys/instance.key" ] || { echo 'The backup has no key. Set FEDERATION_DOMAIN.' >&2; exit 1; }
docker compose --project-name "$project" --file "$deploy/compose.yaml" up --detach --wait --no-build "$@"
before=$(state "http://127.0.0.1:${GATEWAY_PORT:-8480}/api/v1")

second docker compose --file "$deploy/compose.yaml" build --quiet "$@"
second "$deploy/restore.sh" "$directory/backup" "$@"
if second "$deploy/restore.sh" "$directory/backup" "$@" 2> /dev/null; then
  echo 'A second restore replaced data.' >&2
  exit 1
fi
second docker compose --file "$deploy/compose.yaml" up --detach --wait "$@"
expect "$(state "http://127.0.0.1:$port/api/v1")" "$before"

# A command that needs a stopped service refuses. Without the confirmation, it changes nothing.
domain=$(get "http://127.0.0.1:$port/api/v1/admin/federation" | jq --raw-output .domain)
service=${1:-federation}
status=0
second docker compose --file "$deploy/compose.yaml" run --rm --no-deps -T "$service" new-identity "$domain" > /dev/null || status=$?
expect "$status" 1
second docker compose --file "$deploy/compose.yaml" stop "$service"
second docker compose --file "$deploy/compose.yaml" run --rm --no-deps -T "$service" new-identity "$domain" > /dev/null || status=$?
expect "$status" 2
key=$(echo "$before" | head -n 1)
second docker compose --file "$deploy/compose.yaml" run --rm --no-deps -T "$service" new-identity "$domain" --confirm "$key"
second docker compose --file "$deploy/compose.yaml" up --detach --wait "$@"
new=$(state "http://127.0.0.1:$port/api/v1")
[ "$(echo "$new" | head -n 1)" != "$key" ] || { echo 'The key is still the old one.' >&2; exit 1; }
expect "$(echo "$new" | tail -n 1)" "$(echo "$before" | tail -n 1)"
rm -f "$directory/backup/keys/instance.key"
echo 'The backup and the restore work.'
