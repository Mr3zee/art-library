---
title: At home, for all your devices
short: At home
description: After this page, each device in your home network opens your library with HTTPS.
---

The [quick start](quick-start.md) works only on the computer of the instance. Now you add a reverse proxy, so that a tablet and a laptop reach it too. Nothing is open to the internet, and you need no public domain.

All commands run in the directory `deploy`.

## 1. Choose an address

You need two things in your router:

- A **fixed address** for the computer of the instance, for example `192.168.1.10`.
- A **name** for it in the DNS of your home network. This page uses `library.example`. With a domain of your own, use a name below it. Otherwise, a name that ends with `.home.arpa` is made for this.

If your router can't add a name, write a line with the address and the name into the `hosts` file of each device.

## 2. Change the settings

If you did the quick start, the database already has the default passwords, and they are too weak now. Make a [backup](backup.md), stop the instance with `docker compose down --volumes`, and [restore](backup.md#restore-a-backup) the backup after this step. Without any data worth keeping, skip the backup.

Copy the example if you don't have an `.env` yet:

```sh
cp .env.example .env
chmod 600 .env
```

Set these lines in it:

```ini
COMPOSE_FILE=compose.yaml:compose.server.yaml:home.yaml
PUBLIC_HOST=library.example
WEB_APP_ADDRESS=192.168.1.10

# Five different passwords, each one from: openssl rand -hex 24
POSTGRES_PASSWORD=
CATALOG_DB_PASSWORD=
LIBRARY_DB_PASSWORD=
FEDERATION_DB_PASSWORD=
SYNC_DB_PASSWORD=
```

Leave `FEDERATION_DOMAIN` out. Without it, there is no contact with other instances.

## 3. Add a certificate for your home

An authority such as Let's Encrypt can't check a name that exists only in your home. So Caddy makes its own certificate. Create two small files in the directory `deploy`:

```yaml title="home.yaml"
services:
  proxy:
    volumes:
      - ./home.caddy:/etc/caddy/site.d/home.caddy:ro
```

```text title="home.caddy"
tls internal
```

## 4. Create the first account

Skip this step if you restored a backup. The first account is the administrator, so create it before the proxy starts:

```sh
docker compose up --build --detach --wait gateway
```

Open `http://localhost:8480` on the computer of the instance, and fill in the first card.

## 5. Start the proxy

```sh
docker compose up --detach --wait
```

Open `https://library.example:8443` on another device. The browser warns you, because it doesn't know the authority of your home.

## 6. Trust the certificate

Copy the certificate of the authority out of the proxy:

```sh
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt art-library-root.crt
```

Install this file on each device as a trusted root certificate. The settings of the system or of the browser have a place for it, for example "Keychain Access" on a Mac and "Certificates" in Firefox. Then the warning is gone.

> [!NOTE]
> The private key of this authority stays in the volume `proxy-data`. Whoever has it can make certificates that your devices trust. So protect the computer, and remove the certificate from your devices when you remove the instance.

## Keep it at home

- Don't forward port 443, 80, 8443, or 8480 in your router.
- To use the library on the way, connect to your home with a VPN. Many routers have one.
- Invite your family from [the room](accounts.md#invite-a-reader).
