---
title: Settings
description: After this page, you know each setting, its default, and when to change it.
---

All settings are lines in the file `deploy/.env`. Copy `.env.example` to start. After a change, run `docker compose up --detach --wait` again.

An empty value is the same as no value. The tables show what you get then.

## The library

| Setting | Default | What it does |
|---|---|---|
| `INSTANCE_NAME` | `Art Library` | The name on the card at the front desk |
| `REGISTRATION_MODE` | `invite` | Who can register: `open`, `invite`, or `closed`. The first account always can. It counts only at the first start. See [Accounts](accounts.md#who-can-register). |
| `LIBRARY_OPEN_WINGS` | `books,video` | The rooms that the instance has, with commas between them: `books`, `video` for films and series, and `games`. `books` must be in the list. The games have no room in the web app yet. With `books` alone, no reader can open the room for films, and the library asks no question about the first room. |
| `CRATE_MAX_BOOKS` | `64` | The most books that can wait in the "Give away" crate of one account, from 24 to 1,000. The room refuses a book much earlier, when the crate is full. This limit only stops a wrong client. |
| `CARD_MAX_CROSSED_OUT_LINES` | `50` | The most crossed-out lines and crossed-out private notes that one book keeps, from 1 to 1,000. On a full card, the reader must rub one out before the next text can be crossed out. |

## Addresses and ports

| Setting | Default | What it does |
|---|---|---|
| `GATEWAY_PORT` | `8480` | The port of the web app on this computer. Only this computer reaches it. |
| `GATEWAY_PUBLIC_URL` | `http://localhost:8480`. With `compose.server.yaml`: `https://`, the name of the instance, and port 8443. | The address that readers use. The links of the instance start with it. With `https`, the browser sends the sign-in cookie only over HTTPS. |
| `POSTGRES_PORT` | `15432` | The port of the database on this computer. `compose.server.yaml` closes it. |
| `COMPOSE_FILE` | `compose.yaml` | The files of your setup, with colons between them |

## Passwords of the database

| Setting | Default | What it does |
|---|---|---|
| `POSTGRES_PASSWORD` | `postgres` | The administrator of the database |
| `CATALOG_DB_PASSWORD` | `catalog` | The service `catalog` |
| `LIBRARY_DB_PASSWORD` | `library` | The service `library` |
| `FEDERATION_DB_PASSWORD` | `federation` | The service `federation` |
| `SYNC_DB_PASSWORD` | `sync` | The service `sync` |

The defaults are only for a try on your own computer. With `compose.server.yaml`, there are no defaults, and the instance refuses to start with these five words.

The database reads a password only when it creates its data. For a later change, see [Troubleshooting](troubleshooting.md#password-authentication-failed).

## Book catalogs

| Setting | Default | What it does |
|---|---|---|
| `CATALOG_GOOGLE_BOOKS_API_KEY` | None | With a key for the Google Books API, the catalog also asks Google Books. Without it, it asks only Open Library. |
| `CATALOG_USER_AGENT` | `ArtLibrary/` and the version | The name of your instance in its requests. Open Library permits 3 requests in a second in place of 1 when the name has a contact, for example `MyLibrary (me@example.org)`. |

## Entries by hand

| Setting | Default | What it does |
|---|---|---|
| `CATALOG_MAX_NEW_RECORDS_PER_DAY` | `500` | How many books, films, series, and games together one user can write by hand in 24 hours: 1 to 100,000. Books from a list of ISBNs don't count. |
| `GATEWAY_RECORD_REQUESTS_PER_SECOND` | `2` | How many of them one user can write or change in a second, after 60 at once: 1 to 1,000 |

## Own pictures

| Setting | Default | What it does |
|---|---|---|
| `CATALOG_MAX_NEW_COVERS_PER_DAY` | `500` | How many pictures one user can add in 24 hours: 1 to 100,000. A cover copied from a friend counts too. |

## Imports

The service `sync` can already read an export file of Goodreads. The room has no object for it yet.

| Setting | Default | What it does |
|---|---|---|
| `SYNC_MAX_FILE_MIB` | `10` | The largest file in MiB: 1 to 32 |
| `SYNC_MAX_FILE_ROWS` | `20000` | The most rows of a file, one for each book: 1 to 100,000 |
| `SYNC_MAX_FILE_COLUMNS` | `200` | The most columns of a file: 50 to 1,000 |

A larger file is refused as a whole. With higher limits, the service needs more memory: raise `SYNC_MEMORY` too.

## Reverse proxy

These settings are for `compose.server.yaml`. See [On a server](server.md) and [At home](home.md).

| Setting | Default | What it does |
|---|---|---|
| `PUBLIC_HOST` | The value of `FEDERATION_DOMAIN` | The host name of the proxy |
| `WEB_APP_ADDRESS` | `127.0.0.1` | The address of this computer on which port 8443 opens. Use the one in your home network or VPN, never the public one. |
| `WEB_APP_PUBLIC` | `false` | With `true`, the web app is also on port 443, for everybody |
| `TLS_DIRECTORY` | None. nginx needs it. | The directory with your certificate: `fullchain.pem` and `privkey.pem` |
| `PROXY_IPV6` | `false` | With `true`, the proxy sees the real address of a client with IPv6 |
| `PROXY_SUBNET` | `172.30.0.0/24` | The network of the proxy. Change this and the next two together, if another network uses it. |
| `PROXY_RANGE` | `172.30.0.0/25` | The addresses for the other containers in this network. It must not have the address of the proxy. |
| `PROXY_ADDRESS` | `172.30.0.250` | The address of the proxy. The services trust exactly this one. |
| `GATEWAY_TRUSTED_PROXIES` | None. With `compose.server.yaml`: the address of the proxy. | The addresses whose header `X-Forwarded-For` the gateway believes. Set it only for [your own proxy](proxies.md#a-proxy-that-you-have-already). |
| `FEDERATION_TRUSTED_PROXIES` | None. With `compose.server.yaml`: the address of the proxy. | The same for the calls of other instances |

## Contact with other instances

| Setting | Default | What it does |
|---|---|---|
| `FEDERATION_DOMAIN` | None. There is no contact. | The domain of the instance. **It can't change later.** The first start with it makes the key of the instance. |
| `FEDERATION_MODE` | `off` | The [mode](modes.md#internet) for the first start with a domain: `off`, `open`, or `allowlist`. Later, it has no effect. |
| `FEDERATION_PUBLIC_ENDPOINT` | The domain and port 443 | The host and the port that other instances call |
| `FEDERATION_SOURCE_LIMITS` | `on` | Use `off` only behind a tunnel that hides the addresses of the callers |
| `FEDERATION_ALLOW_PRIVATE_ADDRESSES` | `false` | With `true`, the instance also calls private addresses. It is for tests. |

## Logs and measurements

| Setting | Default | What it does |
|---|---|---|
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARN`, or `ERROR`. **With `DEBUG`, the logs have titles and user names.** |
| `LOG_FORMAT` | `text` | `text`, or `json` with one object for each line |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | None. Nothing leaves the instance. | The address of your own OpenTelemetry collector. See [Logs and monitoring](monitoring.md). |
| `PROMETHEUS_PORT` | `9090` | The port of Prometheus on this computer, with `metrics.yaml` |
| `GRAFANA_PORT` | `3000` | The port of Grafana on this computer, with the profile `observability` |

## Memory limits

| Setting | Default | Container |
|---|---|---|
| `POSTGRES_MEMORY` | `512m` | `postgres` |
| `CATALOG_MEMORY` | `768m` | `catalog` |
| `LIBRARY_MEMORY` | `640m` | `library` |
| `FEDERATION_MEMORY` | `768m` | `federation` |
| `SYNC_MEMORY` | `512m` | `sync` |
| `GATEWAY_MEMORY` | `640m` | `gateway` |
| `ALL_IN_ONE_MEMORY` | `1536m` | `all-in-one`, in place of the five services |
| `PROXY_MEMORY` | `128m` | `proxy` |
| `PROMETHEUS_MEMORY` | `512m` | `prometheus` |
| `OBSERVABILITY_MEMORY` | `1536m` | `observability` |

Raise a limit when a container stops with the exit code 137 or 3.
