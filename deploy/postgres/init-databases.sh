#!/bin/sh
# Postgres runs this script once, when the data volume is empty.
# Each service gets its own role, so it can't read the database of another service.
set -eu

create_database() {
  psql -v ON_ERROR_STOP=1 -v name="$1" -v password="$2" \
    --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE :"name" LOGIN PASSWORD :'password';
CREATE DATABASE :"name" OWNER :"name";
REVOKE CONNECT ON DATABASE :"name" FROM PUBLIC;
SQL
}

create_database catalog "$CATALOG_DB_PASSWORD"
create_database library "$LIBRARY_DB_PASSWORD"
create_database federation "$FEDERATION_DB_PASSWORD"
