#!/bin/sh
# Starts a new instance with a stand-in for the book sources, runs the browser tests of web/e2e, and removes the instance. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
name=$(basename "$root" | tr 'A-Z_.' 'a-z--')
project=al-$name-e2e

usage() {
  cat <<TEXT
Usage: tools/e2e.sh [--smoke] [--services] [--plain] [--keep] [--project NAME] [-- PLAYWRIGHT OPTIONS]

Builds the images, starts a new instance on free ports with an empty database, and runs the user stories of web/e2e in browsers. The
gateway serves the web app, as on a real instance. The instance can't reach the internet: deploy/e2e/sources.mjs stands in for the
book sources. At the end, the script removes the containers, the volumes, and the images, also after a failure.

It has two steps: the stories over HTTP, and then a few checks over HTTPS behind Caddy with deploy/proxies/Caddyfile.

  --smoke         Only the shortest complete story, in Firefox, over HTTP.
  --services      One container for each service. The default is one container for all services.
  --plain         The browsers have no WebGL, so the stories use the lists in place of the room. For a computer without a graphics card, which
                  needs up to a minute to open the room. It tests the server, the sessions, and the forms, and not the start of the room.
  --keep          Keeps the instance. The script then prints how to run the tests again, and how to remove it.
  --project NAME  The name of the Compose project. The default for this worktree is $project.
  -- OPTIONS      Options for Playwright, for example: -- --project=firefox -g "two tabs"

The browsers take up to 4 slots of the budget of test workers, and they wait when none is free, see tools/slots.sh. E2E_WORKERS changes
the 4.

It needs Docker, Node.js, pnpm, openssl, and the keytool of a JDK. Run tools/setup-worktree.sh first.
TEXT
}

service=all-in-one keep='' smoke=''
while [ $# -gt 0 ]; do
  case $1 in
    --project | -p) project=${2:?"--project needs a name"}; shift 2 ;;
    --services) service=gateway; shift ;;
    --smoke) smoke=1; shift ;;
    --plain) E2E_PLAIN=1; export E2E_PLAIN; shift ;;
    --keep) keep=1; shift ;;
    --help | -h) usage; exit 0 ;;
    --) shift; break ;;
    *) usage >&2; exit 2 ;;
  esac
done
case $project in
  *[!a-z0-9-]* | al- | al--*) valid='' ;;
  al-*) valid=1 ;;
  *) valid='' ;;
esac
[ -n "$valid" ] || { echo 'The name of a project starts with "al-", and then it has a-z, 0-9, and "-".' >&2; exit 2; }
for tool in docker node pnpm openssl keytool; do
  command -v "$tool" > /dev/null || { echo "$tool is missing." >&2; exit 1; }
done

# This script removes the project at the end, so it never uses one that exists already.
label=label=com.docker.compose.project=$project
if [ -n "$(docker ps --all --quiet --filter "$label")$(docker volume ls --quiet --filter "$label")" ]; then
  echo "The project $project exists already. Remove it with tools/compose-remove.sh, or select another name." >&2
  exit 1
fi
"$root/tools/docker-space.sh" --check

free_port() {
  node -e 'const s = require("net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })'
}
# The variables win over deploy/.env. The settings are the defaults of a new instance, except for the ones that this test needs.
GATEWAY_PORT=$(free_port)
E2E_HTTPS_PORT=$(free_port)
E2E_DIRECTORY=$(mktemp -d)
# The stories write their passwords, invites, and sessions into this file, and no log may have one of them.
export E2E_SECRETS=$E2E_DIRECTORY/secrets
export GATEWAY_PORT E2E_HTTPS_PORT E2E_DIRECTORY POSTGRES_PORT=0
export REGISTRATION_MODE='' LIBRARY_OPEN_WINGS='' CRATE_MAX_BOOKS='' CARD_MAX_CROSSED_OUT_LINES='' INSTANCE_NAME='' GATEWAY_PUBLIC_URL='' FEDERATION_DOMAIN='' FEDERATION_MODE='' FEDERATION_PUBLIC_ENDPOINT=''
export CATALOG_GOOGLE_BOOKS_API_KEY='' OTEL_EXPORTER_OTLP_ENDPOINT='' LOG_FORMAT='' LOG_LEVEL='' WEB_APP_PUBLIC=''
export POSTGRES_PASSWORD=test CATALOG_DB_PASSWORD=test LIBRARY_DB_PASSWORD=test FEDERATION_DB_PASSWORD=test SYNC_DB_PASSWORD=test
# One story writes 2,000 books by hand as fast as it can. No story tests these two limits.
export CATALOG_MAX_NEW_RECORDS_PER_DAY=3000 GATEWAY_RECORD_REQUESTS_PER_SECOND=1000
# Each test is a reader at another address, so the limits for one address don't add up. Only this computer reaches the port.
export GATEWAY_TRUSTED_PROXIES=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME

