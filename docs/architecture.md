# Architecture

The IDs in parentheses point to the [decision log](DECISIONS.md).

## Services

```
browser ──HTTP/JSON──▶ gateway ──gRPC──▶ library ──▶ Postgres (library)
                          │
                          └────gRPC──▶ catalog ──▶ Postgres (catalog)
                                          │
                                          └──HTTPS──▶ Open Library, Google Books
```

| Service | Owns | Interface |
|---|---|---|
| `gateway` | The session cookie, static files of the web app | HTTP and JSON for the browser (T-008) |
| `library` | Accounts, sessions, items, reads, statuses, shelves, positions | gRPC (T-001) |
| `catalog` | Editions, works, cover files, lookup providers | gRPC (T-001) |

Milestone 2 adds a `federation` service. It is the only service that other instances call (T-017).

The all-in-one launcher starts the three services in one process (T-007).

A service listens only on `127.0.0.1` by default. The Docker images set `0.0.0.0` for their public
ports.

### Sessions

The library owns the accounts and the sessions, and it checks each session token (T-010). The
gateway owns only the cookie: it takes the token from the cookie and calls the library to get the
account. Status: planned (WP3, WP4).

### Cover files

The catalog owns the cover files (T-032). The key of a cover is the hash of its content. The gateway
reads a cover from the catalog with a server-streaming gRPC call, in chunks of at most 64 KiB. The
gateway serves the cover over HTTP with an immutable cache header. The upload of a cover goes from
the gateway to the catalog in one unary call of at most 2 MiB. Status: planned (WP2, WP4).

### Errors

A service reports an expected error with a gRPC status. It writes the description of a client error
for the user, because the browser shows it. A `withTimeout` that expires in a service becomes
`DEADLINE_EXCEEDED`. Any other exception in a service is a bug: the service
logs it and returns `INTERNAL` without details.

The gateway turns the gRPC status into an HTTP status and an `ApiErrorCode`. Each call can replace
the `ApiErrorCode`, for example `EDITION_NOT_FOUND` for `NOT_FOUND`.

| gRPC status | HTTP status | `ApiErrorCode` | Use it when |
|---|---|---|---|
| `INVALID_ARGUMENT`, `OUT_OF_RANGE` | 400 | `BAD_REQUEST` | The request is wrong for every state of the data |
| `UNAUTHENTICATED` | 401 | `UNAUTHENTICATED` | There is no valid session |
| `PERMISSION_DENIED` | 403 | `FORBIDDEN` | The account has no access |
| `NOT_FOUND` | 404 | `NOT_FOUND` | The object doesn't exist |
| `ALREADY_EXISTS`, `FAILED_PRECONDITION`, `ABORTED` | 409 | `CONFLICT` | The request conflicts with the current data |
| `RESOURCE_EXHAUSTED` | 429 | `TOO_MANY_REQUESTS` | A limit is reached |
| `UNAVAILABLE`, `CANCELLED` | 503 | `SERVICE_UNAVAILABLE` | A dependency isn't available. Don't use `CANCELLED`: gRPC sets it. |
| `DEADLINE_EXCEEDED`, or no answer in 10 seconds | 504 | `SERVICE_UNAVAILABLE` | A dependency is too slow |
| Other | 500 | `INTERNAL` | Don't use |

### Health

| Check | HTTP (`gateway`) | gRPC service name (`catalog`, `library`) | Meaning |
|---|---|---|---|
| Liveness | `/api/v1/health` | Empty | The process runs |
| Readiness | `/api/v1/ready` | `readiness` | A service reaches its database. The gateway reaches all services, and they are ready. |

## Modules

