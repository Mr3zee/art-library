# Run an instance

This draft guide is for the administrator of a self-hosted instance on a server or at home. It ends with an instance that your users reach with
HTTPS, and that friends on other instances can visit. All commands run in the directory `deploy`.

**Don't open an instance to the internet yet.** The [roadmap](roadmap.md) has two open steps before it: the second security review, and a trial on
the internet. No part of this guide ran with a real domain or a real certificate.

## What you need

| Part | Requirement |
|---|---|
| Computer | 4 GB of free memory for the four containers, or 2.5 GB for [one container](#one-container-for-a-small-server) |
| Software | Docker with Compose 2.24.4 or later, `git`, `curl`, and `jq` |
| Domain | A name that you own, for example `books.example.org`. **It can't change later**, because the address of each user has it: `ann@books.example.org`. |
| DNS | An A record with your public address, and an AAAA record only when your server has IPv6 |
| Port 443 | Open from the internet. Friends and the certificate need it. |
| Port 80 | Open from the internet. It only sends a browser to HTTPS, so you can leave it closed. |

At home, also read [Behind a home router or a tunnel](home-network.md). For another reverse proxy than Caddy, read [Proxies](proxies.md).

Three parts of the setup are public or private:

| Address | Who reaches it | Content |
|---|---|---|
| `https://books.example.org` (port 443) | The internet | The document of the instance and the calls of other instances. Each other path is 404. |
| `https://books.example.org:8443` | Your home network or your VPN | The web app |
| `http://localhost:8480` | Only the server itself | The web app and the API without the proxy |

## 1. Prepare the settings

```sh
git clone <address of the repository> art-library
cd art-library/deploy
cp .env.example .env
chmod 600 .env
```

Change these lines in `.env`:

| Variable | Value |
|---|---|
| `COMPOSE_FILE` | `compose.yaml:compose.server.yaml` |
| `FEDERATION_DOMAIN` | Your domain |
| `POSTGRES_PASSWORD`, `CATALOG_DB_PASSWORD`, `LIBRARY_DB_PASSWORD`, `FEDERATION_DB_PASSWORD` | Four different passwords, for example from `openssl rand -hex 24`. Postgres reads them only at the first start. |
| `WEB_APP_ADDRESS` | The address of the server in your home network or in your VPN |
| `PROXY_IPV6` | `true` when your server has IPv6. Otherwise all friends with IPv6 share one limit. |

## 2. Create the first account

**The first account is the administrator.** So create it before the proxy starts, while only the server itself reaches the web app.

```sh
docker compose up --build --detach --wait gateway
curl --json '{"userName":"ann","password":"a long password","displayName":"Ann"}' http://localhost:8480/api/v1/auth/register
```

The answer has `"role":"ADMINISTRATOR"`. Until this account exists, the instance answers no other instance.

## 3. Start the proxy

```sh
docker compose up --detach --wait
```

Caddy gets a certificate from Let's Encrypt. This can take a minute. When it fails, `docker compose logs proxy` has the reason.

Open `https://books.example.org:8443` in your home network and sign in.

## 4. Make a backup

The start with a domain created the key of your instance. Without this key, each friend must confirm a new one. So
[make a backup](backup.md#make-a-backup) now, and again after each change of the key:

```sh
./backup.sh /srv/backup/2026-12-24
```

## 5. Test the connection

The web app has no page for the contact with other instances yet, so use the API. Sign in one time, and use the same file with cookies for all
later commands:

```sh
api=http://localhost:8480/api/v1
curl --cookie-jar cookies --json '{"userName":"ann","password":"a long password"}' $api/auth/login
curl --cookie cookies --request POST $api/admin/federation/self-test | jq
```

The self-test calls your instance through its public address. Before step 6, `DOCUMENT` shows `NOT_CHECKED` with `MODE_OFF`. All other checks
must be `OK`, except for `CAA_RECORD`. This table has the most common problems:

| Check | Result | What to do |
|---|---|---|
| `DNS` | `NO_ADDRESS`, `FORBIDDEN_ADDRESS` | Correct the A record and the AAAA record. A private address or `127.0.0.1` works for nobody else. |
| Each check | `PRIVATE_ADDRESS` | Your own network answers with a private address. The check says nothing about the internet. Use the command in `outsideCommand` from another network. |
| `DOCUMENT` | `HTTP_STATUS`, `DOCUMENT_NOT_VALID` | Another web server answers on port 443. |
| `DOCUMENT` | `OTHER_KEY`, `OTHER_ENDPOINT` | A static copy of the document is old. Copy the new one from the settings, see [Behind a home router or a tunnel](home-network.md#the-domain-is-a-website-already). |
| `CERTIFICATE` | `CERTIFICATE_NOT_VALID`, `CERTIFICATE_EXPIRED` | Look at `docker compose logs proxy`. Most likely, port 443 isn't open, or DNS has another address. |
| `HTTP2` | `NO_HTTP2` | The proxy doesn't accept HTTP/2. |
| `SIGNED_CALL` | `WRONG_SERVICE` | The path `/artlibrary.federation.v1.` doesn't reach port 8484. |
| `SIGNED_CALL` | `ANSWER_NOT_SIGNED` | The proxy drops the trailers. Use a proxy from [the table](proxies.md). |
| `SIGNED_CALL` | `REQUEST_REJECTED` | The proxy changes a header or the message. |
| `INTERNAL_PORT_CLOSED` | `INTERNAL_INTERFACE_PUBLIC` | **Close port 443 at once.** The proxy opens an internal service to everybody. |
| `SOURCE_ADDRESS` | `PROXY_NOT_TRUSTED`, `CLIENT_NOT_NAMED` | `FEDERATION_TRUSTED_PROXIES` must have the address of the proxy, and the proxy must set `X-Forwarded-For`. |
| `SOURCE_ADDRESS` | `SHARED_SOURCE` | A tunnel hides the addresses, see [The address of the caller](home-network.md#the-address-of-the-caller). |
| `CLOCK` | `CLOCK_SKEW` | Correct the clock. Two instances can differ by 5 minutes at most. |
| `CAA_RECORD` | `NO_CAA_RECORD`, `CAA_WITHOUT_ACCOUNT` | A warning. [Add a CAA record](#add-a-caa-record). |
| `WEB_APP_PRIVATE` | `WEB_APP_PUBLIC` | A warning. The sign-in page is on the internet. When you want this, set `WEB_APP_PUBLIC=true`. |
| Each check | `NO_CONNECTION`, `TIMEOUT` | The port is closed, or your router can't connect to its own public address. Use the command in `outsideCommand` from another network. |

[The design](federation.md#self-test) has the complete list.

## 6. Turn on the contact with other instances

Until now, no other instance gets an answer. First confirm the backup of the key, and then select a mode:

```sh
key=$(curl --cookie cookies $api/admin/federation | jq --raw-output .key.id)
curl --cookie cookies --request PUT --json "{\"keyId\":\"$key\"}" $api/admin/federation/key/backup
curl --cookie cookies --request PUT --json '{"mode":"OPEN"}' $api/admin/federation/mode
```

| Mode | Meaning |
|---|---|
| `OPEN` | The users of all instances can send friend requests, except for the instances on your block list. |
| `ALLOWLIST` | Only the instances on your allowlist |
| `OFF` | No other instance. The friends on your own instance still work. |

Run the self-test again. Now `DOCUMENT` must be `OK` too. Then delete the file `cookies`.

## Update

Your instance never asks for a new version, and it calls no service of the project. Look at the releases of the project from time to time.

1. Read the notes about the [upgrade](../README.md#upgrade).
2. Make a backup.
3. Get the new files with `git pull`, and run `docker compose up --build --detach --wait`.

## One container for a small server

One container can run all four services. Name it in each `up`, together with the proxy:

| Step | Command |
|---|---|
| 2 | `docker compose up --build --detach --wait all-in-one` |
| 3 and each update | `docker compose up --build --detach --wait all-in-one proxy` |
| 4 | `./backup.sh /srv/backup/2026-12-24 all-in-one` |

`docker compose up` without names starts the four services. Never run both at the same time: the second `federation` stops with the message
"Another process of `federation` already uses the database".

## The web app on the internet

By default, the web app isn't on port 443. With `WEB_APP_PUBLIC=true` in `.env` and a new `docker compose up --detach --wait`, everybody can open
your sign-in page at `https://books.example.org`. Do this only with these settings:

- `REGISTRATION_MODE=invite` or `closed`
- `GATEWAY_PUBLIC_URL=https://books.example.org`, so that invite links have the correct address
- A long password for each account

A VPN is the safer way to reach the web app from outside.

## Add a CAA record

Without a CAA record, each authority can sign a certificate for your domain. A record with your ACME account permits only Caddy on your server. This
command shows the address of the account:

```sh
docker compose exec proxy sh -c 'cat /data/caddy/acme/*/users/*/*.json' | jq --raw-output .location
```

Add the record in the settings of your DNS provider:

```
books.example.org. CAA 0 issue "letsencrypt.org;accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/<number>"
```

The account is on the volume `proxy-data`. When you delete the volume, change the record before the next certificate.

## Logs and metrics

- `docker compose logs` shows the messages of the services. The proxy writes no access log, because it has the address and the time of each visit.
  Don't turn it on.
- Without your setting, no telemetry leaves the server. With `OTEL_EXPORTER_OTLP_ENDPOINT`, the services send metrics, traces, and logs to your own
  collector. [Read the metrics](observability.md#read-the-metrics-of-your-instance) has an example.
- **On an instance with one user, the number of calls shows the visits of friends.**

## When something doesn't work

| Problem | Reason |
|---|---|
| `Pool overlaps with other one on this address space` | Another network has the subnet of the proxy. Set `PROXY_SUBNET` and `PROXY_ADDRESS`. |
| `Another process of federation already uses the database` | Two containers use one database. Stop one of them. |
| After a rotation of the key, a visit fails for some minutes | Another instance loads your new key at most once in 5 minutes. |
| `federation` doesn't start after a restore | [When the parts don't match](backup.md#when-the-parts-dont-match) |
