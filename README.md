# Art Library

A personal digital library for books, movies and series, music, and video games. Books stand on
shelves and every control is an object in the room. You host your own instance, and instances
connect to each other, and friends visit each other's libraries.

Status: early development. Milestone 1 (books on one local instance) is in progress. The four
services and the shelf scene work together, but the scene has no sign-in yet.

## Documentation

- [Product](docs/product.md): what a user can do.
- [Architecture](docs/architecture.md): services, modules, data, federation.
- [Roadmap](docs/roadmap.md): milestones and work packages.
- [Friends and federation](docs/federation.md): the design of milestone 2.
- [Import and sync](docs/import-sync.md): a design proposal for imports from other book services.
- [Hosted instance](docs/cloud.md) and [Observability](docs/observability.md): the plan for a hosted instance and for telemetry.
- [Decision log](docs/DECISIONS.md): product and technical decisions.
- [Technical debt](docs/tech-debt.md): known problems that a maintenance round fixes.
- [Questions for the stakeholder](docs/questions.md): open product questions and the defaults in use.

## Run

You need Docker. In the root of the repository, run:

```sh
docker compose -f deploy/compose.yaml up --build --detach --wait
```

First steps:

1. Open `http://localhost:8480`. The gateway serves the web app and the API on this port.
2. Register the first account. It can register in every registration mode, and it becomes the administrator. The web app
   has no page for it yet, so use the API:

   ```sh
   curl --json '{"userName":"ann","password":"a long password","displayName":"Ann"}' \
     http://localhost:8480/api/v1/auth/register
   ```
3. All other accounts need an invite from the administrator, unless you change `REGISTRATION_MODE`.

To change the ports, the passwords, and the other settings, copy [`deploy/.env.example`](deploy/.env.example) to
`deploy/.env`.

| Task | Command |
|---|---|
| Stop Docker and keep the data | `docker compose -f deploy/compose.yaml down` |
| Stop Docker and delete the data | `docker compose -f deploy/compose.yaml down --volumes` |
| Run the services in one container | `docker compose -f deploy/compose.yaml up --build --detach --wait all-in-one`, after you stop the other services |
| Check a new instance without accounts | `deploy/smoke-test.sh`, which needs `curl` and `jq`. It registers the accounts `smoke` and `smoke-friend`. |

Postgres creates the databases only for a new data volume. When the volume has no database for `federation`, create it:

```sh
docker compose -f deploy/compose.yaml up --detach --wait postgres
docker compose -f deploy/compose.yaml exec postgres psql --username postgres \
  --command "CREATE ROLE federation LOGIN PASSWORD 'federation'" \
  --command "CREATE DATABASE federation OWNER federation" \
  --command "REVOKE CONNECT ON DATABASE federation FROM PUBLIC"
```

## Development

You need JDK 21, Docker, Node.js 26, and pnpm 12. The tests start Postgres in Docker.

| Task | Command |
|---|---|
| Build and test all Kotlin modules | `./gradlew build` |
| Start Postgres | `docker compose -f deploy/compose.yaml up -d --wait postgres` |
| Run all services in one process | `./gradlew :services:all-in-one:run` |
| Run one service | `./gradlew :services:catalog:run` (or `library`, `federation`, `gateway`) |
| Start everything with Grafana on `http://localhost:3000` | `OTEL_EXPORTER_OTLP_ENDPOINT=http://observability:4318 docker compose -f deploy/compose.yaml --profile observability up --build` |
| Run only the end-to-end tests of the services | `./gradlew :services:all-in-one:test` |
| Run the slow end-to-end tests, which `build` leaves out | `./gradlew :services:all-in-one:slowTest` |
| Run only the tests that depend on real time, a part of `build` | `./gradlew timingTest`. On a busy machine, run `./gradlew build -x timingTest` first. |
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

Run `pnpm kotlin` first, and again after each change in `shared/*`. Then restart `pnpm dev`. The dev
server sends `/api` to the gateway on port 8480. Set `GATEWAY_URL` to use another gateway.