| Path | Kind | Holds |
|---|---|---|
| `shared/domain` | Kotlin Multiplatform (JVM, JS) | Domain types and rules: ISBN check, rating range, status rules, sort orders, book look generation |
| `shared/api` | Kotlin Multiplatform (JVM, JS) | Request and response types of the gateway HTTP API |
| `shared/client` | Kotlin Multiplatform (JVM, JS) | HTTP client of the gateway and the view models. Exported to TypeScript (T-004) |
| `proto` | Protobuf | The `.proto` contracts of all services (T-002) |
| `services/common` | Kotlin JVM | Code that all services share: configuration, database, gRPC server and client, health, telemetry (T-025) |
| `services/gateway` | Kotlin JVM, Ktor | The `gateway` service |
| `services/library` | Kotlin JVM | The `library` service |
| `services/catalog` | Kotlin JVM | The `catalog` service |
| `services/all-in-one` | Kotlin JVM | The launcher for one process |
| `web` | TypeScript, React, Vite | The shelf scene (T-005) |
| `deploy` | Docker Compose | Local deployment (T-022) |

Rules for the modules:

- A view model in `shared/client` holds the state and the actions of one world object. The React
  component renders the state and calls the actions. The component holds animation state only.
- A view model extends `ViewModel` and has an immutable state in a `StateFlow`. It starts work only
  in its own scope, and `close()` cancels the work. Its tests are in `commonTest` with a fake API.
- The constructor of a view model starts no work, because React can create a view model and never use
  it. The first load is in `onFirstSubscribe` or in an action.
- Don't put a component with a view model into React `<Activity>`. A hidden `<Activity>` closes the
  view model, and the state is lost. ESLint rejects the import.
- TypeScript gets a view model through a subclass of `JsViewModel` in the `js` source set. The subclass
  has the actions and converts the state to an exported class. A React component calls
  `useViewModel(createXViewModel)`, which returns the state and the view model.
- Each feature (`books`, `auth`, `shelves`, `items`) has its own package in `shared/api`,
  `shared/client`, and `services/gateway`.
- `shared/*` has no JavaScript-only dependency in the common source set (T-021).
- A service reads and writes only its own database (T-009). All queries go through
  `ServiceDatabase.query`, which keeps the blocking JDBC calls off the threads of the server.
- The migrations of a service are in `db/<service>` in its resources.
- `shared/*` and the domain code of a service don't import kotlinx-rpc (T-024).

## Data

`library` database:

| Table | Holds |
|---|---|
| `account` | User name, display name, password hash, role |
| `session` | Session token hash, account, expiry |
| `item` | Account, art form, catalog edition ID, wishlist or library, status, format |
| `read` | Item, date, rating, review |
| `custom_status` | Account, name, color |
| `shelf` | Account, name, order in the bookcase |
| `placement` | Item, shelf, position on the shelf |

`catalog` database:

| Table | Holds |
|---|---|
| `work` | Title, authors, key at the source |
| `edition` | Work, ISBN-10, ISBN-13, title, publisher, date, page count, size, language, cover, source |
| `cover` | File reference, dominant colors |

## Designs

Every color, texture, font, and size in the web app comes from a design token (T-015). A design is
a JSON file with a value for each token. The token schema gives the type and the range of each
token. The app rejects a design that has a value out of range.

## Federation (milestone 2)

- An instance has a domain and an Ed25519 key (T-017). An instance signs each request to another
  instance.
- A friendship is a request from one user and an accept from the other user. Each instance stores
  its side.
- When a user opens the library of a friend, the instance of the user calls the instance of the
  friend (T-018). The instance of the friend checks the friendship, then returns the library.
- The contract is the protobuf package `artlibrary.federation.v1`. A change to a published version
  must be backward compatible. A change that isn't backward compatible gets a new package version.
- An instance without a public address connects out to the relay in the cloud cluster (T-019).

## Deployment

| Target | Form | Status |
|---|---|---|
| Local | Docker Compose: Postgres and the services (T-022) | Milestone 1 |
| Self-hosted | One all-in-one image and Postgres (T-007) | Planned |
| Cloud | k3s on Hetzner, the same images, the relay (T-019) | Planned |

## Observability

Each service exports traces, metrics, and logs with OpenTelemetry (T-020). The export is off until
`OTEL_EXPORTER_OTLP_ENDPOINT` has a value. A trace continues from the gateway into the services, and
each log line of a request has the trace ID. The Grafana stack for the cloud and the administrator
dashboard are planned.

## Mobile

Planned. The mobile apps use `shared/domain`, `shared/api`, and `shared/client` with native UIs
(T-021).
