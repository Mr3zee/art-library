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
| `gateway` | Sessions, static files of the web app, cover files | HTTP and JSON for the browser (T-008) |
| `library` | Accounts, items, reads, statuses, shelves, positions | gRPC (T-001) |
| `catalog` | Editions, works, covers, lookup providers | gRPC (T-001) |

Milestone 2 adds a `federation` service. It is the only service that other instances call (T-017).

The all-in-one launcher starts the three services in one process (T-007).

## Modules

| Path | Kind | Holds |
|---|---|---|
| `shared/domain` | Kotlin Multiplatform (JVM, JS) | Domain types and rules: ISBN check, rating range, status rules, sort orders, book look generation |
| `shared/api` | Kotlin Multiplatform (JVM, JS) | Request and response types of the gateway HTTP API |
| `shared/client` | Kotlin Multiplatform (JVM, JS) | HTTP client of the gateway and the view models. Exported to TypeScript (T-004) |
| `proto` | Protobuf | The `.proto` contracts of all services (T-002) |
| `services/gateway` | Kotlin JVM, Ktor | The `gateway` service |
| `services/library` | Kotlin JVM | The `library` service |
| `services/catalog` | Kotlin JVM | The `catalog` service |
| `services/all-in-one` | Kotlin JVM | The launcher for one process |
| `web` | TypeScript, React, Vite | The shelf scene (T-005) |
| `deploy` | Docker Compose | Local deployment (T-022) |

Rules for the modules:

- A view model in `shared/client` holds the state and the actions of one world object. The React
  component renders the state and calls the actions. The component holds animation state only.
- `shared/*` has no JavaScript-only dependency in the common source set (T-021).
- A service reads and writes only its own database (T-009).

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

Each service exports traces, metrics, and logs with OpenTelemetry (T-020). Milestone 1 has the
export and a health endpoint in each service. The Grafana stack and the administrator dashboard are
planned.

## Mobile

Planned. The mobile apps use `shared/domain`, `shared/api`, and `shared/client` with native UIs
(T-021).