`pnpm dev` uses demo data in memory, and `pnpm build` uses the gateway on the origin of the page. Set
`VITE_GATEWAY` to `demo` or `http` to select another one, see [web/README.md](web/README.md).

`shared/client` compiles to an npm package with TypeScript definitions in
`shared/client/build/dist/js/productionLibrary`. `web/package.json` has this directory as the `file:`
dependency `art-library-client`. Each `pnpm install` copies the current build of the package.
`pnpm kotlin` also deletes the cache of the dev server, which has the old build.

### Configuration

The services read environment variables:

| Variable | Default | Used by |
|---|---|---|
| `GATEWAY_HTTP_HOST` | `127.0.0.1` | gateway, all-in-one |
| `GATEWAY_HTTP_PORT` | `8480` | gateway, all-in-one |
| `GATEWAY_PUBLIC_URL` | `http://localhost:8480`, the address that the browser uses. With `https`, the session cookie is `Secure`. The invite links for friends start with it. | gateway, all-in-one |
| `GATEWAY_TRUSTED_PROXIES`: the addresses and networks of your reverse proxies, with commas between them, for example `127.0.0.1,::1`. See [Reverse proxy](#reverse-proxy). | None, the gateway trusts no proxy | gateway, all-in-one |
| `GATEWAY_WEB_DIR` | None, only the API. The directory of the built web app, for example `web/dist`. | gateway, all-in-one |
| `CATALOG_ADDRESS` | `127.0.0.1:8481` | gateway, federation |
| `LIBRARY_ADDRESS` | `127.0.0.1:8482` | gateway, federation |
| `FEDERATION_ADDRESS`. Without this service, the own library works, and the friends don't. | `127.0.0.1:8483` | gateway |
| `CATALOG_GRPC_HOST`, `LIBRARY_GRPC_HOST`, `FEDERATION_GRPC_HOST` | `127.0.0.1` | catalog, library, federation |
| `CATALOG_GRPC_PORT` | `8481` | catalog |
| `LIBRARY_GRPC_PORT` | `8482` | library |
| `FEDERATION_GRPC_PORT` | `8483` | federation |
| `CATALOG_DB_URL` | `jdbc:postgresql://localhost:15432/catalog` | catalog, all-in-one |
| `LIBRARY_DB_URL` | `jdbc:postgresql://localhost:15432/library` | library, all-in-one |
| `FEDERATION_DB_URL` | `jdbc:postgresql://localhost:15432/federation` | federation, all-in-one |
| `CATALOG_DB_USER` | `catalog` | catalog, all-in-one |
| `LIBRARY_DB_USER` | `library` | library, all-in-one |
| `FEDERATION_DB_USER` | `federation` | federation, all-in-one |
| `CATALOG_DB_PASSWORD` | None, required | catalog, all-in-one |
| `LIBRARY_DB_PASSWORD` | None, required | library, all-in-one |
| `FEDERATION_DB_PASSWORD` | None, required | federation, all-in-one |
| `FEDERATION_DOMAIN`: the domain of this instance. Don't set it: contact with other instances isn't ready, and the database keeps the first value. | None, federation is off | federation, all-in-one |
| `FEDERATION_MODE`: `open`, `allowlist`, or `off`. Only for the first start with a domain. | `open` | federation, all-in-one |
| `CATALOG_COVER_DIR` | `./data/covers` | catalog, all-in-one |
| `CATALOG_USER_AGENT` | `ArtLibrary/<version>` | catalog, all-in-one |
| `CATALOG_GOOGLE_BOOKS_API_KEY` | None, no Google Books | catalog, all-in-one |
| `FEDERATION_VISIT_MEMORY_MIB`: the memory for all visits together, 64 or more | `256` | federation, all-in-one |
| `INSTANCE_NAME`: the name on the sign-in screen | `Art Library` | library, all-in-one |
| `REGISTRATION_MODE`: `open`, `invite`, or `closed`. The first account can always register. | `invite` | library, all-in-one |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | None, no export | All services |
| `LOG_FORMAT`: `text`, or `json` with one object for each line | `text` | All services |
| `LOG_LEVEL`: `DEBUG`, `INFO`, `WARN`, or `ERROR`. With `DEBUG`, the console shows personal data such as titles and user names. Docker keeps these lines after the level goes back, and another log driver can send them to another system. | `INFO` | All services |

The Gradle `run` tasks and the Compose file set the passwords of the development database. All other
[`OTEL_*` variables](https://opentelemetry.io/docs/languages/java/configuration/) work too, but the export has only the
[attributes of a fixed list](docs/observability.md#what-leaves-a-service).

With an own Postgres in place of the one in the Compose file, set `log_error_verbosity=terse` and
`log_min_error_statement=panic` there. Otherwise its log has values of rows, for example user names. When a migration fails, the
log of the service has the SQL state, and the log of Postgres has the text of the error.

The Compose file limits the memory of each container. The sum of the default services is 3.3 GB, for a server with 4 GB:

| Variable of Compose | Default |
|---|---|
| `POSTGRES_MEMORY` | `512m` |
| `CATALOG_MEMORY` | `768m` |
| `LIBRARY_MEMORY` | `640m` |
| `FEDERATION_MEMORY` | `768m` |
| `GATEWAY_MEMORY` | `640m` |
| `ALL_IN_ONE_MEMORY`, in place of the four services | `1536m` |
| `OBSERVABILITY_MEMORY`, only with the profile | `1536m` |

To raise a limit, set the variable in `deploy/.env` and run `docker compose up -d` again. Each JVM uses 60% of its limit as the
heap. A JVM without
free memory stops, and Docker starts the container again. Raise the limit when a container stops with the exit code 137 or 3. With a higher
`FEDERATION_VISIT_MEMORY_MIB`, raise `FEDERATION_MEMORY` by twice the difference. Docker keeps 3 log files of 10 MB for each
container.

#### Reverse proxy

The gateway limits sign-ins for each source address. Behind a reverse proxy, all requests come from the address of the proxy.
So **set `GATEWAY_TRUSTED_PROXIES` when you use a proxy**. Without it, all users share one limit, and one stranger can block the
sign-in of all of them. The gateway then writes one warning to its log.

| Setup | `GATEWAY_TRUSTED_PROXIES` |
|---|---|
| No proxy | Leave it empty |
| Gateway and proxy on the same host, without Docker | `127.0.0.1,::1` |
| Gateway in Compose, proxy on the host | The address of the Docker network on the host, for example `172.18.0.1` |
| Gateway and proxy in the same Compose project | The network of the project, for example `172.18.0.0/16` |

This command shows the network and the address of the host in it:

```shell
docker network inspect art-library_default --format '{{range .IPAM.Config}}{{.Subnet}} {{.Gateway}}{{end}}'
```

With Docker Desktop, the gateway can see another address of the host. Docker can select another network when you create the
project again. To keep it, set a fixed `subnet` for the network in the Compose file.

The gateway reads only the header `X-Forwarded-For`:

- Caddy and Traefik send it by default.
- nginx needs a line in the configuration:

  ```nginx
  location / {
      proxy_pass http://127.0.0.1:8480;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
  ```

- For Caddy, `reverse_proxy 127.0.0.1:8480` is enough.
- With two proxies in a row, add both addresses. Also set the proxy next to the gateway to trust the outer one. Otherwise Caddy
  and Traefik replace the header.

Never add a network from which users connect directly. A user there could write any address into the header.

The book data comes from Open Library and Google Books:

- Google Books rejects requests without an API key. To use it, create a key for the
  [Books API](https://developers.google.com/books/docs/v1/using#APIKey). Without a key, the catalog asks
  only Open Library.
- [Open Library](https://openlibrary.org/developers/api) accepts 1 request per second. It accepts 3 when
  `CATALOG_USER_AGENT` has an email address or a URL, for example `MyLibrary (me@example.org)`.

## License

[AGPL-3.0](LICENSE)
