# Art Library

A personal digital library for books, movies and series, music, and video games. Books stand on
shelves and every control is an object in the room. You host your own instance, and instances
connect to each other, and friends visit each other's libraries.

Status: early development. Milestone 1 (books on one local instance) is in progress. The room in the browser works on the
five services: accounts, books, shelves, and library cards.

## Documentation

- [Product](docs/product.md): what a user can do.
- [Architecture](docs/architecture.md): services, modules, data, federation.
- [Roadmap](docs/roadmap.md): milestones and work packages.
- [Friends and federation](docs/federation.md): the design of milestone 2.
- [Library model 2](docs/library-model-2.md): the design of ratings in quarters, reads without a date, opinions, and private notes.
- [Import and sync](docs/import-sync.md): the design of imports from other book services.
- [Hosted instance](docs/cloud.md) and [Observability](docs/observability.md): the plan for a hosted instance and for telemetry.
- [Documentation website](site/README.md): the public guides for readers and for people who run an instance.
- Guides for administrators, all drafts: [Run an instance](docs/run-an-instance.md), [Behind a home router or a tunnel](docs/home-network.md),
  [Proxies](docs/proxies.md), and [Backup, restore, and upgrade](docs/backup.md).
- [Decision log](docs/DECISIONS.md): product and technical decisions.
- [Technical debt](docs/tech-debt.md): known problems that a maintenance round fixes.
- [Questions for the stakeholder](docs/questions.md): open product questions and the defaults in use.

## Run

You need Docker. These commands are for a try on your own computer. For a server, follow [Run an instance](docs/run-an-instance.md): there, commands with
`-f deploy/compose.yaml` are wrong, because they leave out the files for a server.

In the root of the repository, run:

```sh
docker compose -f deploy/compose.yaml up --build --detach --wait
```

First steps:

1. Open `http://localhost:8480`. The gateway serves the web app and the API on this port.
2. The front desk shows the first card of the library. Write a user name, your name, and a password on it, and press Enter. This
   account can register in every registration mode, and it becomes the administrator.
3. All other accounts need an invite from the administrator, unless you change the registration mode. To write an invite, ring the bell on
   the bookcase, and select "Write an invite for one new reader" on your card.

To change the ports, the passwords, and the other settings, copy [`deploy/.env.example`](deploy/.env.example) to
`deploy/.env`. With another `GATEWAY_PORT`, also set `GATEWAY_PUBLIC_URL`, for example to `http://localhost:8490`. The links for an invite and
for a new password start with this address.

| Task | Command |
|---|---|
| Stop Docker and keep the data | `docker compose -f deploy/compose.yaml --profile all-in-one down`. Without the profile, the container `all-in-one` stays, and it loses its database. |
| Stop Docker and delete the data | `docker compose -f deploy/compose.yaml --profile all-in-one down --volumes` |
| Run the services in one container | `docker compose -f deploy/compose.yaml up --build --detach --wait all-in-one`, after you stop the other services |
| Save an instance to a new directory, and restore it | `deploy/backup.sh DIRECTORY`, `deploy/restore.sh DIRECTORY`. [Backup, restore, and upgrade](docs/backup.md) has the steps. |
| Build the images, check a new instance on free ports, and remove it | `tools/smoke-stack.sh` |
| Check a backup, a restore, and the upgrade with two new instances, and remove them | `deploy/backup-test.sh` |
| Check two instances that talk through their reverse proxies, and remove them | `deploy/two-instances-test.sh`, which needs `openssl`. `--proxy` selects Caddy, nginx, or Traefik. |
| Check a running instance without accounts | `deploy/smoke-test.sh`, which needs `curl` and `jq`. It registers the accounts `smoke` and `smoke-friend`. |

Postgres creates the databases only for a new data volume. When the volume has no database for `federation` or for `sync`, create it:

```sh
docker compose -f deploy/compose.yaml up --detach --wait postgres
docker compose -f deploy/compose.yaml exec postgres sh /docker-entrypoint-initdb.d/init-databases.sh
```

### Upgrade

Before you start a new version, read the changes that need a step:

