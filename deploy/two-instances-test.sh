#!/bin/sh
# Checks two instances that talk through their reverse proxies with TLS. See --help.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
deploy=$root/deploy
name=$(basename "$root" | tr 'A-Z_.' 'a-z--')
project=al-$name-two
proxy=caddy

usage() {
  cat <<TEXT
Usage: deploy/two-instances-test.sh [--project NAME] [--proxy caddy|nginx|traefik]

Builds the images and starts two new instances with the files for a real server: a.test with one container for each service, and b.test
with one container for all. Each has its own reverse proxy. A private network with its own DNS server is their internet, and a test
authority signs their certificates. Then two users become friends, visit each other, and copy a book, and the key of one instance changes.
The test also sends the requests of an attacker to each proxy.

It needs docker, node, and openssl, and no fixed port. It never asks a real DNS server or a real authority. At the end, also after a
failure, it removes its containers, networks, volumes, and images.

  --project NAME  The start of the names of the three Compose projects: NAME-a, NAME-b, and NAME-net. The default for this worktree is
                  $project. Use a name that starts with "al-", so that tools/compose-remove.sh accepts it.
  --proxy PROXY   The reverse proxy of both instances. The default is caddy.
TEXT
}

while [ $# -gt 0 ]; do
  case $1 in
    --project | -p) project=${2:?"--project needs a name"}; shift 2 ;;
    --proxy) proxy=${2:?"--proxy needs a name"}; shift 2 ;;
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
  for part in "$directory/a" "$directory/b" "$directory"; do [ ! -d "$part" ] || rmdir "$part" || code=1; done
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
export POSTGRES_PASSWORD=test CATALOG_DB_PASSWORD=test LIBRARY_DB_PASSWORD=test FEDERATION_DB_PASSWORD=test
export FEDERATION_MODE='' FEDERATION_PUBLIC_ENDPOINT='' FEDERATION_SOURCE_LIMITS='' OTEL_EXPORTER_OTLP_ENDPOINT='' PUBLIC_HOST='' GATEWAY_PUBLIC_URL=''
export LOG_LEVEL='' LOG_FORMAT='' REGISTRATION_MODE='' COMPOSE_PROFILES='' COMPOSE_FILE=''
export FEDERATION_DOMAIN PROXY_SUBNET PROXY_ADDRESS TEST_ADDRESS TLS_DIRECTORY WEB_APP_PUBLIC GATEWAY_PORT TEST_HTTP_PORT TEST_PUBLIC_PORT TEST_WEB_APP_PORT
a_ports="$(free_port) $(free_port) $(free_port) $(free_port)"
b_ports="$(free_port) $(free_port) $(free_port) $(free_port)"

# Usage: use INSTANCE NETWORK ADDRESS PORTS... It selects the instance for all later commands.
use() {
  instance=$project-$1 FEDERATION_DOMAIN=$1.test PROXY_SUBNET=$2.0/24 PROXY_ADDRESS=$2.250 TEST_ADDRESS=$3 TLS_DIRECTORY=$directory/$1
  GATEWAY_PORT=$4 TEST_HTTP_PORT=$5 TEST_PUBLIC_PORT=$6 TEST_WEB_APP_PORT=$7
}
# shellcheck disable=SC2086
use_a() { use a "$a_network" "$A_ADDRESS" $a_ports; WEB_APP_PUBLIC=false service=gateway; }
# shellcheck disable=SC2086
use_b() { use b "$b_network" "$B_ADDRESS" $b_ports; WEB_APP_PUBLIC=true service=all-in-one; }
compose() {
  set -- --file "$deploy/two-instances/compose.yaml" --profile all-in-one "$@"
  if [ "$proxy" != caddy ]; then set -- --file "$deploy/proxies/$proxy.yaml" "$@"; fi
  docker compose --project-name "$instance" --file "$deploy/compose.yaml" --file "$deploy/compose.server.yaml" "$@"
}
internet() {
  docker compose --project-name "$project-net" --file "$deploy/two-instances/internet.yaml" "$@"
}
# Usage: check STEP. The ports are the ones of both instances.
check() {
  # shellcheck disable=SC2086
  node "$deploy/two-instances/check.mjs" "$1" "$directory/ca.pem" $a_ports $b_ports
}

echo "Projects $project-a, $project-b, and $project-net with $proxy"
started=1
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
echo "The two instances work with $proxy."