compose() {
  docker compose --project-name "$project" --file "$root/deploy/compose.yaml" --file "$root/deploy/e2e/compose.yaml" \
    --profile all-in-one --profile https "$@"
}

started='' ended=''
finish() {
  code=$?
  # Without the end of the tests, the result is never "passed".
  if [ -z "$ended" ] && [ $code -eq 0 ]; then code=1; fi
  trap - EXIT
  trap '' INT TERM HUP
  if [ -n "$started" ] && [ $code -ne 0 ]; then compose logs --no-color --tail 40 >&2 || true; fi
  if [ -n "$started" ] && [ -n "$keep" ]; then
    cat <<TEXT
The project $project still runs on $url. The first account is "keeper".
  Run tests again:  cd web && E2E_URL=$url pnpm test:e2e
  Remove it:        tools/compose-remove.sh $project
TEXT
  else
    if [ -n "$started" ]; then compose down --volumes --rmi local --remove-orphans || code=1; fi
    for file in ca.key ca.pem ca.srl request.pem extensions trust.p12 secrets logs tls/fullchain.pem tls/privkey.pem; do rm -f "$E2E_DIRECTORY/$file"; done
    for part in "$E2E_DIRECTORY/tls" "$E2E_DIRECTORY"; do [ ! -d "$part" ] || rmdir "$part" || code=1; done
  fi
  if [ $code -eq 0 ]; then echo "e2e: passed after $((($(date +%s) - start) / 60)) min $((($(date +%s) - start) % 60)) s"
  else echo "e2e: FAILED with code $code" >&2; fi
  exit $code
}
start=$(date +%s)
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# One certificate for the stand-in and for Caddy. The user of a container must be able to read the files.
chmod 755 "$E2E_DIRECTORY"
mkdir "$E2E_DIRECTORY/tls"
(
  cd "$E2E_DIRECTORY"
  openssl ecparam -name prime256v1 -genkey -noout -out ca.key
  openssl req -x509 -new -key ca.key -days 2 -subj '/CN=Test authority' -out ca.pem
  openssl ecparam -name prime256v1 -genkey -noout -out tls/privkey.pem
  openssl req -new -key tls/privkey.pem -subj '/CN=localhost' -out request.pem
  printf 'subjectAltName=DNS:localhost,DNS:openlibrary.org,DNS:covers.openlibrary.org\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n' > extensions
  openssl x509 -req -in request.pem -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile extensions -out tls/fullchain.pem
  keytool -importcert -noprompt -alias test -file ca.pem -keystore trust.p12 -storetype PKCS12 -storepass changeit
  chmod 644 trust.p12 tls/fullchain.pem tls/privkey.pem
) > /dev/null 2>&1 || { echo 'The certificates of the test failed.' >&2; exit 1; }

url=http://localhost:$GATEWAY_PORT
echo "Project $project on $url"
started=1
compose up --build --detach --wait --wait-timeout 240 "$service"
echo "The instance is ready after $(($(date +%s) - start)) s."

cd "$root/web"
if [ -n "$smoke" ]; then
  E2E_URL=$url pnpm test:e2e --project=firefox --grep @smoke "$@"
  ended=1
  exit
fi
code=0
E2E_URL=$url E2E_NEW=1 pnpm test:e2e "$@" || code=$?

# The same instance as a server has it: Caddy ends TLS, and the cookie is only for HTTPS.
export GATEWAY_PUBLIC_URL="https://localhost:$E2E_HTTPS_PORT"
compose up --no-build --detach --wait --wait-timeout 240 "$service" proxy
E2E_URL=$url E2E_HTTPS_URL=$GATEWAY_PUBLIC_URL pnpm test:e2e || code=$?

if [ ! -s "$E2E_SECRETS" ]; then
  echo 'The stories wrote no secrets, so the check of the logs has nothing to look for.' >&2
  code=1
elif compose logs --no-color > "$E2E_DIRECTORY/logs" 2>&1 && ! grep -F -c -f "$E2E_SECRETS" "$E2E_DIRECTORY/logs" > /dev/null; then
  echo "No log has one of the $(wc -l < "$E2E_SECRETS" | tr -d ' ') secrets of the stories."
else
  echo 'A log of the containers has a password, an invite, or a session, or the logs are missing.' >&2
  code=1
fi
if [ -n "$keep" ]; then
  # The stories expect an instance without TLS.
  GATEWAY_PUBLIC_URL='' compose up --no-build --detach --wait --wait-timeout 240 "$service" || code=1
fi
ended=1
exit $code
