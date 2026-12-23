#!/bin/sh
# Saves the databases, the covers, and the instance key to a new directory. The services stop for this time, so all parts are from one
# moment.
# Usage: backup.sh DIRECTORY [all-in-one]. The second argument is for an instance in one container.
# For another project than the default one, set COMPOSE_PROJECT_NAME.
set -eu
umask 077

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo 'Usage: backup.sh DIRECTORY [all-in-one]' >&2
  exit 2
fi
compose() {
  docker compose --file "$(dirname "$0")/compose.yaml" "$@"
}
case ${2:-} in
  '') services='gateway federation library catalog' covers=catalog keys=federation ;;
  all-in-one) services=all-in-one covers=all-in-one keys=all-in-one ;;
  *) echo "Unknown service: $2" >&2; exit 2 ;;
esac

if [ -e "$1" ]; then
  echo "$1 exists already. Use a new directory for each backup." >&2
  exit 1
fi
mkdir -p "$1"
target=$(cd "$1" && pwd)

# shellcheck disable=SC2086 # One word for each service.
running=$(compose ps --services --status running $services 2> /dev/null || true)
start() {
  # shellcheck disable=SC2086
  [ -z "$running" ] || compose up --detach --no-build --no-recreate $running
}
trap 'echo "The backup in $target is not complete. Do not use it." >&2; start' EXIT
# shellcheck disable=SC2086
compose stop $services

for database in catalog library federation; do
  compose exec -T postgres pg_dump --username postgres --format custom "$database" > "$target/$database.dump"
done
compose run --rm --no-deps -T --entrypoint tar "$covers" --create --directory /data/covers . > "$target/covers.tar"

# Without a domain, the instance has no key.
tables=$(compose exec -T postgres psql --username postgres --dbname federation --tuples-only --no-align \
  --command "SELECT to_regclass('public.instance_key') IS NOT NULL")
if [ "$tables" = t ]; then
  count=$(compose exec -T postgres psql --username postgres --dbname federation --tuples-only --no-align \
    --command 'SELECT count(*) FROM instance_key')
else
  count=0
fi
if [ "$count" != 0 ]; then
  mkdir "$target/keys"
  # Only root can write to a directory of the host. Then the files get the owner of this script.
  compose run --rm --no-deps -T --user root --volume "$target/keys:/backup" "$keys" backup-keys /backup
  compose run --rm --no-deps -T --user root --volume "$target/keys:/backup" --entrypoint chown "$keys" \
    -R "$(id -u):$(id -g)" /backup
fi

trap - EXIT
start
echo "The backup is in $target. It has the private key of the instance, so keep it in a safe place."
