#!/bin/sh
# Checks a new instance through the gateway: the first account, a manual edition on a shelf, and the web app.
# Usage: smoke-test.sh [URL of the gateway]. The instance must have no accounts.
set -eu

url=${1:-http://127.0.0.1:8480}
api=$url/api/v1
cookies=$(mktemp)
trap 'rm -f "$cookies"' EXIT

# Usage: request METHOD PATH [JSON]
request() {
  echo "$1 $2" >&2
  if [ $# -eq 3 ]; then
    set -- "$@" --header 'Content-Type: application/json' --data "$3"
    method=$1 path=$2
    shift 3
  else
    method=$1 path=$2
    shift 2
  fi
  curl --fail-with-body --silent --show-error --max-time 20 \
    --cookie "$cookies" --cookie-jar "$cookies" --request "$method" "$@" "$path"
}

expect() {
  if [ "$1" != "$2" ]; then
    echo "Expected \"$2\", but it is \"$1\"." >&2
    exit 1
  fi
}

login='{"userName":"smoke","password":"smoke-test-password"}'
account=$(echo "$login" | jq '.displayName = "Smoke test"')
expect "$(request POST "$api/auth/register" "$account" | jq --raw-output .role)" ADMINISTRATOR
request POST "$api/auth/logout" > /dev/null
request POST "$api/auth/login" "$login" > /dev/null

edition=$(request POST "$api/books/manual" '{"title":"Smoke test","authors":["Nobody"]}' | jq --raw-output .edition.id)
shelf=$(request GET "$api/library" | jq --raw-output '.shelves[0].id')
item=$(jq --null-input --arg edition "$edition" --arg shelf "$shelf" \
  '{editionId: $edition, target: {place: {type: "SHELF", shelfId: $shelf}, index: 0}}')
id=$(request POST "$api/library/items" "$item" | jq --raw-output .itemId)

library=$(request GET "$api/library")
expect "$(echo "$library" | jq --raw-output '.shelves[0].itemIds[0]')" "$id"
expect "$(echo "$library" | jq --raw-output '.editions[0].title')" 'Smoke test'

page=$(request GET "$url/")
script=$(echo "$page" | sed -n 's/.*<script[^>]* src="\([^"]*\)".*/\1/p')
[ -n "$script" ] || { echo 'The page has no script.' >&2; exit 1; }
request GET "$url$script" > /dev/null
echo 'The instance works.'