- **The gateway needs the address of your reverse proxy.** Set `GATEWAY_TRUSTED_PROXIES`, see [Reverse proxy](#reverse-proxy).
  Sign-in now has a limit for each source address. Without the variable, the proxy is the only source, and one stranger can
  block the sign-in of all users. An instance without a proxy needs no change.

- **An instance without friends needs one more database.** [Upgrade an instance without
  friends](docs/backup.md#upgrade-an-instance-without-friends) has the steps. Contact with other instances stays off.

## Development

You need JDK 21, Docker, Node.js 26, and pnpm 12. The tests start Postgres in Docker.

In a new clone or worktree, run `tools/setup-worktree.sh` first. [CLAUDE.md](CLAUDE.md) has the rules for AI agents and all
commands for tests. The Gradle build cache in your home directory is common to all worktrees.

| Task | Command |
|---|---|
| Check everything that a change can break, in the services and in the web app | `tools/verify.sh`. `--nightly` runs all tests of the repository. In a worktree, it needs `--only`. |
| Build and test all Kotlin modules | `./gradlew build`. The tests share the machine with other test runs, see `tools/slots.sh --help`. |
| Start Postgres | `docker compose -f deploy/compose.yaml up -d --wait postgres` |
| Run all services in one process | `./gradlew :services:all-in-one:run` |
| Run one service | `./gradlew :services:catalog:run` (or `library`, `federation`, `sync`, `gateway`) |
| Start everything with Grafana on `http://localhost:3000` | `OTEL_EXPORTER_OTLP_ENDPOINT=http://observability:4318 docker compose -f deploy/compose.yaml --profile observability up --build` |
| Run only the end-to-end tests of the services | `./gradlew :services:all-in-one:test` |
| Run the slow tests, which `build` leaves out | `./gradlew :services:all-in-one:slowTest :services:federation:slowTest` |
| Run only the tests that depend on real time, a part of `build` | `./gradlew timingTest --max-workers=1`. On a busy machine, run `./gradlew build -x timingTest` first. CI has an own job for them. |
| Update `kotlin-js-store/yarn.lock` after a change of an npm package | `./gradlew kotlinUpgradeYarnLock` |

Check a running gateway:

```sh
curl http://localhost:8480/api/v1/ready
```

### Web app

Run these commands in `web`:

| Task | Command |
|---|---|
| Build the Kotlin code for the web app and install all packages | `pnpm kotlin` |
| Start the dev server on `http://localhost:5173` | `pnpm dev` |
| Lint, check types, test, build | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

`tools/setup-worktree.sh` does the first build. Run `pnpm kotlin` again after each change in `shared/*`, and restart
`pnpm dev`. The dev server and the browser tests stop with a message when the package is missing or old. The dev server sends `/api` to the gateway on port 8480. Set `GATEWAY_URL` to use another gateway.

`pnpm dev` uses demo data in memory, and `pnpm build` uses the gateway on the origin of the page. Set
`VITE_GATEWAY` to `demo` or `http` to select another one, see [web/README.md](web/README.md).

`shared/client` compiles to an npm package with TypeScript definitions in
`shared/client/build/dist/js/productionLibrary`. `web/package.json` has this directory as the `file:`
dependency `art-library-client`. Each `pnpm install` copies the current build of the package.
The dev server sees a new build of the package at its next start, so the option `--force` isn't necessary.

### Configuration

The services read environment variables:

| Variable | Default | Used by |
|---|---|---|
| `GATEWAY_HTTP_HOST` | `127.0.0.1` | gateway, all-in-one |
| `GATEWAY_HTTP_PORT` | `8480` | gateway, all-in-one |
| `GATEWAY_PUBLIC_URL` | `http://localhost:8480`, the address that the browser uses. With `https`, the session cookie is `Secure`. The invite links for friends start with it. | gateway, all-in-one |
| `GATEWAY_TRUSTED_PROXIES`: the addresses and networks of your reverse proxies, with commas between them, for example `127.0.0.1,::1`. See [Reverse proxy](#reverse-proxy). | None, the gateway trusts no proxy | gateway, all-in-one |
| `GATEWAY_RECORD_REQUESTS_PER_SECOND`: the books, films, series, and games that one user can write or change by hand in a second, after 60 at once | `2` | gateway, all-in-one |
| `GATEWAY_WEB_DIR` | None, only the API. The directory of the built web app, for example `web/dist`. | gateway, all-in-one |
| `CATALOG_ADDRESS` | `127.0.0.1:8481` | gateway, federation |
| `LIBRARY_ADDRESS` | `127.0.0.1:8482` | gateway, federation, sync |
| `FEDERATION_ADDRESS`. Without this service, the own library works, and the friends don't. | `127.0.0.1:8483` | gateway |
| `SYNC_ADDRESS`. Without this service, the deletion of an account doesn't complete, and an export fails. | `127.0.0.1:8485` | gateway, federation |
| `CATALOG_GRPC_HOST`, `LIBRARY_GRPC_HOST`, `FEDERATION_GRPC_HOST`, `SYNC_GRPC_HOST` | `127.0.0.1` | catalog, library, federation, sync |
| `CATALOG_GRPC_PORT` | `8481` | catalog |
| `LIBRARY_GRPC_PORT` | `8482` | library |
| `FEDERATION_GRPC_PORT` | `8483` | federation |
| `SYNC_GRPC_PORT` | `8485` | sync |
| `CATALOG_DB_URL` | `jdbc:postgresql://localhost:15432/catalog` | catalog, all-in-one |
| `LIBRARY_DB_URL` | `jdbc:postgresql://localhost:15432/library` | library, all-in-one |
| `FEDERATION_DB_URL` | `jdbc:postgresql://localhost:15432/federation` | federation, all-in-one |
| `SYNC_DB_URL` | `jdbc:postgresql://localhost:15432/sync` | sync, all-in-one |
| `CATALOG_DB_USER` | `catalog` | catalog, all-in-one |
| `LIBRARY_DB_USER` | `library` | library, all-in-one |
| `FEDERATION_DB_USER` | `federation` | federation, all-in-one |
| `SYNC_DB_USER` | `sync` | sync, all-in-one |
| `CATALOG_DB_PASSWORD` | None, required | catalog, all-in-one |
| `LIBRARY_DB_PASSWORD` | None, required | library, all-in-one |
| `FEDERATION_DB_PASSWORD` | None, required | federation, all-in-one |
| `SYNC_DB_PASSWORD` | None, required | sync, all-in-one |
| `FEDERATION_DOMAIN`: the domain of this instance. Don't set it on a public server before the security reviews are complete. The database keeps the first value. | None, federation is off | federation, all-in-one |
| `FEDERATION_MODE`: `open`, `allowlist`, or `off`. Only for the first start with a domain. Later, the administrator changes the mode in the settings. | `off` | federation, all-in-one |
| `FEDERATION_KEY_FILE`: the private key of the instance. The first start with a domain creates it. Save it with each backup: without it, `federation` doesn't start. | `./data/federation/instance.key` | federation, all-in-one |
| `FEDERATION_PUBLIC_ENDPOINT`: the host and the port that other instances call, `443` or from 1024 to 65535 | `<FEDERATION_DOMAIN>:443` | federation, all-in-one |
| `FEDERATION_EXTERNAL_HOST`, `FEDERATION_EXTERNAL_PORT`: the address to listen on for other instances, behind a reverse proxy with TLS. The port is open only with a domain. | `127.0.0.1`, `8484` | federation, all-in-one |
| `FEDERATION_TRUSTED_PROXIES`: the addresses of the reverse proxy, separated by commas. Don't add a complete container network. | None | federation, all-in-one |
| `FEDERATION_SOURCE_LIMITS`: `on` or `off`. Set `off` only for a tunnel that hides the addresses of the callers. | `on` | federation, all-in-one |
| `FEDERATION_ALLOW_PRIVATE_ADDRESSES`: `true` or `false`. For tests and private networks. | `false` | federation, all-in-one |
| `FEDERATION_CA_FILE`: a PEM file with more certificate authorities, for tests and private networks | None | federation, all-in-one |
| `WEB_APP_PUBLIC`: `true` or `false`. Set `true` when the web app is on the public address on purpose. Then the self-test doesn't warn about it. The proxies in `deploy/proxies` read the variable too. | `false` | federation, all-in-one |
| `CATALOG_COVER_DIR` | `./data/covers` | catalog, all-in-one |
| `CATALOG_USER_AGENT` | `ArtLibrary/<version>` | catalog, all-in-one |
| `CATALOG_GOOGLE_BOOKS_API_KEY` | None, no Google Books | catalog, all-in-one |
| `FEDERATION_VISIT_MEMORY_MIB`: the memory for the visits of all own users together, 16 or more. A visit loads a library in pages, so a large library needs no higher value. With a domain, the service also uses up to a quarter of its heap for the visits between instances. | `64` | federation, all-in-one |
| `SYNC_MAX_FILE_MIB`: the largest file of an import, from 1 to 32 | `10` | sync, all-in-one |
| `SYNC_MAX_FILE_ROWS`: the most rows of such a file, from 1 to 100,000 | `20000` | sync, all-in-one |
| `SYNC_MAX_FILE_COLUMNS`: the most columns of such a file, from 50 to 1,000 | `200` | sync, all-in-one |
| `INSTANCE_NAME`: the name on the sign-in screen | `Art Library` | library, all-in-one |
| `REGISTRATION_MODE`: `open`, `invite`, or `closed`. The first account can always register. Only for the first start: after that, an administrator [changes the mode](docs/run-an-instance.md#who-can-register). | `invite` | library, all-in-one |
| `LIBRARY_OPEN_WINGS`: the rooms that this instance has, with commas between them: `books`, `video` for films and series, and `games`. `books` must be in the list. A reader chooses the first room and opens the second one at the front desk. **The games have no room in the web app yet.** With `books` alone, there is no choice, and the room of the books opens by itself. The other services ask `library` for the list. After a change, `federation` can need one minute. | `books,video` | library, all-in-one |
| `CRATE_MAX_BOOKS`: the most books that wait in the crate of one account, from 24 to 1,000. It only stops a wrong client, because the app refuses a book much earlier. | `64` | library, all-in-one |
| `CARD_MAX_CROSSED_OUT_LINES`: the most crossed-out lines and crossed-out private notes that one book keeps, from 1 to 1,000. On a full card, the user must rub one out before the next text can be crossed out. | `50` | library, all-in-one |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | None, no export | All services |
| `LOG_FORMAT`: `text`, or `json` with one object for each line | `text` | All services |
| `LOG_LEVEL`: `DEBUG`, `INFO`, `WARN`, or `ERROR`. With `DEBUG`, the console shows personal data such as titles and user names. Docker keeps these lines after the level goes back, and another log driver can send them to another system. | `INFO` | All services |

The Gradle `run` tasks and the Compose file set the passwords of the development database. All other
[`OTEL_*` variables](https://opentelemetry.io/docs/languages/java/configuration/) work too, but the export has only the
[attributes of a fixed list](docs/observability.md#what-leaves-a-service).

With an own Postgres in place of the one in the Compose file, set `log_error_verbosity=terse` and
`log_min_error_statement=panic` there. Otherwise its log has values of rows, for example user names. When a migration fails, the
log of the service has the SQL state, and the log of Postgres has the text of the error.

The Compose file limits the memory of each container. The sum of the default services is 3.8 GB, for a server with 4 GB:

| Variable of Compose | Default |
|---|---|
| `POSTGRES_MEMORY` | `512m` |
| `CATALOG_MEMORY` | `768m` |
| `LIBRARY_MEMORY` | `640m` |
| `FEDERATION_MEMORY` | `768m` |
| `SYNC_MEMORY` | `512m` |
| `GATEWAY_MEMORY` | `640m` |
| `ALL_IN_ONE_MEMORY`, in place of the five services | `1536m` |
| `OBSERVABILITY_MEMORY`, only with the profile | `1536m` |

To raise a limit, set the variable in `deploy/.env` and run `docker compose up -d` again. Each JVM uses 60% of its limit as the
heap. A JVM without
free memory stops, and Docker starts the container again. Raise the limit when a container stops with the exit code 137 or 3. With a higher
`FEDERATION_VISIT_MEMORY_MIB`, raise `FEDERATION_MEMORY` by twice the difference. Docker keeps 3 log files of 10 MB for each
container.

#### Reverse proxy

[Run an instance](docs/run-an-instance.md) has a complete setup with a reverse proxy, and it sets the variables of this section. This section is for
your own setup.

The gateway limits sign-ins for each source address. Behind a reverse proxy, all requests come from the address of the proxy.
So **set `GATEWAY_TRUSTED_PROXIES` when you use a proxy**. Without it, all users share one limit, and one stranger can block the
sign-in of all of them with 2 wrong passwords in 1 minute. The log of the gateway then has the error
`Unknown proxy?` every 10 minutes. Without a proxy, you can ignore this error: a client in your network sent the header
`X-Forwarded-For`.

| Setup | `GATEWAY_TRUSTED_PROXIES` |
|---|---|
| No proxy | Leave it empty |
| Gateway and proxy on the same host, without Docker | `127.0.0.1,::1` |
| Gateway in Compose, proxy on the host | The address of the host in the Docker network, for example `172.18.0.1` |
| Gateway and proxy in the same Compose project | The fixed address of the proxy container, for example `172.30.0.250` |

- **Trust only the address of the proxy, never the complete Docker network.** Docker can forward clients of a published port from the
  address of the host in this network. Such a client could then write any source into the header.
- **Keep the port of the gateway on `127.0.0.1`**, as in the Compose file. Otherwise a client can go around the proxy and
  write the header itself.
- **No user may reach the proxy from a trusted address.** Such a user could write any source into the header.
- The largest network that the gateway accepts has the prefix `/8` for IPv4 and `/16` for IPv6.

This command shows the address of the host in the Docker network:

```shell
docker network inspect art-library_default --format '{{range .IPAM.Config}}{{.Gateway}} {{end}}'
```

With Docker Desktop, the gateway can see another address of the host. Docker can select another network when you create the
project again. To keep it, set a fixed `subnet` as in the example below.

The gateway reads only the header `X-Forwarded-For`, with an address and without a port:

- Caddy and Traefik set it by default, and replace the header of a client. For Caddy on the host,
  `reverse_proxy 127.0.0.1:8480` is enough. In a Compose project, use `reverse_proxy gateway:8480` and a fixed address as below.
- nginx needs a line in the configuration. It must replace the header of the client, so use `$remote_addr`:

  ```nginx
  location / {
      proxy_pass http://127.0.0.1:8480;
      proxy_set_header X-Forwarded-For $remote_addr;
  }
  ```

- With two proxies in a row, trust both addresses. The outer proxy replaces the header. The inner one trusts the outer one and adds
  its address: `$proxy_add_x_forwarded_for` in nginx, `trusted_proxies` in Caddy.

This is a proxy in the same Compose project, in a second Compose file. nginx then uses `proxy_pass http://gateway:8480`:

```yaml
services:
  gateway:
    environment:
      GATEWAY_TRUSTED_PROXIES: 172.30.0.250
  nginx:
    image: nginx:alpine
    depends_on:
      gateway:
        condition: service_healthy
    ports: ["443:443"]
    volumes: ["./nginx.conf:/etc/nginx/conf.d/default.conf:ro"]
    networks:
      default:
        ipv4_address: 172.30.0.250
networks:
  default:
    ipam:
      config:
        - subnet: 172.30.0.0/24
```

The book data comes from Open Library and Google Books:

- Google Books rejects requests without an API key. To use it, create a key for the
  [Books API](https://developers.google.com/books/docs/v1/using#APIKey). Without a key, the catalog asks
  only Open Library.
- [Open Library](https://openlibrary.org/developers/api) accepts 1 request per second. It accepts 3 when
  `CATALOG_USER_AGENT` has an email address or a URL, for example `MyLibrary (me@example.org)`.

## License

[AGPL-3.0](LICENSE)
