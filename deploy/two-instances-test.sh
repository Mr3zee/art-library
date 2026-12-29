#!/bin/sh
# Checks two instances that talk through their reverse proxies with TLS. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
deploy=$root/deploy
name=$(basename "$root" | tr 'A-Z_.' 'a-z--')
project=al-$name-two
proxy=caddy
b_from=

usage() {
  cat <<TEXT
Usage: deploy/two-instances-test.sh [--project NAME] [--proxy caddy|nginx|traefik] [--b-from DIRECTORY]

Builds the images and starts two new instances with the files for a real server: a.test with one container for each service, and b.test
with one container for all. Each has its own reverse proxy. A private network with its own DNS server is their internet, and a test
authority signs their certificates. Then two users become friends, visit all rooms of each other, and copy a book, and the key of one instance
changes.
The test also sends the requests of an attacker to each proxy, looks for open ports in the network of the proxy, takes the database from
each \`federation\`, and restores a.test from a backup.

It needs docker, node, and openssl, and no fixed port. It never asks a real DNS server or a real authority. At the end, also after a
failure, it removes its containers, networks, volumes, and images.

  --project NAME  The start of the names of the three Compose projects: NAME-a, NAME-b, and NAME-net. The default for this worktree is
                  $project. Use a name that starts with "al-", so that tools/compose-remove.sh accepts it.
  --proxy PROXY   The reverse proxy of both instances. The default is caddy.
  --b-from DIRECTORY
                  Builds b.test from another checkout of this repository, for example a worktree with an older commit. So two releases visit
                  each other. The files of deploy/ still come from this checkout.
TEXT
}

while [ $# -gt 0 ]; do
  case $1 in
    --project | -p) project=${2:?"--project needs a name"}; shift 2 ;;
    --proxy) proxy=${2:?"--proxy needs a name"}; shift 2 ;;
    --b-from) b_from=$(cd "${2:?"--b-from needs a directory"}" && pwd); shift 2 ;;
    --help | -h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
case $proxy in
  caddy | nginx | traefik) ;;
  *) usage >&2; exit 2 ;;
esac

# This script removes the projects at the end, so it never uses one that exists already.
for name in "$project-a" "$project-b" "$project-net"; do
  label=label=com.docker.compose.project=$name
  if [ -n "$(docker ps --all --quiet --filter "$label")$(docker volume ls --quiet --filter "$label")$(docker network ls --quiet --filter "$label")" ]; then
    echo "The project $name exists already. Remove it with tools/compose-remove.sh, or select another name." >&2
    exit 1
  fi
done

"$root/tools/docker-space.sh" --check

free_port() {
  node -e 'const s = require("net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })'
}
# Sets `network` to the start of a free /24 network. Docker refuses one that another network has.
number=0
free_network() {
  while [ $number -lt 250 ]; do
    number=$((number + 1))
    network=10.213.$number
    if docker network create --subnet "$network.0/24" "$project-probe" > /dev/null 2>&1; then
      docker network rm "$project-probe" > /dev/null
      return
    fi
  done
  echo 'No free network in 10.213.0.0/16.' >&2
  exit 1
}

directory=$(mktemp -d)
started=
finish() {
  code=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [ -n "$started" ]; then
    for select in use_a use_b; do
      $select
      if [ $code -ne 0 ]; then compose logs --tail 40 >&2 || true; fi
      compose down --volumes --rmi local || code=1
    done
    internet down --volumes || code=1
  fi
  for file in ca.key ca.pem ca.srl a/fullchain.pem a/privkey.pem a/request.pem b/fullchain.pem b/privkey.pem b/request.pem extensions; do
    rm -f "$directory/$file"
  done
  # The backup has a private key and hashes of passwords.
  for file in catalog.dump library.dump federation.dump covers.tar keys/instance.key keys/instance.key.next; do
    rm -f "$directory/backup/$file"
  done
  rm -f "$directory/output"
  for part in "$directory/a" "$directory/b" "$directory/backup/keys" "$directory/backup" "$directory"; do [ ! -d "$part" ] || rmdir "$part" || code=1; done
  exit $code
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

echo 'A test authority and two certificates.'
key() { openssl ecparam -name prime256v1 -genkey -noout -out "$1"; }
key "$directory/ca.key"
openssl req -x509 -new -key "$directory/ca.key" -days 2 -subj '/CN=Test authority' -out "$directory/ca.pem"
for host in a b; do
  mkdir "$directory/$host"
  key "$directory/$host/privkey.pem"
  openssl req -new -key "$directory/$host/privkey.pem" -subj "/CN=$host.test" -out "$directory/$host/request.pem"
  printf 'subjectAltName=DNS:%s.test\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n' "$host" > "$directory/extensions"
  openssl x509 -req -in "$directory/$host/request.pem" -CA "$directory/ca.pem" -CAkey "$directory/ca.key" -CAcreateserial -days 2 \
    -extfile "$directory/extensions" -out "$directory/$host/fullchain.pem" 2> /dev/null
done
rm -f "$directory/ca.key"

free_network && internet_network=$network
free_network && a_network=$network
free_network && b_network=$network
# The variables win over deploy/.env.
export INTERNET_SUBNET=$internet_network.0/24 DNS_ADDRESS=$internet_network.250 A_ADDRESS=$internet_network.251 B_ADDRESS=$internet_network.252
export TEST_INTERNET=${project}-net_default TEST_CA=$directory/ca.pem POSTGRES_PORT=0 PROXY_IPV6=false WEB_APP_ADDRESS=127.0.0.1
export POSTGRES_PASSWORD=test CATALOG_DB_PASSWORD=test LIBRARY_DB_PASSWORD=test FEDERATION_DB_PASSWORD=test SYNC_DB_PASSWORD=test
export FEDERATION_MODE='' FEDERATION_PUBLIC_ENDPOINT='' FEDERATION_SOURCE_LIMITS='' OTEL_EXPORTER_OTLP_ENDPOINT='' PUBLIC_HOST='' GATEWAY_PUBLIC_URL=''
export LOG_LEVEL='' LOG_FORMAT='' REGISTRATION_MODE='' LIBRARY_OPEN_WINGS=books,video,games CRATE_MAX_BOOKS='' CARD_MAX_CROSSED_OUT_LINES='' COMPOSE_PROFILES=''
# The check adds 520 books by hand as fast as it can. It doesn't test these two limits; the tests of the gateway and the catalog do.
export CATALOG_MAX_NEW_RECORDS_PER_DAY=3000 GATEWAY_RECORD_REQUESTS_PER_SECOND=1000
export COMPOSE_PROJECT_NAME FEDERATION_DOMAIN PROXY_SUBNET PROXY_RANGE PROXY_ADDRESS TEST_ADDRESS TLS_DIRECTORY WEB_APP_PUBLIC GATEWAY_PORT TEST_HTTP_PORT TEST_PUBLIC_PORT TEST_WEB_APP_PORT
a_ports="$(free_port) $(free_port) $(free_port) $(free_port)"
b_ports="$(free_port) $(free_port) $(free_port) $(free_port)"

# Usage: use INSTANCE NETWORK ADDRESS PORTS... It selects the instance for all later commands.
use() {
  COMPOSE_PROJECT_NAME=$project-$1 FEDERATION_DOMAIN=$1.test PROXY_SUBNET=$2.0/24 PROXY_RANGE=$2.0/25 PROXY_ADDRESS=$2.250 TEST_ADDRESS=$3 TLS_DIRECTORY=$directory/$1
  GATEWAY_PORT=$4 TEST_HTTP_PORT=$5 TEST_PUBLIC_PORT=$6 TEST_WEB_APP_PORT=$7
}
# shellcheck disable=SC2086
use_a() { use a "$a_network" "$A_ADDRESS" $a_ports; WEB_APP_PUBLIC=false service=gateway COMPOSE_FILE=$files; }
# shellcheck disable=SC2086
use_b() { use b "$b_network" "$B_ADDRESS" $b_ports; WEB_APP_PUBLIC=true service=all-in-one COMPOSE_FILE=$files${b_from:+:$deploy/two-instances/other-build.yaml}; }
# As in the .env of a server. deploy/backup.sh and deploy/restore.sh use it too.
export COMPOSE_FILE OTHER_BUILD=$b_from
files=$deploy/compose.yaml:$deploy/compose.server.yaml
if [ "$proxy" != caddy ]; then files=$files:$deploy/proxies/$proxy.yaml; fi
files=$files:$deploy/two-instances/compose.yaml
compose() {
  docker compose --profile all-in-one "$@"
}
internet() {
  docker compose --project-name "$project-net" --file "$deploy/two-instances/internet.yaml" "$@"
}
# Usage: check STEP. The ports are the ones of both instances.
check() {
  # shellcheck disable=SC2086
  node "$deploy/two-instances/check.mjs" "$1" "$directory/ca.pem" $a_ports $b_ports
}

fail() {
  echo "$1" >&2
  exit 1
}
wait_for() {
  what=$1 tries=0
  shift
  until "$@"; do
    tries=$((tries + 1))
    [ $tries -lt 120 ] || fail "No $what after 60 seconds"
    sleep 0.5
  done
}

# Usage: check_ports PORT... It connects from a container that is only in the network of the proxy. The given ports must be the only open ones.
check_ports() {
  open=$(docker run --rm --name "$COMPOSE_PROJECT_NAME-helper" --network "${COMPOSE_PROJECT_NAME}_proxy" --entrypoint sh postgres:18-alpine -c '
    for port in 5432 8480 8481 8482 8483 8484; do
      for name in art-library-web art-library-federation; do
        if nc -z -w 2 $name $port 2> /dev/null; then echo $port; break; fi
      done
    done' | tr '\n' ' ')
  [ "$open" = "$1 " ] || fail "$FEDERATION_DOMAIN: the network of the proxy has the open ports \"$open\", but not only \"$1\"."
}

sql() {
  compose exec -T --env PGAPPNAME="$1" postgres psql --username postgres --dbname federation --quiet --tuples-only --no-align --command "$2"
}
# Takes the lock of the database, as another process does after a break of the connection. The number is the key of `DatabaseLock`.
take_database() {
  # In one call, so that `federation` can't take the lock again between the two statements.
  sql other "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'federation' AND usename = 'federation';
    SELECT pg_advisory_lock(107144207427938); SELECT pg_sleep(300)" > /dev/null 2>&1 &
  other=$!
}
give_back_database() {
  sql test "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'other'" > /dev/null
  wait $other || true
}
inspect() {
  docker inspect --format "$2" "$(compose ps --all --quiet "$1")"
}
is_restarted() {
  [ "$(inspect federation '{{.RestartCount}}')" -gt 0 ]
}
has_stopped() {
  compose logs --no-color "$1" 2>&1 | grep -q 'stops now, because it doesn'
}
is_port_closed() {
  ! docker run --rm --name "$COMPOSE_PROJECT_NAME-helper" --network "${COMPOSE_PROJECT_NAME}_proxy" --entrypoint nc postgres:18-alpine \
    -z -w 2 art-library-federation 8484 2> /dev/null
}

echo "Projects $project-a, $project-b, and $project-net with $proxy"
started=1
echo 'The passwords of the example start no server.'
use_a
# Usage: refuse_passwords NAMES COMMAND... The command starts Postgres.
refuse_passwords() {
  names=$1
  shift
  if "$@" up --detach --wait postgres > "$directory/output" 2>&1; then fail 'Postgres started with a password of development.'; fi
  [ -z "$(compose ps --quiet --status running)" ] || fail 'A container runs with a password of development.'
  compose logs --no-color check-passwords > "$directory/output" 2>&1
  grep -q "development: $names\." "$directory/output" || { cat "$directory/output" >&2; fail "No message names $names."; }
}
# Without the exported passwords, Compose reads only the example.
refuse_passwords 'POSTGRES_PASSWORD CATALOG_DB_PASSWORD LIBRARY_DB_PASSWORD FEDERATION_DB_PASSWORD SYNC_DB_PASSWORD' \
  env -u POSTGRES_PASSWORD -u CATALOG_DB_PASSWORD -u LIBRARY_DB_PASSWORD -u FEDERATION_DB_PASSWORD -u SYNC_DB_PASSWORD docker compose --env-file "$deploy/.env.example"
refuse_passwords LIBRARY_DB_PASSWORD env LIBRARY_DB_PASSWORD=library docker compose

internet up --detach
for select in use_a use_b; do
  $select
  compose up --build --detach --wait --wait-timeout 240 "$service"
done
# The first account is the administrator, so it comes before the instance is on the internet.
check accounts
for select in use_a use_b; do
  $select
  compose up --detach --wait --wait-timeout 60 --no-deps proxy
done
check instances

echo 'The network of the proxy has only the two ports that the proxy needs.'
for select in use_a use_b; do
  $select
  check_ports '8480 8484'
done

echo 'A process of federation that loses its database stops.'
use_a
take_database
wait_for 'restart of federation' is_restarted
has_stopped federation || fail 'federation has no message about the end.'
give_back_database
compose up --detach --wait --wait-timeout 120 --no-build federation
use_b
take_database
wait_for 'message of all-in-one' has_stopped all-in-one
wait_for 'closed port of all-in-one' is_port_closed
# The own library works in the same process.
[ "$(inspect all-in-one '{{.RestartCount}} {{.State.Running}}')" = '0 true' ] || fail 'all-in-one started again.'
curl --fail --silent --show-error --max-time 20 "http://127.0.0.1:$GATEWAY_PORT/api/v1/ready" > /dev/null
give_back_database
compose restart all-in-one
compose up --detach --wait --wait-timeout 120 --no-build all-in-one
check friends

echo 'A backup of a.test, and a restore to an empty instance.'
use_a
"$deploy/backup.sh" "$directory/backup"
compose down --volumes
"$deploy/restore.sh" "$directory/backup"
# The files for a server are in use: Postgres has no port on the host, and it starts with the computer.
[ "$(inspect postgres '{{.HostConfig.RestartPolicy.Name}} {{len .HostConfig.PortBindings}}')" = 'unless-stopped 0' ] ||
  fail 'The restore made Postgres without the files for a server.'
compose up --detach --wait --wait-timeout 240 --no-build gateway
compose up --detach --wait --wait-timeout 60 --no-build --no-deps proxy
check friends
echo "The two instances work with $proxy."
