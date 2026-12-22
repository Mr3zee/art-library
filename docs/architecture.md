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

## HTTP API

The browser and the mobile apps call the gateway under `/api/v1`. The request and response types are in
`shared/api`. Status: planned (WP4), except the lookup and the health routes.

### Rules

- A body is JSON. The upload and the download of a cover are the exceptions.
- An absent value and `null` are equal. The exception is `format`, which the request must have.
- A successful request returns 200. The table shows the exceptions.
- An error returns the type `ApiError` with an `ApiErrorCode`.
- An ID is an opaque text. An unknown ID and a malformed ID return 404.
- An item, a shelf, a read, or a custom status of another account returns 404.

### Session

- The cookie `art_library_session` holds the session token. It has the attributes `HttpOnly`,
  `SameSite=Strict`, `Path=/api`, and `Max-Age` of 30 days. With HTTPS, it also has `Secure`.
- Register and login set the cookie. `GET /auth/me` sets it again, because each use of a session
  extends the session (T-040).
- Logout deletes the cookie. A response with the code `UNAUTHENTICATED` also deletes it.
- In the tables, "Yes" in the column "Session" means that a request without a valid session returns 401
  `UNAUTHENTICATED`.

### Common errors

The tables don't repeat these errors:

| HTTP status | `ApiErrorCode` | Routes |
|---|---|---|
| 400 | `BAD_REQUEST` | All routes with a body or a query |
| 401 | `UNAUTHENTICATED` | All routes with a session |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | All routes with a body |
| 500 | `INTERNAL` | All |
| 503, 504 | `SERVICE_UNAVAILABLE` | All |

### Instance and accounts

| Method and path | Session | Request | Response | Errors |
|---|---|---|---|---|
| `GET /instance` | No | | `InstanceInfo` | |
| `POST /auth/register` | No | `RegisterRequest` | 201 `Account` | 403 `REGISTRATION_CLOSED`, 404 `INVALID_INVITE`, 409 `USER_NAME_TAKEN` |
| `POST /auth/login` | No | `LoginRequest` | `Account` | 401 `INVALID_CREDENTIALS` |
| `POST /auth/logout` | No | | 204 | |
| `GET /auth/me` | Yes | | `Account` | |
| `PUT /auth/profile` | Yes | `UpdateProfileRequest` | `Account` | |
| `PUT /auth/password` | Yes | `ChangePasswordRequest` | 204 | 403 `WRONG_PASSWORD` |
| `POST /auth/invites` | Yes | | 201 `Invite` | 403 `FORBIDDEN` |

### Library

All these routes need a session.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /library` | | `Library` | |
| `POST /library/items` | `AddItemRequest` | 201 `AddItemResponse` | 404 `EDITION_NOT_FOUND`, 404 `NOT_FOUND` (shelf), 409 `ALREADY_IN_LIBRARY` |
| `PUT /library/items/{itemId}/place` | `MoveItemRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_HAS_READS` |
| `DELETE /library/items/{itemId}` | | `LibraryChange` | 404 `NOT_FOUND` |
| `PUT /library/items/{itemId}/status` | `SetStatusRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` |
| `PUT /library/items/{itemId}/format` | `SetFormatRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/items/{itemId}/reads` | `ReadRequest` | 201 `AddReadResponse` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` |
| `PUT /library/reads/{readId}` | `ReadRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `DELETE /library/reads/{readId}` | | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/shelves` | `CreateShelfRequest` | 201 `CreateShelfResponse` | |
| `PUT /library/shelves/{shelfId}/name` | `RenameShelfRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `PUT /library/shelves/{shelfId}/index` | `MoveShelfRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `PUT /library/shelves/{shelfId}/items` | `ReorderShelfRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `SHELF_CHANGED` |
| `DELETE /library/shelves/{shelfId}` | Query: `moveItemsTo`, optional shelf ID | `LibraryChange` | 404 `NOT_FOUND`, 409 `SHELF_NOT_DELETABLE` |
| `POST /library/statuses` | `CustomStatusRequest` | 201 `CreateCustomStatusResponse` | 429 `CUSTOM_STATUS_LIMIT` |
| `PUT /library/statuses/{statusId}` | `CustomStatusRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `DELETE /library/statuses/{statusId}` | Query: `replacement`, required `BuiltInStatus` | `LibraryChange` | 404 `NOT_FOUND` |

### Books and covers

