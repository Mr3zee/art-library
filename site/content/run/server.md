---
title: On a server
description: After this page, an instance runs behind a reverse proxy with HTTPS and a domain of your own.
---

This guide is for a rented server, or for a computer at home that the internet reaches. For the home network only, read [At home](home.md): it is shorter.

> [!WARNING]
> Don't open an instance to the internet with data that matters to you yet. The project tested this setup with two instances on one computer and with its own certificates. It did not test it with a real domain, a certificate from Let's Encrypt, a home router, or a tunnel.

All commands run in the directory `deploy`. **Don't add the option `-f` to a command.** The file `.env` names the files of your setup, and `-f` replaces them. Then the database port opens, and the proxy loses the services.

## What you need

- Everything from [Start here](index.md#what-you-need).
- **A domain that you own**, for example `library.example`. It can't change later, because it is a part of the address of each reader: `ann@library.example`.
- **DNS:** an A record with the public address of the server. Add an AAAA record only when the server has IPv6.
- **Port 443** open from the internet. Port 80 is optional. It only sends a browser to HTTPS.

## 1. Prepare the settings

```sh
git clone {{repository}}.git art-library
cd art-library/deploy
cp .env.example .env
chmod 600 .env
```

Set these lines in `.env`:

```ini
COMPOSE_FILE=compose.yaml:compose.server.yaml
FEDERATION_DOMAIN=library.example

# Five different passwords, each one from: openssl rand -hex 24
POSTGRES_PASSWORD=
CATALOG_DB_PASSWORD=
LIBRARY_DB_PASSWORD=
FEDERATION_DB_PASSWORD=
SYNC_DB_PASSWORD=

# The address of this server in your home network or in your VPN.
WEB_APP_ADDRESS=192.168.1.10
```

- The database reads the passwords only at its first start. A server with an empty or a default password doesn't start.
- **Never use the public address in `WEB_APP_ADDRESS`.** Everybody on the internet would reach your sign-in page. Without a home network or a VPN, leave the line out. Then only the server itself reaches the web app, and you use an SSH tunnel.
- When the server has IPv6, also set `PROXY_IPV6=true`. Otherwise all callers with IPv6 share one limit.

## 2. Create the first account

The first account is the administrator. So create it before the proxy starts, while only the server itself reaches the web app:

```sh
docker compose up --build --detach --wait gateway
```

Open a tunnel from your own computer. The first number is a free port there:

```sh
ssh -N -L 8480:127.0.0.1:8480 USER@SERVER
```

Then open `http://localhost:8480` in the browser on your computer, and fill in the first card at the front desk. Ctrl+C in the terminal closes the tunnel.

## 3. Close all other ports

| Port | From the internet |
|---|---|
| 443 | Open |
| 80 | Open only if you want the redirect to HTTPS |
| 22 (SSH) and your VPN | Only when you need it. Allow SSH only with keys. |
| 8443 | **Closed.** This is the web app. |
| All others | Closed |

- On a rented server, use the firewall in the settings of your provider.
- **A firewall on the server itself isn't enough.** Docker writes its own rules before the ones of `ufw` and `firewalld`, so these tools don't close a port that Docker opened. Put your rules into the chain `DOCKER-USER`.
- At home, the router is the firewall. Forward only port 443.

## 4. Start the proxy

```sh
docker compose up --detach --wait
```

The proxy is Caddy. It gets a certificate from Let's Encrypt, which can take a minute. If it fails, `docker compose logs proxy` has the reason. For nginx or Traefik, see [Reverse proxies](proxies.md).

Open `https://library.example:8443` in your home network, and sign in. Then check the ports from another network, for example with a phone as the access point:

```sh
for port in 80 443 3000 5432 8443 8480 8481 8482 8483 8484 9090 15432; do
  nc -z -w 3 library.example $port 2> /dev/null && echo "$port is open"
done
```

Only 443, and 80 if you want it, may be in the answer.

## 5. Make a backup

The start with a domain made the key of your instance. Without this key, each friend on another instance must confirm a new one. So make a [backup](backup.md) now:

```sh
./backup.sh /srv/backup/2026-12-24
```

## 6. Test the connection

Use the [signal box](accounts.md#the-signal-box) in the room: turn its crank, and read its strip.

The terminal can do the same. [Sign in there](accounts.md#accounts-in-the-terminal) first, and then run:

```sh
curl --silent --cookie "$cookies" --request POST $api/admin/federation/self-test | jq
```

The instance calls itself through its public address. `DOCUMENT` shows `NOT_CHECKED` with `MODE_OFF`, because the contact is still off. All other checks must be `OK`. `CAA_RECORD` can be a warning. [Troubleshooting](troubleshooting.md#the-self-test) explains each result.

A test from inside can't prove that the internet reaches you. The answer has a command in `outsideCommand`: run it on a computer in another network.

## 7. Turn on the contact

Until now, no other instance gets an answer. First confirm that you have the backup of the key. Then select a [mode](modes.md#internet). The [key cabinet](accounts.md#the-key-cabinet) and the lever of the signal box do both in the room.

```sh
key=$(curl --silent --cookie "$cookies" $api/admin/federation | jq --raw-output .key.id)
curl --cookie "$cookies" --request PUT --json "{\"keyId\": \"$key\"}" $api/admin/federation/key/backup
curl --cookie "$cookies" --request PUT --json '{"mode": "OPEN"}' $api/admin/federation/mode
```

For your list of allowed instances, select `ALLOWLIST` in place of `OPEN`, and add the domains of your friends. The paper "Block and allow" of the signal box does this too:

```sh
curl --cookie "$cookies" --json '{"list": "ALLOW", "domain": "library.example.org"}' $api/admin/federation/rules
```

Run the self-test again. Now `DOCUMENT` must be `OK` too. At the end, [sign out](accounts.md#sign-out).

Your readers can now add friends of other libraries with the address book or the television set in the room. See [Friends](../use/friends.md#the-address-book).

## Allow only your own certificates

Without a CAA record in DNS, each authority can sign a certificate for your domain. With one, only the Caddy on your server can get it. This command shows the address of its account:

```sh
docker compose exec proxy sh -c 'cat /data/caddy/acme/*/users/*/*.json' | jq --raw-output .location
```

Add a record at your DNS provider, with this address in it:

```text
library.example. CAA 0 issue "letsencrypt.org;accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/NUMBER"
```

## One container for a small server

One container can run all five services. It needs about half of the memory. Name it in each command, together with the proxy:

| Task | Command |
|---|---|
| Step 2 | `docker compose up --build --detach --wait all-in-one` |
| Step 4, and each update | `docker compose up --build --detach --wait all-in-one proxy` |
| Backup | `./backup.sh /srv/backup/2026-12-24 all-in-one` |
| Stop | `docker compose --profile all-in-one down` |

> [!WARNING]
> Never run both setups at the same time. A command without names starts the five services. And `docker compose down` without `--profile all-in-one` removes the database container and leaves this one running.

## The web app on the internet

A VPN is the safer way to use your library on the way. If you want a public sign-in page at `https://library.example`, set this in `.env`, and start the instance again:

```ini
WEB_APP_PUBLIC=true
GATEWAY_PUBLIC_URL=https://library.example
```

Let new readers register [only with an invite](accounts.md#who-can-register), which is the default. Then each account needs a long password that nobody uses elsewhere.

## Behind a tunnel, or with a website on the domain

Your home has no public address, or you can't change the router? A small rented server can pass the connections on through WireGuard. The rented server must pass on the bytes and must not end TLS. Otherwise it can read all calls.

- Forward port 443 of the rented server to port 443 at home, for example with the `stream` module of nginx.
- Behind a tunnel, all callers have one address and share one limit. The PROXY protocol keeps the real address: `proxy_protocol on` in nginx, and a `listener_wrappers` block with `proxy_protocol` in the Caddyfile. Without it, set `FEDERATION_SOURCE_LIMITS=off`.

If `library.example` is a website on another server already, set `PUBLIC_HOST` to the name of your instance, for example `home.library.example`, and `FEDERATION_PUBLIC_ENDPOINT` to `home.library.example:443`. Then publish the document of the instance on the website, at `https://library.example/.well-known/art-library`. This command prints it:

```sh
curl --silent --cookie "$cookies" $api/admin/federation | jq --raw-output .key.document
```

Publish it again after each change of the key.
