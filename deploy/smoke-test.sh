#!/bin/sh
# Checks a new instance through the gateway: the first account, a manual edition on a shelf, the settings of the administrator, a
# visit of a friend, and the web app.
# Usage: smoke-test.sh [URL of the gateway]. The instance must have no accounts.
set -eu

url=${1:-http://127.0.0.1:8480}
api=$url/api/v1
# Each account has its own cookies.
owner=$(mktemp)
friend=$(mktemp)
trap 'rm -f "$owner" "$friend"' EXIT
cookies=$owner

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
  failure=0
  answer=$(curl --fail-with-body --silent --show-error --max-time 20 \
    --cookie "$cookies" --cookie-jar "$cookies" --request "$method" "$@" "$path") || failure=$?
  # The caller often gives the answer to jq, which hides the reason of a failure.
  if [ $failure -ne 0 ]; then echo "The answer to $method $path: $answer" >&2; fi
  printf '%s\n' "$answer"
  return $failure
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
# A new account has no room. The app opens the books.
request PUT "$api/library/wings/BOOKS" > /dev/null

edition=$(request POST "$api/books/manual" '{"title":"Smoke test","authors":["Nobody"]}' | jq --raw-output .edition.id)
shelf=$(request GET "$api/library?wing=BOOKS" | jq --raw-output '.shelves[0].id')
item=$(jq --null-input --arg edition "$edition" --arg shelf "$shelf" \
  '{recordId: $edition, target: {place: {type: "SHELF", shelfId: $shelf}, index: 0}}')
id=$(request POST "$api/library/items?wing=BOOKS" "$item" | jq --raw-output .itemId)

library=$(request GET "$api/library?wing=BOOKS")
expect "$(echo "$library" | jq --raw-output '.shelves[0].itemIds[0]')" "$id"
expect "$(echo "$library" | jq --raw-output '.editions[0].title')" 'Smoke test'

# The first account confirms what friends see. Before it, a friend sees no room.
switches='{"showRatings": true, "showDates": true, "showReviews": true, "showWishlist": true, "showProgress": true}'
request PUT "$api/library/sharing" "$switches" > /dev/null

# It then invites a friend, who uses the link and visits the library.
code=$(request POST "$api/auth/invites" | jq --raw-output .code)
link=$(request POST "$api/friends/invites" | jq --raw-output .link)

# Only the administrator sees the contact with other instances. Without a domain, it is off.
federation=$(request GET "$api/admin/federation")
expect "$(echo "$federation" | jq --raw-output 'if .domain == null then .mode else "OFF" end')" OFF

cookies=$friend
account=$(jq --null-input --arg code "$code" \
  '{userName: "smoke-friend", password: "smoke-test-password", displayName: "Friend", inviteCode: $code}')
request POST "$api/auth/register" "$account" > /dev/null
status=$(curl --silent --max-time 20 --cookie "$friend" --output /dev/null --write-out '%{http_code}' "$api/admin/federation")
expect "$status" 403
ticket=$(jq --null-input --arg code "${link##*code=}" '{address: "smoke", invite: {code: $code}}')
friends=$(request POST "$api/friends/requests" "$ticket")
# An instance with a domain adds it to the address.
expect "$(echo "$friends" | jq --raw-output '.friends[0].address | split("@")[0]')" smoke
room=$(request GET "$api/friends/$(echo "$friends" | jq --raw-output '.friends[0].id')/library?wing=BOOKS")
expect "$(echo "$room" | jq --raw-output '.items[0].record.title')" 'Smoke test'

page=$(request GET "$url/")
# Each script and each style sheet that the page names. The browser asks for all of them.
files=$(echo "$page" | grep -Eo '(src|href)="/[^"]*"' | cut -d '"' -f 2)
[ "$(echo "$files" | grep -c '\.js$')" -ge 2 ] || { echo "The page has no scripts: $files" >&2; exit 1; }
for file in $files; do request GET "$url$file" > /dev/null; done
echo 'The instance works.'
