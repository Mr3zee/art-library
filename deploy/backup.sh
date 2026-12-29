#!/bin/sh
# Saves the databases, the covers, and the instance key to a new directory. The services stop for this time, so all parts are from one
# moment. They start again at the end, also after an error or Ctrl+C. The last line says if the backup is complete.
# Usage: backup.sh DIRECTORY [all-in-one]. The second argument is for an instance in one container.
# It uses the files in COMPOSE_FILE, from the environment or from deploy/.env, and compose.yaml without it. A relative path starts in deploy/.
# For another project than the default one, set COMPOSE_PROJECT_NAME.
set -eu
umask 077

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo 'Usage: backup.sh DIRECTORY [all-in-one]' >&2
  exit 2
fi
deploy=$(cd "$(dirname "$0")" && pwd)
# In this directory, Compose reads .env with your COMPOSE_FILE. Another selection of files changes the networks and the ports of a server.
compose() {
  (cd "$deploy" && docker compose "$@")
}
case ${2:-} in
  '') services='catalog library federation sync gateway' covers=catalog keys=federation ;;
  all-in-one) services=all-in-one covers=all-in-one keys=all-in-one ;;
  *) echo "Unknown service: $2" >&2; exit 2 ;;
esac
# Docker reads a colon in the path of a volume as a separator.
case $1 in
  *:*) echo 'The path of the directory must not have a colon.' >&2; exit 2 ;;
esac

if [ -e "$1" ]; then
  echo "$1 exists already. Use a new directory for each backup." >&2
  exit 1
fi
mkdir -p "$1"
target=$(cd "$1" && pwd)
case $target in
  *:*) echo "The path $target must not have a colon." >&2; exit 2 ;;
esac

# The containers and not the names of the services: an older version doesn't have all services and all images.
containers=
for service in $services; do
  containers="$containers $(compose ps --quiet --status running "$service" 2> /dev/null || true)"
done
part='the databases' complete=

finish() {
  code=$?
  # A second Ctrl+C must not stop the start of the services.
  trap '' INT TERM HUP
  trap - EXIT
  # After a signal, a container can still be stopping. Without this wait, the start does nothing, and then the container stops.
  # The terminal can be closed, so a failed output changes nothing.
  # shellcheck disable=SC2086 # One word for each container.
  if [ -n "$(echo $containers)" ]; then
    if ! { docker stop $containers && docker start $containers; } > /dev/null; then
      echo 'Some services did not start again. Start them with docker compose, and read their logs.' >&2 || true
      [ $code -ne 0 ] || code=1
    fi
  fi
  if [ -n "$complete" ]; then
    echo "The backup is complete. It is in $target. It has the private key of the instance, so keep it in a safe place." || true
  else
    echo "The backup in $target is NOT complete: it stopped at $part. Do not use it." >&2 || true
    [ $code -ne 0 ] || code=1
  fi
  exit $code
}
# Some shells don't run the EXIT trap after a signal.
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# shellcheck disable=SC2086
[ -z "$(echo $containers)" ] || docker stop $containers > /dev/null

query() {
  compose exec -T postgres psql --username postgres --dbname "$1" --tuples-only --no-align --command "$2"
}
has_federation=$(query postgres "SELECT count(*) FROM pg_database WHERE datname = 'federation'")
has_sync=$(query postgres "SELECT count(*) FROM pg_database WHERE datname = 'sync'")
for database in catalog library federation sync; do
  if [ "$database" = federation ] && [ "$has_federation" = 0 ]; then
    echo 'This instance has no database for federation yet. That is correct for the version without friends.'
    continue
  fi
  if [ "$database" = sync ] && [ "$has_sync" = 0 ]; then
    echo 'This instance has no database for sync yet. That is correct for the version without imports.'
    continue
  fi
  compose exec -T postgres pg_dump --username postgres --format custom "$database" > "$target/$database.dump"
done
part='the covers. The databases are complete'
compose run --rm --no-deps -T --entrypoint tar "$covers" --create --directory /data/covers . > "$target/covers.tar"

# Without a domain, the instance has no key.
part='the instance key. The databases and the covers are complete'
keys_in_database=0
if [ "$has_federation" != 0 ] && [ "$(query federation "SELECT to_regclass('public.instance_key') IS NOT NULL")" = t ]; then
  keys_in_database=$(query federation 'SELECT count(*) FROM instance_key')
fi
if [ "$keys_in_database" != 0 ]; then
  mkdir "$target/keys"
  # Only root can write to a directory of the host. Then the files get the owner of this script.
  compose run --rm --no-deps -T --user root --volume "$target/keys:/backup" "$keys" backup-keys /backup
  compose run --rm --no-deps -T --user root --volume "$target/keys:/backup" --entrypoint chown "$keys" \
    -R "$(id -u):$(id -g)" /backup
fi
complete=1
