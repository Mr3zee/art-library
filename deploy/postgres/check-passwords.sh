#!/bin/sh
# Stops the start of a server that still has the passwords of development. compose.server.yaml runs it before Postgres, because Postgres
# stores the passwords at its first start.
set -eu

wrong=
for name in POSTGRES_PASSWORD CATALOG_DB_PASSWORD LIBRARY_DB_PASSWORD FEDERATION_DB_PASSWORD SYNC_DB_PASSWORD; do
  eval "value=\${$name:-}"
  case $value in
    '' | postgres | catalog | library | federation | sync) wrong="$wrong $name" ;;
  esac
done
if [ -n "$wrong" ]; then
  echo "This server doesn't start: these passwords are empty or have a default value of development:$wrong. Set other values in deploy/.env, for" \
    "example from \"openssl rand -hex 24\"." >&2
  exit 1
fi