All these routes need a session.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /books/lookup` | Query: `isbn` | `BookResponse` | 400 `INVALID_ISBN`, 404 `EDITION_NOT_FOUND` |
| `GET /books/search` | Query: `query`, `limit` (1 to 50, default 20) | `BookSearchResponse` | |
| `POST /books/import` | `ImportBookRequest` | `BookResponse` | 404 `EDITION_NOT_FOUND` |
| `POST /books/manual` | `ManualBookRequest` | 201 `BookResponse` | 409 `COVER_NOT_FOUND` |
| `PUT /books/manual/{editionId}` | `ManualBookRequest` | `BookResponse` | 403 `FORBIDDEN`, 404 `EDITION_NOT_FOUND`, 409 `COVER_NOT_FOUND` |
| `POST /covers` | The bytes of the image, with its content type | 201 `BookCover` | 400 `INVALID_COVER`, 413 `PAYLOAD_TOO_LARGE` |
| `GET /covers/{key}` | | The bytes of the image | 404 `NOT_FOUND` |

- The cover of an edition has a `coverUrl`. The gateway returns the path `/api/v1/covers/{key}`. A
  client that isn't a page of the gateway adds the origin of the gateway.
- `GET /covers/{key}` returns the headers `Cache-Control: private, max-age=31536000, immutable` and
  `X-Content-Type-Options: nosniff`.

### Health routes

`GET /health` and `GET /ready` need no session. [Health](#health) describes them.

## Contract rules

The `.proto` files have the rules and the errors of each call. The tests of the in-memory gateway in
`shared/client` (`client/memory`) check the same rules. The tests of `library` and `catalog` must check
them too.

### Who checks what

| Layer | Checks |
|---|---|
| View model | The values, with the functions in `shared/domain`, to show an error while the user types |
| Gateway | The session, the JSON, and the values, with the same functions. It also checks that the edition of a new item exists. |
| `library`, `catalog` | The values again, then the IDs, then the business rules |

- When several errors apply, the order is: session, values, IDs, state.
- A login doesn't check the limits of the values. A value out of the limits returns
  `INVALID_CREDENTIALS`.
- Each call is one transaction. A failed call changes nothing.

### Index

An index is the position in a list after the call. The rules are the same for items, for the cart, and
for shelves:

- The first position is 0.
- For a move, the index refers to the list without the moved entity.
- An index after the end of the list means the end of the list.
- A negative index is an error.

### Status transitions

| Action | Status after the action |
|---|---|
| Add an item to a shelf | Unread |
| Add an item to the cart | None |
| Move from the cart to a shelf | Unread |
| Move from a shelf to the cart | None. Rejected when the item has reads (T-041). |
| Move between shelves or inside a list | No change |
| Add a read when the status is unread or reading | Read |
| Add a read when the status is another one | No change |
| Change or delete a read | No change |
| Delete a custom status | The built-in status that the user selects |

The format stays in all these actions.

### Changes

Each call that changes the library returns a `LibraryChange` with each changed entity and each changed
list. The client applies it with `Library.with` and doesn't load the library again.

The gateway adds the edition to each item. It gets the editions with `GetEditions`, at most 500 in one
call. When the catalog doesn't have an edition, the gateway logs an error and returns a placeholder: the
edition ID as `id` and `sourceKey`, the title "Unknown book", and the source `MANUAL`.

### Order

- Reads: newest date first. For equal dates, the read that was added last is first.
- Dates: a date without a month or a day is before the dates in the same year or month. The texts have
  the same order in Postgres with `COLLATE "C"`.
- Custom statuses: the oldest is first.

## Modules

| Path | Kind | Holds |
|---|---|---|
| `shared/domain` | Kotlin Multiplatform (JVM, JS) | Domain types and rules: ISBN check, limits of values, partial dates, status rules, sort orders, book look generation |
| `shared/api` | Kotlin Multiplatform (JVM, JS) | Request and response types of the gateway HTTP API |
| `shared/client` | Kotlin Multiplatform (JVM, JS) | The client API (`GatewayApi`) with an HTTP and an in-memory implementation, and the view models. Exported to TypeScript (T-004) |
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
- Each feature (`auth`, `library`, `books`) has its own package in `shared/api`,
  `shared/client`, and `services/gateway`.
- `shared/*` has no JavaScript-only dependency in the common source set (T-021).
- `shared/api` uses the enums of `shared/domain`, so the names of their values are part of the HTTP API.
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
| `invite` | Invite code hash, expiry |
| `item` | Account, art form, catalog edition ID, wishlist or library, status, format |
| `read` | Item, date, rating, review, order of creation |
| `custom_status` | Account, name, color |
| `shelf` | Account, name, order in the bookcase |
| `placement` | Item, shelf, position on the shelf |

`catalog` database:

| Table | Holds |
|---|---|
| `work` | Title, authors, key at the source |
| `edition` | Work, ISBN-10, ISBN-13, title, publisher, date, page count, size, language, cover, source, account that created a manual edition |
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
