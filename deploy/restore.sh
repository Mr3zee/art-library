#!/bin/sh
# Restores a backup of backup.sh to an instance without data. It starts only Postgres. It checks all files before it writes something.
# Usage: restore.sh DIRECTORY [all-in-one]. The second argument is for an instance in one container.
# It uses the files in COMPOSE_FILE, from the environment or from deploy/.env, and compose.yaml without it. A relative path starts in deploy/.
# For another project than the default one, set COMPOSE_PROJECT_NAME.
set -eu

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo 'Usage: restore.sh DIRECTORY [all-in-one]' >&2
  exit 2
fi
deploy=$(cd "$(dirname "$0")" && pwd)
# In this directory, Compose reads .env with your COMPOSE_FILE. Another selection of files changes the networks and the ports of a server.
compose() {
  (cd "$deploy" && docker compose "$@")
}
case ${2:-} in
  '') covers=catalog keys=federation ;;
  all-in-one) covers=all-in-one keys=all-in-one ;;
  *) echo "Unknown service: $2" >&2; exit 2 ;;
esac
source=$(cd "$1" && pwd)
# Docker reads a colon in the path of a volume as a separator.
case $source in
  *:*) echo "The path $source must not have a colon. Give the directory another name." >&2; exit 2 ;;
esac
for file in catalog.dump library.dump covers.tar; do
  [ -f "$source/$file" ] || { echo "The backup has no $file." >&2; exit 1; }
done
databases='catalog library'
if [ -f "$source/federation.dump" ]; then
  databases="$databases federation"
elif [ -d "$source/keys" ]; then
  echo 'The backup has no federation.dump, but it has a key.' >&2
  exit 1
else
  echo 'The backup has no federation.dump. That is correct for the version without friends.'
fi
if [ -f "$source/sync.dump" ]; then
  databases="$databases sync"
else
  echo 'The backup has no sync.dump. That is correct for the version without imports.'
fi

compose up --detach --wait postgres
for database in $databases; do
  compose exec -T postgres pg_restore --file /dev/null < "$source/$database.dump" ||
    { echo "The file $database.dump is damaged. Nothing changed." >&2; exit 1; }
done
tar -tf "$source/covers.tar" > /dev/null || { echo 'The file covers.tar is damaged. Nothing changed.' >&2; exit 1; }
for database in catalog library federation sync; do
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
for database in $databases; do
  compose exec -T postgres pg_restore --username postgres --dbname "$database" --exit-on-error --single-transaction < "$source/$database.dump"
done
# Somebody can have used a link for a new password after the backup, or an administrator can have canceled it.
compose exec -T postgres psql --quiet --username postgres --dbname library --set ON_ERROR_STOP=1 --command \
  "DO 'BEGIN IF to_regclass(''public.password_link'') IS NOT NULL THEN DELETE FROM public.password_link; END IF; END'"
if [ -f "$source/federation.dump" ]; then
  # A user can have revoked a link after the backup, or somebody can have used it. Without a start of the service, there is no table.
  compose exec -T postgres psql --quiet --username postgres --dbname federation --set ON_ERROR_STOP=1 --command \
    "DO 'BEGIN IF to_regclass(''public.friend_invite'') IS NOT NULL THEN DELETE FROM public.friend_invite; END IF; END'"
fi
if [ ! -d "$source/keys" ] && [ -f "$source/federation.dump" ]; then
  query="SELECT count(*) FROM instance_key"
  count=$(compose exec -T postgres psql --username postgres --dbname federation --tuples-only --no-align --command "$query" 2> /dev/null || echo 0)
  if [ "$count" != 0 ]; then
    echo 'WARNING: the backup has no instance key, and the database expects one. Contact with other instances does not start before you' >&2
    echo 'restore the key file. Read "When the parts don'"'"'t match" in docs/backup.md.' >&2
  fi
fi
echo 'The restore is complete. Start the services, and read "After a restore" in docs/backup.md.'
