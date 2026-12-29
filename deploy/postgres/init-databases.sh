#!/bin/sh
# Creates the databases that are missing. Postgres runs this script when the data volume is empty. For an upgrade, the administrator
# runs it again, see docs/backup.md.
# Each service gets its own role, so it can't read the database of another service.
set -eu

# Postgres sets the user and the database only for the first run.
run() {
  psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER:-postgres}" --dbname "${POSTGRES_DB:-${POSTGRES_USER:-postgres}}" "$@"
}

# Usage: create_database NAME VARIABLE. The variable has the password.
create_database() {
  # A stop between two statements can leave the role without the database, or the database with the default rights.
  if [ "$(run --tuples-only --no-align --command "SELECT count(*) FROM pg_roles WHERE rolname = '$1'")" = 0 ]; then
    # An argument with the password would be in the list of processes.
    run -v name="$1" <<SQL
\getenv password $2
CREATE ROLE :"name" LOGIN PASSWORD :'password';
SQL
  fi
  if [ "$(run --tuples-only --no-align --command "SELECT count(*) FROM pg_database WHERE datname = '$1'")" = 0 ]; then
    run -v name="$1" <<'SQL'
CREATE DATABASE :"name" OWNER :"name";
SQL
  else
    echo "The database $1 exists already."
  fi
  run -v name="$1" <<'SQL'
REVOKE CONNECT ON DATABASE :"name" FROM PUBLIC;
SQL
}

create_database catalog CATALOG_DB_PASSWORD
create_database library LIBRARY_DB_PASSWORD
create_database federation FEDERATION_DB_PASSWORD
create_database sync SYNC_DB_PASSWORD
