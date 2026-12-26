---
title: Security notes
description: After this page, you know what is open, what you can do, and what you should protect.
---

## What is public by default

Nothing. After the quick start, only the computer itself reaches the instance. With `compose.server.yaml`, the web app opens on the address in `WEB_APP_ADDRESS`, which is `127.0.0.1` until you change it. Port 443 shows only the [two paths](modes.md#internet) for other instances, and with the contact off, they answer nothing.

## Ports

| Port | What it is | Who may reach it |
|---|---|---|
| 443 | The document and the calls of other instances | The internet, if you want contact |
| 80 | The redirect to HTTPS | The same, optional |
| 8443 | The web app with HTTPS | Your home network or your VPN |
| 8480 | The web app without HTTPS | Only the computer itself |
| 15432 | The database, without `compose.server.yaml` | Only the computer itself |
| 9090, 3000 | Prometheus and Grafana, if you start them | Only the computer itself |
| 8481, 8482, 8483 | The services | Nobody. They trust each caller. |

With an older Docker Engine than 28, a computer in the same network can reach a port on `127.0.0.1`. So use a current version.

## Your powers as the administrator

You can invite readers, turn an account off, delete it, and make a link for a new password. With such a link, you could also take over an account. The owner then gets a letter in the room. It has the day when somebody used the link.

The app shows you no books and no friends of another account. But you own the computer: the database has everything, also private notes, as readable text. Tell your readers.

## Passwords and links

- A password has at least 10 characters. The database stores only a slow hash of it (Argon2id).
- After 10 wrong passwords for one user name, the sign-in for it waits up to 15 minutes. There are also limits for each address.
- A sign-in lasts until 30 days after the last visit. Its cookie isn't visible to scripts, and other websites can't use it.
- A link for a new password and an invite code are like keys. Send them on a way that nobody else reads.

## Protect these files

| File | Why |
|---|---|
| `deploy/.env` | It has the passwords of the database. Only you should be able to read it: `chmod 600 .env`. |
| Each backup | It has all data as readable text, and the private key. |
| The volume `federation-key` | It has the private key of the instance. |

## What the instance calls

- `openlibrary.org` and its server for covers, when a reader looks for a book. With a key in the settings, also Google Books.
- The instances of your readers' friends, after you turn the contact on.
- Caddy or Traefik calls Let's Encrypt for the certificate.

It never calls the project.

## Good habits

1. Update the system and Docker of the computer.
2. [Let new readers in](accounts.md#who-can-register) only with an invite, or let nobody in when everybody has an account.
3. Use a VPN in place of a public sign-in page.
4. Try your backup one time on another computer.

## Report a weakness

Don't write it into a public issue. If the page "Security" of the [repository]({{repository}}/security) offers a private report, use it.
