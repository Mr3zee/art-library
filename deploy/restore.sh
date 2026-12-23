#!/bin/sh
# Restores a backup of backup.sh to an instance without data. It starts only Postgres.
# Usage: restore.sh DIRECTORY [all-in-one]. The second argument is for an instance in one container.
# For another project than the default one, set COMPOSE_PROJECT_NAME.
set -eu

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo 'Usage: restore.sh DIRECTORY [all-in-one]' >&2
  exit 2
fi
compose() {
  docker compose --file "$(dirname "$0")/compose.yaml" "$@"
}
case ${2:-} in
  '') covers=catalog keys=federation ;;
  all-in-one) covers=all-in-one keys=all-in-one ;;
  *) echo "Unknown service: $2" >&2; exit 2 ;;
esac
source=$(cd "$1" && pwd)
for file in catalog.dump library.dump federation.dump covers.tar; do
  [ -f "$source/$file" ] || { echo "The backup has no $file." >&2; exit 1; }
done

compose up --detach --wait postgres
for database in catalog library federation; do
  count=$(compose exec -T postgres psql --username postgres --dbname "$database" --tuples-only --no-align \
    --command "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
  if [ "$count" != 0 ]; then
    echo "The database $database has data already. Restore only to an instance without data. docs/backup.md has the steps." >&2
    exit 1
  fi
done
if [ -d "$source/keys" ]; then
  # An old key must not disappear, and it must not mix with the ones of the backup.
  compose run --rm --no-deps -T --user root --volume "$source/keys:/backup:ro" --entrypoint sh "$keys" -euc '
    if [ -n "$(ls -A /data/federation)" ]; then
      echo "The volume federation-key has files already. Restore only to an instance without data." >&2
      exit 1
    fi
    install --owner=app --mode=0600 /backup/* /data/federation/'
fi
compose run --rm --no-deps -T --entrypoint tar "$covers" --extract --directory /data/covers < "$source/covers.tar"
for database in catalog library federation; do
  compose exec -T postgres pg_restore --username postgres --dbname "$database" --exit-on-error --single-transaction < "$source/$database.dump"
done
echo 'The restore is complete. Start the services, and read "After a restore" in docs/backup.md.'
