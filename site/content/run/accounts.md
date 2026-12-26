---
title: Accounts
description: After this page, you can invite readers, help with a lost password, and remove an account.
---

## Who can register

`REGISTRATION_MODE` in `deploy/.env` decides it at the first start:

| Value | Meaning |
|---|---|
| `invite` | A new reader needs a code from you. This is the default. |
| `closed` | Nobody can register. |
| `open` | Everybody who reaches the sign-in page can register. Never use it on the internet. |

The first account of an instance can always register, and it becomes the administrator. There is no way to make a second administrator yet.

After the first start, your library keeps the value itself, and a change of the file has no effect. [Change it in the terminal](#change-who-can-register), without a restart.

## Invite a reader

1. Ring the bell "Front desk" in the room. Your reader's card comes up.
2. Press the line **Invite**. The card shows a code.
3. Send the code and the address of your library to the new reader.

A code works one time, within 7 days. Everybody who has it can use it, so send it only to that person. [Your first visit](../use/first-visit.md) explains to them what to do.

## Accounts in the terminal

The room has no objects for the other tasks yet. Until then, use `curl` and `jq` on the computer of the instance.

First sign in. The first command asks for your password and doesn't show it. Run it alone, and then the next ones:

```sh
printf 'Password: ' && IFS= read -rs password
```

```sh
api=http://localhost:8480/api/v1
cookies=$(umask 077 && mktemp)
printf '%s' "$password" | jq --raw-input --slurp '{userName: "ann", password: .}' |
  curl --cookie-jar "$cookies" --json @- $api/auth/login
unset password
```

Write your own user name in place of `ann`. Everybody with the file in `$cookies` is the administrator, so [delete it at the end](#sign-out).

List the accounts, and take the ID of one of them, here of the user `ben`:

```sh
curl --silent --cookie "$cookies" $api/admin/accounts |
  jq --raw-output '.accounts[] | [.id, .userName, .role, .state] | @tsv'
id=$(curl --silent --cookie "$cookies" $api/admin/accounts |
  jq --raw-output '.accounts[] | select(.userName == "ben") | .id')
```

## Change who can register

```sh
curl --silent --cookie "$cookies" --request PUT --json '{"registrationMode": "CLOSED"}' $api/admin/registration
```

Write `INVITE` or `OPEN` in place of `CLOSED` for the other values. The change works at once. All accounts and codes stay, and a code works only with `INVITE`.

## A lost password

Nobody can read a password, not even you. Make a link for a new one:

```sh
curl --silent --cookie "$cookies" --request POST $api/admin/accounts/$id/password-link
```

The answer has the link and its end. It works one time, within 1 hour. Everybody with the link can take over the account.

> [!COMING]
> The web app has no page for this link yet. Until then, the owner of the account can use its code, the part after `code=`, in a terminal:
>
> ```sh
> curl --json '{"code": "THE-CODE", "newPassword": "a new long password"}' http://localhost:8480/api/v1/auth/password-link
> ```

## Turn an account off, or on again

```sh
curl --silent --cookie "$cookies" --request PUT --json '{"state": "OFF"}' $api/admin/accounts/$id/state
```

The person can't sign in any more. No data is lost. Write `ACTIVE` in place of `OFF` to turn the account on again.

## Delete an account

[Turn the account off](#turn-an-account-off-or-on-again) first. Your library refuses to delete an account that is on.

```sh
curl --silent --cookie "$cookies" --request DELETE $api/admin/accounts/$id
```

> [!WARNING]
> This deletes the account with all of its books, reviews, and notes at once. Only a backup brings it back.

You can't turn off or delete your own account.

## Sign out

```sh
curl --cookie "$cookies" --request POST $api/auth/logout
rm "$cookies"
```

Without the sign-out, a copy of the file still works.

## What you can see

The list shows the user name, the name, and the day of the registration. The app never shows you the books or the friends of another account. Your access to the database does, so tell your readers about it.
