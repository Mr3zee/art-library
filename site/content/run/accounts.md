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

After the first start, your library keeps the value itself, and a change of the file has no effect. [Change it at the front desk](#change-who-can-register), without a restart.

## Invite a reader

1. Ring the bell "Front desk" in the room. Your reader's card comes up.
2. Press the line **Invite**. The card shows a code.
3. Send the code and the address of your library to the new reader.

A code works one time, within 7 days. Everybody who has it can use it, so send it only to that person. When a code went to the wrong person, [cancel the invite](#cancel-an-invite). [Your first visit](../use/first-visit.md) explains to them what to do.

## The keeper's side of the desk

A brass key hangs beside your reader's card, on a small board with a paper tag. Only the administrator has it.

1. Ring the bell "Front desk". The desk comes with your card and the key.
2. Press the key. You walk along the desk to its left end, the keeper's side.
3. Press the key again to go back to your card. Escape and a press into the room do the same.

In a narrow window, pull the desk or use the arrow keys to see all of the keeper's side.

The ledger "Readers" lies there, see [The ledger with all readers](#the-ledger-with-all-readers). Behind it at the left hangs the sign "New readers", see [Change who can register](#change-who-can-register). Behind the ledger stands the [signal box](#the-signal-box), and at its right the [key cabinet](#the-key-cabinet). More objects come later, see [What comes next](../next.md#care-for-the-library-in-the-room). The tag of the key gets a red edge when something needs attention.

| Tag | What to do |
|---|---|
| Keeper's side | Nothing |
| No copy of the key | [Make a backup](backup.md), and keep a copy of the key outside of the computer. |
| Key refused | All other libraries that yours knows refuse its key. See [Troubleshooting](troubleshooting.md#other-libraries-refuse-the-key). |
| Look at the proxy | A setting of your proxy is wrong. Compare it with [Reverse proxies](proxies.md). |

### The card of the library

A printed card stands behind the sign "New readers". It shows the name of your library and, with a domain, the end of each address, for example `@books.example.org`. Press the card to read its small print:

- the address and the port that other libraries connect to
- the version of the app
- a problem with your [reverse proxy](proxies.md), if there is one

**Copy** copies your own complete address: your user name, and then this end. The small print shows it. **Put back** and Escape put the card back.

### The signal box

The box "Other libraries" behind the ledger decides which other libraries can reach yours, and it tests the connection. Press it to come near.

| Position of the lever | Who can send friend requests |
|---|---|
| None | No other library. Your readers can still be friends with each other. |
| Listed | Only the libraries on your list |
| All | The readers of each other library, except for the ones on your block list |

1. Press a position. The guard opens, and a slip says what the position means.
2. Press **Move the lever**. "Leave it" and Escape take the lever back.

The crank tests the connection. This can take 30 seconds. Ten lamps show the results: green is good, yellow is worth a look, and red is a fault. A dark lamp with the word "Not seen" had no test. Then the box prints a strip. Press its end to read what to do. The strip also has a command for a computer in another network.

Two more papers hang out of the box. Press the end of one to read it:

| Paper | What you can do |
|---|---|
| Block and allow | Write a domain into the list "Blocked" or "Allowed", for example `b.example`. `*.b.example` is for all names under it too. Press a line to strike it out. The list "Allowed" counts only with the lever at "Listed". |
| Known libraries | See the libraries that your readers have friends in, and if they answer. **Block** writes one into the list "Blocked". |

Friendships with a blocked library pause, and none ends. They go on when you strike the line out.

For a new domain, a strip shows the four steps in their safe order: keep a copy of the key, test the connection, move the lever, and test again.

- The box forgets the results when you close the page or move the lever.
- Without a domain, a pin locks the lever. The tag says "No address yet". See [Your own server](server.md).
- A cloth over the box means that the contact service doesn't answer. Look at the [log](troubleshooting.md).

### The key cabinet

The key of your library hangs in the cabinet at the right of the signal box. Other libraries know yours by this key. Press the cabinet to come near, and its door opens.

| Place | What hangs there |
|---|---|
| In use | The key that the library uses now. Its tag has the ID of the key. A red tag means that all known libraries refuse the key, see [Troubleshooting](troubleshooting.md). |
| Copy | A brass key when you have a copy. Without a copy, only the painted outline of a key. |
| The third hook | Nothing, or a new key that waits for its document |

- **Confirm a copy:** make a [backup](backup.md) first. Then press the outline and **I have the copy**.
- **Make a new key:** press the key in use, and then **Make the new key**. Do this only when somebody else can have your key. All friends must load the new key, and the old backup is useless then. Make a new backup after it.
- **End a change that waits:** the library couldn't load its own public document. Look at the document from another network. When it has the new key, press the key on the third hook and **The document has the new key**.
- **Read the document:** press the folded paper in the door. Other libraries read this document at your address. **Copy** takes its text.

"Leave it" and Escape take each action back before its second press. Without a domain, the cabinet has no key. When you have no copy, a letter in the rack leads to the cabinet.

### The ledger with all readers

Press the ledger to open it. Each reader has one paper strip, in the order of the user names. A strip shows:

- the user name, and the display name below it
- the day of the registration
- "Keeps the keys" on your own strip
- "Off" on a gray strip: this reader can't sign in
- "New" for a reader who came after you last looked into the ledger

With new readers, the first page has words such as "3 new" beside the title. Press them to go from one new reader to the next. The marks are gone the next time that you open the ledger.

The tabs at the edge of the pages have the first letters of the user names. Press one to go to its first reader. The tab "#" is for names that start with a digit or a sign, and the lowest tab, "Invites", opens the page with the [open invites](#cancel-an-invite).

| Key | What it does |
|---|---|
| Arrow up, Arrow down | Goes to the next strip |
| Arrow left, Arrow right | Turns a page |
| Home, End | Goes to the first or to the last strip |
| A letter | Goes to the next user name with this first letter |
| Enter | Takes the strip out of the ledger |
| Escape | Puts the strip back, or closes the ledger |

Press a strip to take it out. It unfolds and shows what you can do:

| Words | What happens |
|---|---|
| Turn off | This reader can't sign in any more, and all open sessions end. No data is lost. The strip goes back with its gray side up. |
| Turn on | This reader can sign in again with the old password |
| New password | Makes [a link for a new password](#a-lost-password), in an envelope |
| Cancel the link | Only when such a link is open. The envelope comes out, and "Tear the envelope" ends the link. |
| Delete | Only on a gray strip. The account and all of its books, reviews, and notes are gone for good. |
| Other libraries | A box that is only there when your library has a domain. Without the tick, the friendships of this reader with other libraries pause. |

"Turn off" and "Delete" need two presses. The first one shows what happens, and the second one does it. Your own strip is glued to the page: you can't turn off or delete your own account.

### Cancel an invite

The ledger has a shorter slip for each open invite, on a page of their own after the readers. The tab "Invites" opens this page. It shows the last day of the invite and who made it, but not the code.

1. Press the slip. It comes out of the ledger.
2. Press **Cancel this invite**. The slip tears, and from now on nobody can use its code.

"Put back" keeps the invite. When somebody used the code already, the slip tears too, and the new reader has a strip the next time that you open the ledger.

## Accounts in the terminal

The room has an object for each of these tasks. The terminal is a second way. Use `curl` and `jq` on the computer of the instance.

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

The sign "New readers" hangs at [the keeper's side of the desk](#the-keepers-side-of-the-desk). It has three sides: "everybody", "with an invite", and "nobody now". The side at the front holds.

1. Press the left or the right half of the sign. It turns halfway, and a paper slip says what the next side means. Nothing has changed yet.
2. Press **Turn the sign**. The new side is at the front, and the change works at once.

"Turn it back" and Escape keep the old side. With the keyboard, go to one half of the sign with Tab and press Enter, two times.

In the terminal, after [the sign-in](#accounts-in-the-terminal):

```sh
curl --silent --cookie "$cookies" --request PUT --json '{"registrationMode": "CLOSED"}' $api/admin/registration
```

Write `INVITE` or `OPEN` in place of `CLOSED` for the other values. All accounts and codes stay, and a code works only with `INVITE`.

## A lost password

Nobody can read a password, not even you. Make a link for a new one:

1. Take the strip of the reader out of [the ledger](#the-ledger-with-all-readers), and press **New password**. A blank envelope comes.
2. Press **Write the link**. A link that you made before for this reader stops working.
3. Press **Copy**. Your library can't show the link again.
4. Press **Seal it**. The envelope goes behind the strip, and its end with the red seal stays visible in the ledger. The strip shows until when the link works.
   When this time is over, the seal breaks, the empty envelope goes away, and the time is struck through.

To end a link early, press **Cancel the link** on the strip, and then **Tear the envelope**. In the terminal, this command makes a link:

```sh
curl --silent --cookie "$cookies" --request POST $api/admin/accounts/$id/password-link
```

The answer has the link and its end.

A link works one time, within 1 hour. Everybody with the link can take over the account.

Send the link to the owner of the account, on a way that nobody else reads. It opens a card for the new password, see [Forgot the password?](../use/first-visit.md#forgot-the-password).

## Turn an account off, or on again

Take the strip of the reader out of [the ledger](#the-ledger-with-all-readers), and press "Turn off" or "Turn on". In the terminal:

```sh
curl --silent --cookie "$cookies" --request PUT --json '{"state": "OFF"}' $api/admin/accounts/$id/state
```

The person can't sign in any more. No data is lost. Write `ACTIVE` in place of `OFF` to turn the account on again.

## Delete an account

[Turn the account off](#turn-an-account-off-or-on-again) first. Your library refuses to delete an account that is on. Then take the gray strip out of [the ledger](#the-ledger-with-all-readers), and press "Delete". In the terminal:

```sh
curl --silent --cookie "$cookies" --request DELETE $api/admin/accounts/$id
```

> [!WARNING]
> This deletes the account with all of its books, reviews, and notes at once. Only a backup brings it back.

You can't turn off or delete your own account.

## A copy of your own data

Each reader can make a copy of their own library. Nobody can make one of another account, not even you. The reader signs in with their own user name, as in [Accounts in the terminal](#accounts-in-the-terminal). On another computer than the one of the instance, the line `api=` needs the address of your library.

```sh
curl --fail --cookie "$cookies" --json '{"privateNotes": true}' --output my-library.zip $api/library/export
```

Write `false` in place of `true` to leave out all private notes. [Privacy in plain words](../use/privacy.md#take-your-data-with-you) has the content of the file and the limits. The copy doesn't replace a [backup](backup.md): an instance can't read it back in.

## Sign out

```sh
curl --cookie "$cookies" --request POST $api/auth/logout
rm "$cookies"
```

Without the sign-out, a copy of the file still works.

## What you can see

The list shows the user name, the name, and the day of the registration. The app never shows you the books or the friends of another account. Your access to the database does, so tell your readers about it.
