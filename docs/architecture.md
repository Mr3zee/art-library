# Architecture

The IDs in parentheses point to the [decision log](DECISIONS.md).

## Services

```
browser ──HTTP/JSON──▶ gateway ──gRPC──▶ library ──▶ Postgres (library)
                          │
                          ├────gRPC──▶ catalog ──▶ Postgres (catalog)
                          │               │
                          │               └──HTTPS──▶ Open Library, Google Books
                          │
                          ├────gRPC──▶ federation ──▶ Postgres (federation)
                          │               │
                          │               └──gRPC──▶ library, catalog, sync
                          │
                          └────gRPC──▶ sync ──▶ Postgres (sync)
                                          │
                                          └──gRPC──▶ library
```

| Service | Owns | Interface |
|---|---|---|
| `gateway` | The session cookie, static files of the web app | HTTP and JSON for the browser (T-008) |
| `library` | Accounts, sessions, items, reads, statuses, shelves, positions | gRPC (T-001) |
| `catalog` | Editions, works, films, series, games, cover files, lookup providers | gRPC (T-001) |
| `federation` | Friendships, blocks, invite links, the keys and the rules for other instances | gRPC (T-001) |
| `sync` | The imports from other book services: their runs and entries | gRPC (T-001) |

`federation` is the only service that other instances call (T-017). It has two ports (T-087). Port 8484 is open only with a
domain:

| Port | Contract | Callers |
|---|---|---|
| 8483 | `artlibrary.friends.v1` | The gateway |
| 8484 | `artlibrary.federation.v1` | Other instances, with a signature |

The gateway calls `federation`. `federation` calls `library` for the accounts and the visible library, and `catalog` for the
editions and the covers. `library` and `catalog` never call `federation`.

`sync` listens on the port 8485. It calls only `library`: each call asks if the account can add a book, and the books of an import become
deliveries for the porter's trolley. See [Import and sync](import-sync.md#architecture).

The all-in-one launcher starts the five services in one process (T-007).

A service listens only on `127.0.0.1` by default. The Docker images set `0.0.0.0` for their public
ports.

### Sessions

The library owns the accounts and the sessions, and it checks each session token (T-010). The
gateway owns only the cookie: it takes the token from the cookie and calls the library to get the
account. The gateway has no cache of sessions, so the end of a session takes effect at once (T-064).

A session ends 30 days after its last use (T-040). The library stores the new end only when it is more than
5 minutes after the stored end (T-062). So a session can end up to 5 minutes earlier.

### Book sources

| Source | Condition | Limit for the requests |
|---|---|---|
| Open Library | Always | 1 request per second, or 3 when `CATALOG_USER_AGENT` has a contact (T-070) |
| Google Books | `CATALOG_GOOGLE_BOOKS_API_KEY` has a value (T-057) | None in the catalog |

- A lookup asks Open Library first, then Google Books. With both sources, Open Library gets at most 5 of the
  8 seconds, without the time that the lookup waits for its turn (T-059).
- The limit is for `openlibrary.org`. After a pause, the catalog can send 3 requests at once.
- One lookup or import uses Open Library at a time. A lookup that waits for the full 8 seconds returns
  `UNAVAILABLE` and doesn't ask Google Books.
- Equal lookups at the same time share one request to the source.
- A lookup and a batch use the record of a source only when it has the requested ISBN, as an ISBN-10 or an ISBN-13. The
  catalog stores the edition for this ISBN for good, so another record would give each reader the wrong book.

### Batches of ISBNs

A batch is a job that finds the editions of up to 500 ISBNs. Open Library asks clients not to send hundreds of requests for
single books. The state of the job is in the database of the catalog, so the job continues after a restart.

1. The editions that the catalog has are in the first response.
2. The other ISBNs wait in the queue for Open Library. One request to its [Books API](https://openlibrary.org/dev/docs/api/books)
   gets the records of 50 ISBNs, and one search gets their works and authors. The search alone isn't enough, because it
   returns only one edition of each work.
3. The ISBNs that Open Library doesn't have wait in the queue for Google Books, when the instance has a key. Google Books
   has no request for several ISBNs, so the catalog asks for one ISBN, and then waits 1 second.
4. The covers wait in their own queue. The catalog downloads at most one every 2 seconds.

| Rule | Value |
|---|---|
| ISBNs in one job | 500 |
| Running jobs of one account | 4 |
| Waiting ISBNs of all accounts | 20,000 |
| Jobs that an account keeps | 20. A new job deletes the oldest ended ones. |
| Life of a job | 24 hours after its start. The editions stay. |
| Pause after a failure of a source | 10 seconds, then twice as long each time, up to 5 minutes. A longer `Retry-After` counts, up to 15 minutes. |
| Attempts for one ISBN and one source | 5. When the source had no success for 1 hour, all ISBNs of the jobs that are older than 1 hour stop waiting for it. |
| ISBNs in one edition from a source | 20. The catalog ignores the others. |
| Attempts for one cover | 3, or 1 when the cover doesn't exist, is too large, or has a host that isn't allowed. Then the next lookup of the edition tries it again. |

- The requests of a user go first. A job sends a request to Open Library only when the full number of requests is available.
  So a lookup never waits for more than one request of a job, and jobs and lookups together stay within the limit. After
  30 seconds, a request of a job takes its turn between the lookups, so steady lookups don't stop the jobs.
- One bad record can break the request for 50 ISBNs. The catalog tries such a group again as groups of 10, and then one by
  one. The other ISBNs go first. In an outage, the groups keep their size.
- The Books API can disappear. When it returns 404 or 410, the catalog logs one error and uses the requests of a lookup for
  each ISBN. It tries the Books API again after 6 hours.
- The jobs take turns, so a small job doesn't wait for the end of a large one.
- The client can choose a random key for a job. A second start with the same key returns the same job, as long as the catalog
  has it. So a client that lost the answer sends the same request again. The catalog doesn't compare the lists of ISBNs.
- Each result has a version that increases with each change of its state or of its cover. The cursor of a job is the highest
  version. A request with the last cursor gets only the results that changed after it.
- The covers of a job are settled when no result waits and no edition of the job is in the queue for covers. A cover whose
  download failed doesn't count.
- A failure of Open Library never makes the result `NOT_FOUND`. After the last attempt, the catalog asks Google Books. When
  that has no edition either, the result is `UNAVAILABLE`.
- The conversion of a downloaded cover starts only when no other image waits for the converter.
- The limits assume that one process of the catalog runs.

### Cover files

The catalog owns the cover files (T-032). The gateway reads a cover from the catalog with a server-streaming
gRPC call, in chunks of at most 64 KiB. The gateway serves the cover over HTTP with an immutable cache header.
The upload of a cover goes from the gateway to the catalog in one unary call of at most 2 MiB.

A stored cover has these properties, for an upload and for a download from a source (T-058, T-068):

- It is a JPEG with quality 0.9 and without metadata. EXIF data can have the location of the user.
- It is upright, because the catalog applies the EXIF orientation. Transparent areas are white.
- Its longest side has at most 2,000 pixels.
- Its key is the SHA-256 hash of the stored bytes.

The catalog rejects these images:

- An image with more than 2 MiB or more than 40 megapixels. The catalog reads the size in pixels from the header
  before it decodes the image.
- An image with a side ratio above 20:1.
- A JPEG with more than 100 scans. A large JPEG has a lower limit: the scans multiplied by the pixels are at
  most 800 million.
- An animated WebP.

Each account has two limits for its uploads. Above them, the answer is 429:

| Limit | Where |
|---|---|
| 60 uploads at once and 2 in a second. The gateway checks it before it reads the image. Downloads don't count. | `AccountRequestLimits`, `CoverRoutes.kt` |
| 500 new covers in 24 hours (`CATALOG_MAX_NEW_COVERS_PER_DAY`). A copy of a friend's cover counts, and a second upload of the same cover doesn't. Calls at the same time can't pass the limit together. | `CoverRepository.requirePlaceToday` |

A cover has three sizes. The request for a cover selects one:

| Size | Longest side | Image |
|---|---|---|
| `small` | At most 256 pixels | Made from the stored image |
| `medium` | At most 768 pixels | Made from the stored image |
| `large` | At most 2,000 pixels | The stored image |

- The catalog makes a smaller image on the first request and keeps it next to the stored image, as the file
  `{key}-{longest side}`. The file is a cache: the catalog can make it again.
- A smaller image is also a JPEG with quality 0.9 and without metadata.
- The catalog never makes an image larger. When the stored image fits into the size, the answer is the stored image.
- Equal requests at the same time share one conversion.
- When the catalog can't make the smaller image in 8 seconds, it logs a warning and returns the stored image as a
  fallback.

The catalog converts one image at a time, also for the smaller sizes. At most one smaller image waits for the
converter, so many requests for smaller images don't delay an upload. When the conversion of an upload doesn't finish
in 8 seconds, the answer is `RESOURCE_EXHAUSTED` (T-071).

#### When an uploaded picture goes

These things hold a picture:

| Holder | What it means |
|---|---|
| A record by hand of the account that uploaded it: a book, a film, a series, or a game | The upload is in use. |
| A record by hand that another account has too | It is one record with one creator. When the creator replaces the picture, all accounts see the new one. |
| The copy that a friend made | It is a record of the friend with an upload of the friend: the gateway reads the picture of the owner and uploads it again. So the copy keeps its picture when the owner replaces theirs, and when the owner's account goes. |
| An upload or a record of another account with the same bytes | The key is the hash of the bytes, so both have one file. Each account has its own row in `cover_upload`. |
| An edition from a source with the same bytes | The file stays for the edition. |
| An export that runs | It reads the list of the pictures first, and the pictures up to 30 minutes later. |
| A card that isn't saved yet | Its picture is an upload, and no record has it. |

The rules:

- Every hour, `UnusedCovers` writes `unused_since` at each upload that no record of its account has. When a record has it again, or when it is uploaded again, the time goes away.
- One day later, the upload goes. The day is for the export and for the card.
- The file goes with all its sizes when no account uploaded it and no record of anybody has it.
- A deletion of an account doesn't wait. It takes all uploads of the account at once, also the replaced ones.
- The sweep holds the lock of the covers, so no upload and no save is in the middle. Before it deletes an upload, it checks again that no record has it.
- A card that waits longer than a day gets 409 `COVER_NOT_FOUND`, and the app asks for the picture again.
- A browser of the reader can keep a picture in its cache for a year, and a backup of the server has the old files.

`UnusedCoversTest` has a test for each rule.

Rules for the download of a cover from a source (T-069):

- The address of a cover comes only from an answer of a source, never from a user. `SourceHttp` checks each one.
- The catalog uses only HTTPS, and only the hosts `covers.openlibrary.org`, `archive.org`,
  `*.us.archive.org`, and `books.google.com`. It checks the address of each redirect too.
- When the download fails, the edition has no cover. The next lookup or import of the edition tries the
  download again.

### Message size

A gRPC client and a gRPC server accept a message of at most 64 MiB (`services/common`). The library of an
account is one message. The default of grpc-java is 4 MiB. The interface for other instances has its own, smaller
[limits](federation.md#limits).

### Time limits

| Call | Limit |
|---|---|
| Browser to gateway | 15 seconds, or 60 seconds for the upload of a cover and for the copy of a friend's cover |
| All calls to the services in one request | 13 seconds after the start of the request, 55 seconds for the upload of a cover, or 32 seconds for a page of a visit |
| Gateway to a service, one call | 10 seconds, or the time that the request has left |
| Browser to gateway, for one page of a visit | 35 seconds |
| Gateway to `federation`, for one page of a visit | 32 seconds |
| Gateway to `federation`, for a cover of a friend | 17 seconds |
| Gateway to a service, to connect | 3 seconds |
| Gateway to a service, for the readiness check | 2 seconds |
| Gateway, for the body of a request | 10 seconds, or 40 seconds for the image of a cover |
| Gateway, until the browser read a complete own library or one page of a friend's library | 30 seconds after the last call to a service |
| Gateway, for a connection without traffic | 75 seconds |
| `POST /library/export`, the complete answer | 30 minutes. Each call to a service has its normal limit. The client waits for 31 minutes. |
| Catalog to the sources, all requests of one call together | 8 seconds |

When a request has no time left, the gateway starts no more calls and returns 504. So the gateway starts no
change after the browser stopped waiting. These calls return a stream:

| Stream | The limit applies to |
|---|---|
| Own cover | Each message: 10 seconds |
| Cover of a friend | The first message: 17 seconds after the start of the request. Each other message: 17 seconds. |

### Memory for libraries

The gateway holds the JSON of a complete library, or of one page of a friend's library, until the browser read it. These limits apply to
`GET /library` together with the rooms of an export, and separately to the pages of friends:

| Limit | Value | Then |
|---|---|---|
| Answers of one account at the same time | 4 | The next one waits for at most 5 seconds, then 503 `SERVICE_UNAVAILABLE` |
| Memory of all answers | A quarter of the heap, from 64 MiB to 1 GiB | The same |
| Memory of all answers of one account | Half of the memory of all answers | The same |
| Answers that wait for the memory of their final size, or whose size isn't known yet | One for each 16 MiB of the memory, and half of them for one account | The same |
| Time for the browser to read the answer | 30 seconds | The gateway closes the connection |

An answer reserves 16 MiB before its size is known. A larger answer gives this part back and then waits for all of its
memory, so two answers don't wait for each other. An answer that is larger than the limit of the account counts as this
limit.

When a service isn't available, each call to it fails fast and also starts a new connection. So the first call after the
service is back can still fail, and the next calls work.

### Errors

A service reports an expected error with a gRPC status. It writes the description of a client error
for the user, because the browser shows it. A `withTimeout` that expires in a service becomes
`DEADLINE_EXCEEDED`. When the database isn't available, or the connection to it breaks, the service logs a
warning and returns `UNAVAILABLE`. Any other exception in a service is a bug: the service logs it and returns
`INTERNAL` without details.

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
| `DEADLINE_EXCEEDED`, or no answer within the time limit | 504 | `SERVICE_UNAVAILABLE` | A dependency is too slow |
| Other | 500 | `INTERNAL` | Don't use |

### Health

| Check | HTTP (`gateway`) | gRPC service name (`catalog`, `library`, `federation`, `sync`) | Meaning |
|---|---|---|---|
| Liveness | `/api/v1/health` | Empty | The process runs |
| Readiness | `/api/v1/ready` | `readiness` | A service reaches its database. The gateway reaches `catalog` and `library`, and they are ready. |

## HTTP API

The browser and the mobile apps call the gateway under `/api/v1`. The request and response types are in
`shared/api`.

### Rules

- A body is JSON. The upload and the download of a cover are the exceptions.
- An absent value and `null` are equal. The exception is `format`, which the request must have.
- A successful request returns 200. The table shows the exceptions.
- An error returns the type `ApiError` with an `ApiErrorCode`.
- An ID is an opaque text. An unknown ID and a malformed ID return 404.
- An item, a shelf, a read, or a custom status of another account returns 404.

### Session

- The cookie `art_library_session` holds the session token. It has the attributes `HttpOnly`,
  `SameSite=Strict`, `Path=/api`, and `Max-Age` of 30 days. When `GATEWAY_PUBLIC_URL` starts with
  `https`, it also has `Secure`.
- Register and login set the cookie. `GET /auth/me` sets it again, because the use of a session
  extends the session (T-040).
- Logout ends the session and deletes the cookie when the request has the cookie. When the library service
  isn't available, logout returns 503 or 504 and keeps the cookie, so that the user can try again.
- A logout with success and with the cookie also sends `Clear-Site-Data: "cache"`. So the covers of the friends don't stay
  in a browser that several persons use. The browser loads the files of the web app again. A browser obeys the header only
  for `https` and for `localhost`.
- A response with the code `UNAUTHENTICATED` also deletes the cookie, but only when the
  request had the cookie. A request from another site doesn't have the cookie because of
  `SameSite=Strict`, and it must not sign the user out.
- In the tables, "Yes" in the column "Session" means that a request without a valid session returns 401
  `UNAUTHENTICATED`.

### Requests from other sites

The gateway protects the user against requests from other sites (CSRF):

- For each method except `GET` and `HEAD`, the gateway rejects a request with the header `Sec-Fetch-Site`
  and a value other than `same-origin` or `none`. The answer is 403 `FORBIDDEN`. This rule also protects
  the routes without a body, for example logout and invites.
- A request without `Sec-Fetch-Site` is valid. Mobile apps and old browsers don't send it.
- A route with a JSON body accepts only the content type `application/json`. The answer to another one is
  415.
- The gateway sends no CORS headers.

### The room and the gateway

- The gateway serves the built web app from `GATEWAY_WEB_DIR`, on the same port as the API. Both images have the app in `/web`. So the browser has
  one origin, and the room needs no address of a server.
- `web/src/gateway.ts` selects the client. The build for the images has the HTTP client of `shared/client`, and `pnpm dev` has demo data.
- The library has a revision. A change returns the new one. After a gap, after a conflict, and after an unknown result, `LibraryStore` loads the
  library again. So two tabs or two devices don't overwrite the changes of each other.
- The server sends no news. When the page becomes visible again, the room asks for the session and for the libraries of the opened rooms in the background. When the
  library is still the same, the gateway answers without it, see [Caching and compression](#caching-and-compression). A room that stays visible gets the changes of another device with its next own change, or when the reader pulls the lamp cord.
  Up to three new things in such a change come up with [the lift](lift.md), and more of them come from the front together.
- When the session ends, the room forgets the library at once. The drafts stay in the memory of the page, and only the same account gets them
  back.
- `tools/e2e.sh` runs the user stories of `web/e2e` on the image in real browsers, see [Web app](../web/README.md#user-stories).

### Content Security Policy

The gateway sends the header `Content-Security-Policy` with each response:

| Response | Policy |
|---|---|
| API | Loads nothing |
| Web app | Scripts, fonts, and requests only from the gateway. Images also from `data:` and `blob:`, because the app draws its textures and the first picture of the page has its wood in the page. Styles also from a `<style>` element, because the page has one for its first picture, and the app creates one with the variables of the design. No `style` attributes in HTML. |

- A script can still set the styles of an element, as React does.
- An image from another site doesn't load. The covers come from the gateway. A build with demo data shows no covers when
  a gateway serves it.
- The policy blocks workers and audio worklets from `blob:` URLs, and `fetch` of a `data:` URL. So a sound or a worklet
  must be a file of the build. Vite puts small files into the script as `data:` URLs, so set `build.assetsInlineLimit`
  to keep audio files out of it.

### Caching and compression

| Answer | `Cache-Control` | Tag | Compressed |
|---|---|---|---|
| `GET /library` | `no-store` | `W/"<hash of the JSON>"` | Yes |
| `GET /friends/{friendId}/library` | `no-store` | No | Yes |
| `GET /books/search`, `GET /books/batch/{batchId}` | `no-store` | No | Yes |
| All other JSON, the errors, and the instance document | `no-store` | No | No |
| An own cover | `private, max-age=31536000, immutable`, or `private, max-age=60` for a fallback | `"{key}-{size}"`, or no tag for a fallback | No |
| The cover of a friend | `private, max-age=900`, or `private, max-age=60` for a fallback | No | No |
| Web app: `/assets/*`, with a content hash in each name | `max-age=31536000, public, immutable` | No | Text, scripts, and SVG |
| Web app: `index.html` and all other files | `no-cache`, so a new release is visible at once | No | The same |

The tag of the library:

- Each wing has its own answer, so it also has its own tag. A new film leaves the tag of the books valid.
- `LibraryStore` keeps the tag of the library that it has. For the next load, it sends the tag in `If-None-Match`. When the JSON is still the same,
  the gateway answers 304 without a body.
- The tag is a hash of the complete JSON, not the revision. A new cover and a change of a manual edition keep the revision, and after the restore of
  a backup, a revision can come a second time with other content.
- The services return items and editions in no specific order. The gateway sorts them by ID, so that the same library gives the same tag.
- After an own change, the store forgets the tag. The next load is then complete.
- No cache stores the library, because it has the private notes. The client keeps the library and the tag only in memory. So the header stays
  `no-store`.
- No answer about a friend has a tag or the revision of a library (T-104).
- A 304 saves the transfer and the work of the browser. The gateway still reads the library from the services.

The compression:

- The gateway has gzip with the default level 6 of the JDK, for answers from 1 KiB. Ktor has no Brotli, and its Zstandard needs a native library.
- Only a route that calls `allowCompression` is compressed. The size of a compressed answer tells whether a text of an attacker is equal to a secret in
  the same answer (the attack BREACH). So an answer with an invite code, an invite link, or a password link is never compressed. The list of friends isn't
  either: it has the last characters of the invite links and names that strangers choose.
- A request with `Range` gets the complete answer without compression.
- A client with HTTP/1.0 gets the answer without compression, because a compressed answer has no `Content-Length`.
- The gateway never decodes the body of a request. A compressed body is an unreadable JSON, and the answer is 400. Otherwise, a small body could become
  larger than the limit of its route.

### Common errors

The tables don't repeat these errors:

| HTTP status | `ApiErrorCode` | Routes |
|---|---|---|
| 400 | `BAD_REQUEST` | All routes with a body or a query |
| 401 | `UNAUTHENTICATED` | All routes with a session |
| 403 | `FORBIDDEN` | All routes that change data, for a request from another site |
| 405 | `METHOD_NOT_ALLOWED` | All, when the path exists and the method doesn't |
| 408 | `BAD_REQUEST` | All routes with a body, when the body doesn't arrive in time |
| 413 | `PAYLOAD_TOO_LARGE` | All routes with a body. The limit is 16 KiB for `/auth`, 2 MiB for `POST /covers`, and 1 MiB for all other routes. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | All routes with a body |
| 500 | `INTERNAL` | All |
| 503, 504 | `SERVICE_UNAVAILABLE` | All |

### Instance and accounts

| Method and path | Session | Request | Response | Errors |
|---|---|---|---|---|
| `GET /instance` | No | | `InstanceInfo` | |
| `POST /auth/register` | No | `RegisterRequest` | 201 `Account` | 403 `REGISTRATION_CLOSED`, 404 `INVALID_INVITE`, 409 `USER_NAME_TAKEN`, 429 `TOO_MANY_REQUESTS` |
| `POST /auth/login` | No | `LoginRequest` | `Account` | 401 `INVALID_CREDENTIALS`, 429 `TOO_MANY_REQUESTS` |
| `POST /auth/logout` | No | | 204 | |
| `GET /auth/me` | Yes | | `Account` | |
| `PUT /auth/profile` | Yes | `UpdateProfileRequest` | `Account` | |
| `PUT /auth/password` | Yes | `ChangePasswordRequest` | 204 | 403 `WRONG_PASSWORD`, 429 `TOO_MANY_REQUESTS` |
| `POST /auth/invites` | Yes | | 201 `Invite` | 403 `FORBIDDEN` |
| `POST /auth/password-link` | No | `UsePasswordLinkRequest` | 204 | 404 `INVALID_PASSWORD_LINK`, 429 `TOO_MANY_REQUESTS` |
| `DELETE /auth/password-letter` | Yes | | `Account` | |
| `GET /auth/opened-letters` | Yes | | `OpenedLetters`: the IDs of the letters that the reader opened, the newest one first | |
| `POST /auth/opened-letters` | Yes | `ChangeOpenedLettersRequest`: the IDs that are opened now, and the ones that are gone. At most 100 in both lists together, and 1 to 100 letters, digits, `:`, `.`, or `-` in each ID. | `OpenedLetters` | 400 `BAD_REQUEST` |

`TOO_MANY_REQUESTS` means that a limit of [attempts](#attempt-limits) is reached.

`Account.passwordLinkUsedAt` is the letter in the room: somebody set the password with a link from an administrator at this time. It
stays until `DELETE /auth/password-letter`. A person who signed in with the new password can also put the letter away. So
`Account.lastPasswordLinkUseAt` has the time of the last use too, and no route clears it. Only the user sees the two times.

### Accounts of the instance

An administrator can turn an account off, delete it, and make a one-time link for a new password (P-079). All these routes need the
session of an administrator. Another account gets 403 `FORBIDDEN` with the same text for each route and each body. The types are in
`api.admin`.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /admin/accounts` | | `ManagedAccountList` | |
| `PUT /admin/accounts/seen` | `SeenAccountsRequest` | `ManagedAccountList` | 400 `BAD_REQUEST` (a time in the future) |
| `PUT /admin/accounts/{accountId}/state` | `SetAccountStateRequest` | `ManagedAccountList` | 404 `NOT_FOUND`, 409 `CONFLICT` (the own account) |
| `DELETE /admin/accounts/{accountId}` | | `ManagedAccountList` | 404 `NOT_FOUND` (also when it is deleted already), 409 `CONFLICT` (the own account, or the account is on) |
| `POST /admin/accounts/{accountId}/password-link` | | 201 `NewPasswordLink` | 404 `NOT_FOUND`, 409 `CONFLICT` (the own account, or the account is off) |
| `DELETE /admin/accounts/{accountId}/password-link` | | `ManagedAccountList` | 404 `NOT_FOUND`, 409 `CONFLICT` (the own account) |
| `PUT /admin/registration` | `SetRegistrationModeRequest` | `InstanceInfo` | |
| `GET /admin/invites` | | `OpenInviteList` | |
| `DELETE /admin/invites/{inviteId}` | | `OpenInviteList` | 404 `NOT_FOUND` (used, expired, or canceled already) |

No answer has the books or the friends of an account, or a number of them.

`ManagedAccount.isNew` is true for an account that came after the list that the administrator saw last (P-312). Each `ManagedAccountList` has its
time, `listedAt`, and `PUT /admin/accounts/seen` sends it back. `library` has this time for each administrator, in `account.accounts_seen_at`. A time
before the stored one changes nothing. Without such a call, all other accounts are new.

**The open invites (P-249):** the list has the end of each invite and the name of its maker, and never the code. A canceled invite is
deleted, so its code gets the answer of an unknown code, after the same query. A registration at the same time comes completely before
the cancellation or completely after it.

**The own account:** these routes don't change it. So the administrator who makes a change always stays, and the instance always has an
active administrator. The changes run one after the other, so two administrators can't turn each other off.

**Who can register:** the mode is in the table `instance_settings` of `library`. `REGISTRATION_MODE` sets only the first value. A registration
reads the mode in its transaction, and a change waits for the registration that runs. So after the answer, no account comes with the rules of the old
mode. The open invites stay, and they work again in the mode `INVITE`.

**Off:**

- The sessions end at once, also the ones in use. A sign-in gets the same answer as for a wrong password.
- The friends see "not open at the moment", on this instance and on other ones. [What each action does](federation.md#what-each-action-does)
  has the details.
- An open password link is canceled. "Off" is the first reaction to a takeover, so an old link must not work after "on".
- The invites for the instance and the invite links for friends have no effect.
- After "on", all of this works as before, except the ended sessions and the canceled password link. Invites that didn't expire work again.

**Deletion:** only an account that is off can be deleted. So a reversible step is always before the one that nobody can reverse.

1. `library` deletes the account with its data in one transaction, and stores a row in `account_deletion`. From this moment, the account
   is gone for the user, the friends, and the administrator.
2. `federation` looks for these rows every 5 seconds. It ends the friendships and deletes its data of the account.
3. `federation` asks `catalog` for the manual records of the account (books, films, series, and games), and `library` for the ones that another account has.
4. `catalog` deletes the jobs, the other manual records, and the uploaded covers that no record uses.
5. `sync` deletes the imports of the account: the runs, the entries, and their private notes.
6. `library` deletes the row in `account_deletion`.

- Each step has no effect when it runs again. So after a crash or an outage, the next run starts at step 2 again.
  `ManagedAccountList.unfinishedDeletions` is the number of these rows.
- `federation` does this work because it is the only service that calls all other ones.
- `catalog`, `federation`, and `sync` keep the ID of the account for 1 day. It stops a call that started before the deletion.
- No new account can have the user name, because the friends on other instances trust the old one. `library` keeps only its SHA-256 hash.
  This name is reserved, but not anonymous: names are short, so a person with the database can find them with a list of words.
- A manual record that another account has stays, without its creator.

**The link for a new password:**

- `NewPasswordLink.link` is `<GATEWAY_PUBLIC_URL>/password#code=<code>`. The code has 256 random bits. `library` stores only its hash, so
  no later answer can show the link again. The browser doesn't send the part after the `#` to a server.
- It works one time, in 1 hour after its creation. A new link replaces the open one. A change of the own password and "off" cancel it.
- Its use sets the new password, ends all sessions, and leaves the letter for the user. It starts no session.
- A link that is unknown, used, replaced, canceled, or expired gets the same answer after the same work. The same applies when its
  account is off or deleted, also when the deletion happens during the call.
- An administrator who uses a link signs in as the user, and reads the books that no other route shows. The code can't prevent it. The old
  password stops working, and the user sees the time in `lastPasswordLinkUseAt`.
- An administrator can't make a link for the own account. The settings have the change of the own password.

### Source of a request

The gateway finds the source of each request, for the limits only:

- By default, it is the other end of the connection.
- `X-Forwarded-For` counts only when the other end is in `GATEWAY_TRUSTED_PROXIES`. The gateway reads the header from the end
  and stops at the first address that isn't a trusted proxy. A stranger can write only the entries before it.
- At a text that isn't an address, it stops too. The source is then the proxy that sent the text.
- `Forwarded`, `X-Real-IP`, and other headers have no effect. Caddy, nginx, and Traefik don't set `Forwarded`, and they can pass
  it on from a stranger.
- A trusted network has at least the prefix `/8` for IPv4 and `/16` for IPv6. So a mistake can't trust all addresses.
- The log has an error every 10 minutes while requests show a wrong setup: a private address that isn't trusted sends
  `X-Forwarded-For` (`Unknown proxy?`), or a trusted proxy sends a request with a password without a valid address (`Proxy without
  the address of its client`).
- An IPv4 address counts as one source. An IPv6 address counts as its network with 64 bits, and the network with 48 bits has an
  own limit. The federation port uses the same rule. An IPv4 address inside IPv6 counts as
  IPv4, also with the prefix `64:ff9b::/96` of NAT64.
- A source never appears in a log, a trace, or a metric, and no service writes it to a database. `library` keeps it in memory
  for at most 1 day, and the last sources of a user name for 30 days.

### Attempt limits

`library` counts the attempts, because it knows which ones fail. The gateway sends the source in the request. Registration and
the use of a password link have own counts.

| Limit | Sign-in and change of the password | Registration |
|---|---|---|
| One user name, all sources without the remembered ones | 10 in 15 minutes. A success deletes the count. | The same |
| One user name and one remembered source | 10 in 15 minutes. A success deletes the count. | |
| Failures of one source | 30 in 15 minutes | 20 in 1 hour. A wrong invite code and a user name that another account has are failures. |
| New accounts of one source | | 20 in 1 day |
| All attempts of one source, also the successful ones | 30 in 1 minute | The same |
| All attempts of the instance | 600 in 1 minute | The same |

The use of a password link has the limits of the first column, with the hash of its code in place of the user name. It has no
remembered sources.

- An IPv6 network with 48 bits has 5 times the limit of a source.
- `library` remembers the last 5 sources of each user name for 30 days after the last use: a registration, a sign-in, or the use of
  a session. A use counts when `library` stores a new end of the session, so at most every 5 minutes. At a remembered source, wrong
  passwords of a stranger don't lock the user out. The other limits still apply.
- A source isn't remembered in these cases, and then the user has the limit for all sources:
  - The place is new.
  - The user didn't use the app at this place for 30 days. A session that ends by itself is always such a case, because it ends after
    the same time.
  - `library` restarted, and the user didn't use a session at this place since then.
- A user with the same source as another one can find out that this source is remembered. Everybody else gets the same answers as
  without it.
- A success isn't a failure of the source. But it doesn't delete the other failures, because a stranger can have an own account.
- An attempt over a limit doesn't count. An attempt that fails because of the service, for example without a database, counts only
  for the limits of 1 minute. A canceled one counts.
- The time spans use a monotonic clock, so a change of the system time doesn't make a block longer.
- The limit of the instance protects the processor. One source can't reach it.
- The answer is the same for each limit, and for a user name that doesn't exist. It comes before the check of the account.
- Each count keeps at most 10,000 names or sources. Above it, the count forgets the one with the oldest last attempt.
- Requests without a source share one limit.

### Limit of public requests

The gateway counts the requests of a source that have no valid session. Each source has 300 at once and gets 5 more in each
second. An IPv6 network with 48 bits has 5 times as many. The answer is the same 429 `TOO_MANY_REQUESTS`.

| Request | Counts |
|---|---|
| `GET /instance`, `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/password-link`, `GET /.well-known/art-library` | Yes |
| A route with a session, and the cookie is wrong or its session ended | Yes. The check costs a transaction, so over the limit the gateway doesn't ask `library`. |
| A route with a session, without a cookie | No. It costs nothing. |
| A valid session | No |
| `GET /health`, `GET /ready` | No. A flood must not make a health check fail. |
| The files of the web app | No |

- 300 requests are two pages with 150 covers whose session ended.
- The gateway keeps the hashes of 10,000 tokens that were valid at their last use. They only skip the limit, and `library` still checks
  each request. So a stranger at the same address doesn't stop a user who is signed in, also not from signing out. A sign-in and a
  registration add the hash, and a sign-out deletes it. After a restart of the gateway, this needs one successful request.

### Library

All these routes need a session.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /library/wings` | | `Wings`: the wings that the account opened, in the order of the rooms, and the wings that it can still open | |
| `PUT /library/wings/{wing}` | | `Wings`. The new wing is the last room. For an open wing, nothing changes. | 404 `NOT_FOUND` |
| `PUT /library/wings` | `ReorderWingsRequest`: each open wing exactly once | `Wings` | 409 `WINGS_CHANGED` |
| `GET /library?wing={wing}` | `If-None-Match` with the tag of an earlier answer, optional | `Library`, or 304 when it is still the same | 404 `NOT_FOUND` |
| `POST /library/items?wing={wing}` | `AddItemRequest`. A game can have its main edition, and a target on a shelf can have a pose. | 201 `AddItemResponse` | 404 `EDITION_NOT_FOUND` (book), 404 `NOT_FOUND` (wing, shelf, or record of another kind), 409 `ALREADY_IN_LIBRARY`, 409 `SHELF_CHANGED` (the stack of the pose) |
| `PUT /library/items/{itemId}/place` | `MoveItemRequest`. It also takes an item out of the crate. `target.pose` lets the item stand, starts a stack, joins a stack, or turns the front cover to the reader. Without a pose, the item keeps it. | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_HAS_READS`, 409 `SHELF_CHANGED` (the stack of the pose, or `WISHLIST_CHANGED`), 400 `BAD_REQUEST` (`WRONG_TRAY`) |
| `POST /library/crate/items` | `PutInCrateRequest`: the item, and all items that the client knows in the crate | `LibraryChange` | 404 `NOT_FOUND`, 409 `CRATE_CHANGED`, 429 `CRATE_FULL` |
| `POST /library/crate/empty` | `EmptyCrateRequest`: at least one item of the crate. It is deleted for good. | `LibraryChange` | 409 `CRATE_CHANGED` |
| `DELETE /library/items/{itemId}` | Only for a new item on the cart. | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_NEW` |
| `PUT /library/items/{itemId}/status` | `SetStatusRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` |
| `PUT /library/items/{itemId}/format` | `SetFormatRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate) |
| `PUT /library/items/{itemId}/opinion` | `OpinionRequest`: the rating and the review of a book without a finished read (P-086). A request without a value crosses the opinion out. `shown` is the opinion that the user saw. | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY`, 429 `CROSSED_OUT_LIMIT` |
| `PUT /library/items/{itemId}/private-notes` | `PrivateNotesRequest`: at most 10,000 characters that only the owner reads (P-075). `null` or a blank text crosses the notes out. `shown` is the text that the user saw. | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate), 429 `CROSSED_OUT_LIMIT` |
| `POST /library/items/{itemId}/reads` | `ReadRequest`. `ratingQuarters` is the rating times 4, from 4 to 40. All values are optional. | 201 `AddReadResponse` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` |
| `POST /library/items/{itemId}/opinion/finish`, and `.../seasons/{season}/opinion/finish` | `FinishOpinionRequest`: the new line, and the opinion that the user saw in `shown`. The opinion becomes the line and leaves no crossed-out line. | 201 `AddReadResponse` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY`, 429 `CROSSED_OUT_LIMIT` |
| `PUT /library/reads/{readId}` | `UpdateReadRequest`: the new values, and the values that the user saw in `shown` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate), 429 `CROSSED_OUT_LIMIT` |
| `POST /library/items/{itemId}/seasons/{season}/reads` | `ReadRequest`: a line on the card of one season of a series. 0 is the specials. | 201 `AddReadResponse` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY`, also for another kind |
| `PUT /library/items/{itemId}/seasons/{season}/opinion` | `OpinionRequest`: "Not finished", the rating and the review of a season that isn't finished | `LibraryChange` | As above, and 429 `CROSSED_OUT_LIMIT` |
| `PUT /library/items/{itemId}/seasons/{season}/private-notes` | `PrivateNotesRequest` | `LibraryChange` | As above, and 429 `CROSSED_OUT_LIMIT` |
| `PUT /library/items/{itemId}/seasons/{season}/episodes` | `SetEpisodesRequest`: the number of episodes seen, and the number that the user saw before | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY`, 409 `ITEM_CHANGED` |
| `PUT /library/items/{itemId}/total-minutes` | `SetTotalMinutesRequest`: the own total of a game, or `null` for the sum of the plays | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY`, 409 `ITEM_CHANGED` |
| `PUT /library/items/{itemId}/copies` | `SetCopiesRequest`: the main edition of a game, and the other copies | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate, or a copy of another kind), 409 `ITEM_CHANGED` |
| `PUT /library/items/{itemId}/cover-crops` | `SetCoverCropsRequest`: all parts of the cover that the item shows, with the key of their picture. `null` deletes them. | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate, a part for the lid of a book or a game, or a part for the front of a case of anything else than a series) |
| `POST /library/reads/{readId}/cross-out` | | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate), 429 `CROSSED_OUT_LIMIT` |
| `POST /library/crossed-out/{lineId}/restore` | | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate, and for a read or an opinion also the cart) |
| `DELETE /library/crossed-out/{lineId}` | | `LibraryChange`. The line is deleted for good. | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate) |
| `POST /library/shelves?wing={wing}` | `CreateShelfRequest` | 201 `CreateShelfResponse` | 404 `NOT_FOUND` (wing) |
| `PUT /library/shelves/{shelfId}/name` | `RenameShelfRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `PUT /library/shelves/{shelfId}/index` | `MoveShelfRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `PUT /library/shelves/{shelfId}/items` | `ReorderShelfRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `SHELF_CHANGED` |
| `POST /library/shelves/{shelfId}/remove` | `DeleteShelfRequest`: the shelf that gets the books, and all old labels that the client knows | `LibraryChange` | 404 `NOT_FOUND`, 409 `SHELF_NOT_DELETABLE`, 409 `OLD_SHELVES_CHANGED`, 429 `OLD_SHELF_LIMIT` |
| `POST /library/shelves/{shelfId}/restore-order` | | `LibraryChange` | 404 `NOT_FOUND`, 409 `SHELF_CHANGED` |
| `POST /library/old-shelves/{oldShelfId}/restore` | `RestoreShelfRequest`: the place, optional, and all old labels that the client knows | `LibraryChange` | 404 `NOT_FOUND`, 409 `OLD_SHELVES_CHANGED` |
| `POST /library/old-shelves/{oldShelfId}/discard` | `DeleteOldShelfRequest`: all old labels that the client knows | `LibraryChange` | 404 `NOT_FOUND`, 409 `OLD_SHELVES_CHANGED` |
| `POST /library/statuses?wing={wing}` | `CustomStatusRequest` | 201 `CreateCustomStatusResponse` | 404 `NOT_FOUND` (wing), 429 `CUSTOM_STATUS_LIMIT` |
| `PUT /library/statuses/{statusId}` | `CustomStatusRequest` | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/statuses/{statusId}/cut` | `DeleteCustomStatusRequest`: the replacement, and all cut statuses that the client knows | `LibraryChange` | 404 `NOT_FOUND`, 409 `CUT_STATUSES_CHANGED`, 429 `CUT_STATUS_LIMIT` |
| `POST /library/cut-statuses/{cutStatusId}/restore` | `CutStatusRequest`: all cut statuses that the client knows | `LibraryChange` | 404 `NOT_FOUND`, 409 `CUT_STATUSES_CHANGED`, 429 `CUSTOM_STATUS_LIMIT` |
| `POST /library/cut-statuses/{cutStatusId}/discard` | `CutStatusRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `CUT_STATUSES_CHANGED` |
| `POST /library/deliveries?wing={wing}` | `CreateDeliveryRequest`: a key of the client, and 1 to 500 lines of 1 to 40 characters. The same key gives the same delivery. | 201 `CreateDeliveryResponse` | 429 `DELIVERY_FULL` |
| `PUT /library/deliveries/{deliveryId}/lines` | `SettleDeliveryRequest`: what the search found, or corrected texts | `LibraryChange` with the found records | 404 `NOT_FOUND`, 404 `EDITION_NOT_FOUND`, 409 `DELIVERY_CHANGED` |
| `POST /library/deliveries/{deliveryId}/stop` | Ends the search | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/deliveries/{deliveryId}/later` | The delivery goes behind the others | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/deliveries/{deliveryId}/take` | `TakeFromDeliveryRequest`: the lines that get a place, the place, a tray for each line that goes to the wishlist, and `canComeBack` | `TakeFromDeliveryResponse`: the change, and the lines whose record was here already | 404 `NOT_FOUND`, 409 `DELIVERY_SEARCHING`, 409 `DELIVERY_CHANGED` (a line is gone, or `WISHLIST_CHANGED`), 429 `CRATE_FULL` |
| `POST /library/deliveries/{deliveryId}/bring-back` | The things that can come back wait again | `LibraryChange` | 404 `NOT_FOUND`, 409 `DELIVERY_CHANGED` |
| `POST /library/deliveries/{deliveryId}/finish` | Ends the way back | `LibraryChange` | 404 `NOT_FOUND` |
| `POST /library/deliveries/{deliveryId}/drop` | `DropDeliveryLinesRequest`: the lines that the user saw and gives up | `LibraryChange` | 404 `NOT_FOUND`, 409 `DELIVERY_CHANGED` |

`Library` has the ID of its account in `accountId`. Another tab of the browser can sign in another account, so a client
compares the ID with the account that it shows. `LibraryChange` has no account ID.

- `{wing}` is `BOOKS`, `VIDEO`, or `GAMES`.
- A new account has no wing (P-163). A client that finds no wing in `GET /library/wings` lets the user open the first one.
- **One answer for each wing that isn't there.** A name that doesn't exist, no name, a wing that the instance doesn't have, and a wing that the account
  didn't open have the same status, code, and text: 404 `NOT_FOUND`. `WingsApiSuite` and `LibraryRoutesTest` compare them.
- A route with the ID of an item, a shelf, a status, or a line has no wing, because the entity knows its wing. `LibraryChange.wing` names it.
- A book has its record in `editions`. Films, series, and games have theirs in `records`.
- The setting `LIBRARY_OPEN_WINGS` of `library` is the only list of the wings of an instance. `GetInstanceInfo` tells it to the other services. `gateway`
  asks for each request about records. `federation` asks at its start and then every minute.

### Books and covers

All these routes need a session.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /books/lookup` | Query: `isbn` | `BookResponse` | 400 `INVALID_ISBN`, 404 `EDITION_NOT_FOUND` |
| `GET /books/search` | Query: `query`, `limit` (1 to 50, default 20) | `BookSearchResponse` | |
| `POST /books/import` | `ImportBookRequest` | `BookResponse` | 404 `EDITION_NOT_FOUND`, 409 `SOURCE_NOT_CONFIGURED` |
| `POST /books/manual` | `ManualBookRequest` | 201 `BookResponse` | 409 `COVER_NOT_FOUND`, 429 `TOO_MANY_REQUESTS` |
| `PUT /books/manual/{editionId}` | `ManualBookRequest` | `BookResponse` | 403 `FORBIDDEN`, 404 `EDITION_NOT_FOUND`, 409 `COVER_NOT_FOUND` |
| `POST /books/batch` | `StartBookBatchRequest` | 201 `BookBatch` | 400 `INVALID_ISBN`, 429 `TOO_MANY_REQUESTS` |
| `GET /books/batch` | | `BookBatchesResponse` | |
| `GET /books/batch/{batchId}` | Query: `cursor`, optional | `BookBatch` | 404 `NOT_FOUND` |
| `POST /books/batch/{batchId}/cancel` | | `BookBatch` | 404 `NOT_FOUND` |
| `POST /covers` | The bytes of the image, with its content type | 201 `RecordCover` | 400 `INVALID_COVER`, 429 `TOO_MANY_REQUESTS` |
| `GET /covers/{key}` | Query: `size` (`small`, `medium`, or `large`, default `large`) | The bytes of the image | 404 `NOT_FOUND` |

- `BookBatch` has the state of a [job](#batches-of-isbns) and one result for each different ISBN. While the state is
  `RUNNING`, a client asks for the job every 2 seconds. An edition can get its cover after it is `FOUND`. No more covers
  come when `coversSettled` is true.
- With `cursor` from the last answer, `BookBatch` has only the results that changed. An unknown cursor gives all results.
- `StartBookBatchRequest.key` is optional: 1 to 64 letters, digits, underscores, and hyphens. A second request with the same
  key returns the same job with 201.
- `BookBatchesResponse` has the jobs of the last 24 hours without their results, newest first.
- For `POST /books/batch`, `TOO_MANY_REQUESTS` means that too many jobs run. One wrong ISBN rejects the complete list, and
  the message has the ISBN.
- When the connection breaks during `POST /covers`, the gateway doesn't send the incomplete image to the catalog.
- For `POST /covers`, each refusal has an `ApiErrorReason`, and the reader sees a sentence for each one (P-273):

  | HTTP status | `ApiErrorReason` | Rule |
  |---|---|---|
  | 400 | `COVER_EMPTY` | The file has at least one byte. |
  | 400 | `COVER_INCOMPLETE` | The complete file arrives. |
  | 400 | `COVER_NOT_READABLE` | The file is an image of the type in the request, and it isn't damaged. |
  | 400 | `COVER_TOO_MANY_PIXELS`, `COVER_TOO_NARROW`, `COVER_TOO_MANY_SCANS`, `COVER_ANIMATED` | The rules of [Cover files](#cover-files) |
  | 413 | `COVER_TOO_LARGE` | The file has at most 2 MiB. |
  | 415 | `COVER_WRONG_TYPE` | The type is JPEG, PNG, or WebP. |
  | 429 | `COVERS_TOO_FAST` | An account sends at most 60 covers at once and 2 in a second. |
  | 429 | `COVERS_OF_THE_DAY` | An account adds at most 500 covers in 24 hours. The administrator can change the number. |
  | 429 | `COVERS_IN_WORK` | The catalog converts the image in 8 seconds. |
- `RecordCover` has one address for each [size](#cover-files): `smallUrl`, `mediumUrl`, and `coverUrl` for `large`. The
  gateway returns the path `/api/v1/covers/{key}`, with the query for a smaller size. A client uses the addresses
  without changes. A client that isn't a page of the gateway adds the origin of the gateway.
- When the JSON has no `smallUrl` or no `mediumUrl`, the client uses `coverUrl`.
- `GET /covers/{key}` returns the headers `Cache-Control: private, max-age=31536000, immutable`,
  `ETag: "{key}-{size}"`, and `X-Content-Type-Options: nosniff`.
- A fallback has the header `Cache-Control: private, max-age=60` and no `ETag`, so the browser soon asks for the smaller
  image again.

### Films, series, and games

All these routes need a session. The types are in `api.records`. One route is for all three kinds: `details.type` in the JSON is `FILM`, `SERIES`,
or `GAME`.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /records/search` | Query: `kind`, `query`, `year` (optional), `limit` (1 to 50, default 20) | `RecordSearchResponse` | |
| `GET /records/{recordId}` | | `RecordResponse` | 404 `NOT_FOUND` |
| `POST /records/manual` | `ManualRecordRequest` | 201 `RecordResponse` | 409 `PLATFORM_CODE_USED`, 409 `COVER_NOT_FOUND` |
| `PUT /records/manual/{recordId}` | `ManualRecordRequest` | `RecordResponse` | 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `PLATFORM_CODE_USED`, 409 `COVER_NOT_FOUND` |
| `GET /records/platforms` | | `OwnPlatformsResponse` | |

- A kind whose wing the instance doesn't have doesn't exist: each route answers 404 `NOT_FOUND`. See `LIBRARY_OPEN_WINGS` in [Library](#library).
- `RecordLimits` and `validateManualRecord` in `shared/domain` have the limits of the values. The body has at most 512 KiB.
- A series is one record with all its seasons (P-146). An update sends all seasons again.
- `GamePlatform` and `GameStore` in `shared/domain` are the list of the platforms with their codes (P-150). For a platform that isn't in the list,
  the user writes a name and a code. One code is one platform for each user, else the answer is `PLATFORM_CODE_USED`.
- The search ignores case, accents, and punctuation (`searchText` in `shared/domain`).
- `hasSource` in the answer of the search is `false` when no outside source has the kind. No kind has one yet.

Rules against misuse, each with its tests:

| Rule | Where |
|---|---|
| The search finds records from sources and the user's own records by hand. It never finds the ones of another user, because they would show what somebody else has. | `RecordRepository.visibleTo` |
| No answer has the creator of a record, or a hint that somebody else has it. An entry by hand always makes a new record. | `records.proto`, `RecordsRoutesTest.answerHasNoAccount` |
| Only the creator can change a record. | `RecordService.updateManual` |
| All routes together, with `POST` and `PUT /books/manual`: 60 requests at once and 2 in a second (`GATEWAY_RECORD_REQUESTS_PER_SECOND`) for each account. Above it, the answer is 429. | `AccountRequestLimits` |
| 500 new records in 24 hours for each account (`CATALOG_MAX_NEW_RECORDS_PER_DAY`), together with the books by hand. Above it, the answer is 429. Calls at the same time can't pass the limit together. | `requirePlaceToday` in `NewRecords.kt` |
| No field is an address that the server reads. A poster comes only from `POST /covers`, with its limits. The rules of [Cover files](#cover-files) are for the addresses from sources, and the table has a check: a record by hand has no such address. | `SourceHttp`, `V6__films_series_games.sql` |

### Friends and visits

All these routes need a session. The types are in `api.friends`. [Friends and federation](federation.md) has the rules.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /friends` | | `Friends` | |
| `POST /friends/requests` | `SendFriendRequest` | `Friends` | 400 `INVALID_ADDRESS`, 403 `FEDERATION_NOT_ALLOWED`, 409 `ALREADY_FRIENDS`, 409 `ADDRESS_BLOCKED`, 409 `LOCK_CHANGED`, 429 `TOO_MANY_REQUESTS` |
| `DELETE /friends/requests/{requestId}` | | `Friends` | 404 `NOT_FOUND`, 409 `ALREADY_FRIENDS` |
| `POST /friends/letters/{letterId}/accept` | `AcceptLetterRequest` | `Friends` | 403 `FEDERATION_NOT_ALLOWED`, 404 `NOT_FOUND`, 409 `CONFLICT` (not a request), 409 `LOCK_CHANGED`, 429 `TOO_MANY_REQUESTS` |
| `POST /friends/letters/{letterId}/decline` | | `Friends` | 404 `NOT_FOUND` |
| `DELETE /friends/{friendId}` | | `Friends` | 404 `NOT_FOUND` |
| `PUT /friends/{id}/lock` | `ConfirmLockRequest` | `Friends` | 404 `NOT_FOUND`, 409 `LOCK_CHANGED` |
| `POST /friends/invites` | | 201 `FriendInvite` | 429 `TOO_MANY_REQUESTS` |
| `DELETE /friends/invites/{inviteId}` | | `Friends` | 404 `NOT_FOUND`, 409 `INVITE_USED` |
| `POST /friends/blocks` | `AddBlockRequest` | `Friends` | 400 `INVALID_ADDRESS`, 429 `TOO_MANY_REQUESTS` |
| `DELETE /friends/blocks/{blockId}` | | `Friends` | 404 `NOT_FOUND` |
| `GET /friends/{friendId}/library?wing={wing}` | Query: `version` or `page`, both optional | `VisitPage` | 404 `NOT_FRIENDS`, 409 `FRIEND_PAUSED`, 409 `FRIEND_LOCK_CHECK`, 409 `FRIEND_INCOMPATIBLE`, 409 `FRIEND_LIBRARY_CHANGED`, 409 `FRIEND_LIBRARY_TOO_LARGE`, 503 `FRIEND_OFFLINE` |
| `GET /friends/{friendId}/items/{itemId}/cover` | Query: `size`, as for `GET /covers/{key}` | The bytes of the image | 404 `NOT_FOUND`, 409 `FRIEND_PAUSED`, 503 `FRIEND_OFFLINE` |
| `POST /friends/{friendId}/items/{itemId}/cover/copy` | | 201 `RecordCover` | 400 `INVALID_COVER`, 404 `NOT_FOUND`, 409 `FRIEND_PAUSED`, 429 `TOO_MANY_REQUESTS`, 503 `FRIEND_OFFLINE` |
| `GET /library/sharing` | | `SharingSettings` | |
| `PUT /library/sharing` | `SharingSwitches` | `SharingSettings` | |
| `PUT /library/sharing/wings/{wing}` | `SetWingSharedRequest` | `SharingSettings` | `404` with the code `NOT_FOUND` |
| `DELETE /library/sharing/letter` | | `SharingSettings` | |
| `POST /library/export` | `ExportRequest` | A ZIP file, as a stream | 409 `EXPORT_TOO_LARGE`, 429 `TOO_MANY_REQUESTS`, 503 `SERVICE_UNAVAILABLE` |
| `PUT /library/items/{itemId}/hidden` | `SetHiddenRequest` | `LibraryChange` | 404 `NOT_FOUND`, 409 `ITEM_NOT_IN_LIBRARY` (crate) |

- Each change of the friends returns the complete new `Friends`, so a client needs no rule to apply a change.
- **P-046:** `POST /friends/requests` returns no error for an unknown user, an instance that doesn't answer, a block by the
  other user, a full list of requests, or a wrong invite code. The answer and its time are the same as for a delivered
  request. `SentRequest` has no field for a reason. Each error comes from the data or the rules of the own side.
- `POST /library/export` returns everything of the own account. The files are in [Export](media-model.md#export). It has `Content-Disposition: attachment` and
  no length. An account can start one export in a minute. A failure after the first byte breaks the connection.
- `{id}` in `PUT /friends/{id}/lock` is the ID of a friend or of a sent request.
- The body of a request has the secret code of an invite, never the URL. The gateway doesn't log it.
- The first page has `room`: the shelves with their numbers of items. `room` is absent when `version` is the current one. A `version` that the
  gateway can't read is an unknown version, not an error. `GET /friends/{friendId}/library` returns `Cache-Control: no-store`.
- Each page except the last one has `nextPage`, the value of `page` for the next request. After 409 `FRIEND_LIBRARY_CHANGED`, start again without
  `page`. A `page` that the gateway can't read has this answer too. `VisitApi.visit` in `shared/client` does all of this. See
  [The pages of a visit](federation.md#the-pages-of-a-visit).
- `room.wings` has the rooms that the friend shows, in the friend's order. A `wing` that isn't in it has an empty room, also a missing or an unknown name. The answer
  is never 404 `NOT_FOUND`, because this would tell the reader more than the list (P-046).
- When the browser closes the connection during a visit or during the cover of a friend, the gateway stops the call at once.
- A body with at most 64 KiB is complete before its answer starts. When it fails, the browser gets the status, the headers, and the end of the
  connection. A cover of a friend is different: its route reads such a body itself and answers with a normal error (P-197). When a larger body or one without a length fails, the gateway closes the connection first, so that Ktor can't end the answer like a complete one.
  `BodiesInParts.kt` does both for all routes.
- A friend on another instance uses the same routes. `federation` makes the call, checks the answer, and stores nothing of it. The browser never
  contacts the other instance.
- A visit answer has only addresses of the route for the covers of a friend, never `/covers/{key}`.
- An item without a record in the catalog is absent from a visit. The own library shows a placeholder for it.
- An accepted request keeps its ID: the ID of a sent request or of a letter becomes the ID of the friend.
- `NOT_FRIENDS` is the same for an unknown ID, an ended friendship, and a friend whose instance doesn't know the friendship.
- The cover returns `Cache-Control: private, max-age=900`, or `max-age=60` for a fallback, `X-Content-Type-Options: nosniff`,
  and no `ETag`. An `ETag` with the key would be a hash of the image. `VisitedCover` has the path of this route for each size.
- `LibraryItem` has `hidden` for the owner. `VisitedItem` has no such field.

| gRPC answer of `federation` | HTTP |
|---|---|
| `closed` with `NOT_FRIENDS` | 404 `NOT_FRIENDS` |
| `closed` with `PAUSED` | 409 `FRIEND_PAUSED` |
| `closed` with `INCOMPATIBLE` | 409 `FRIEND_INCOMPATIBLE` |
| `closed` with `TOO_LARGE` | 409 `FRIEND_LIBRARY_TOO_LARGE` |
| `closed` with `OFFLINE` or an unknown reason | 503 `FRIEND_OFFLINE` |
| `closed` with `CHANGED` | One more call. After a second one, or when the time ends during the second call: 503 `FRIEND_OFFLINE`. |
| The status `UNAVAILABLE` for the library | 503 `SERVICE_UNAVAILABLE` |
| `SendRequest`: `INVALID_ARGUMENT` | 400 `INVALID_ADDRESS`. The gateway checks the form of the invite before the call: 400 `BAD_REQUEST`. |
| `AddBlock`: `INVALID_ARGUMENT` | 400 `INVALID_ADDRESS` |
| `SendRequest`: `FAILED_PRECONDITION` | 409 `ADDRESS_BLOCKED` |
| `SendRequest`, `CancelRequest`: `ALREADY_EXISTS` | 409 `ALREADY_FRIENDS` |
| `SendRequest`, `AcceptLetter`: `PERMISSION_DENIED` | 403 `FEDERATION_NOT_ALLOWED` |
| `SendRequest`, `AcceptLetter`, `ConfirmNewLock`: `ABORTED` | 409 `LOCK_CHANGED` |
| `ReadFriendCover`: `FAILED_PRECONDITION` | 409 `FRIEND_PAUSED` |
| `ReadFriendCover`: `UNAVAILABLE`, also when `federation` itself isn't available | 503 `FRIEND_OFFLINE` |
| `ReadFriendCover`: `ABORTED` or another failure after the header, cover with at most 64 KiB | 503 `FRIEND_OFFLINE`, the same answer for each cause and as for `UNAVAILABLE` (P-197) |
| `ReadFriendCover`: the same, larger cover | The answer has started, so the gateway breaks it, and the browser keeps no incomplete image. |

The logs, the traces, and the metrics of the gateway have no ID of a friend or of an item of a friend (P-049). They have
the route template, for example `/api/v1/(session)/friends/{friendId}/library`, and no query, because the version of a room
shows whose room it is. All other routes have the same rule, see [Observability](#observability). `FriendPrivacyTest` checks all
routes. Ktor logs the complete path of a failure after the start of an answer, so the gateway logs such a failure itself.

### Federation settings

All these routes need the session of an administrator. Another account gets 403 `FORBIDDEN` with the same text for each route and
each body. The types are in `api.federation`.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /admin/federation` | | `FederationSettings` | |
| `PUT /admin/federation/mode` | `SetFederationModeRequest` | `FederationSettings` | 409 `CONFLICT`: `NO_DOMAIN` |
| `POST /admin/federation/rules` | `AddInstanceRuleRequest` | `FederationSettings` | 429 `TOO_MANY_REQUESTS` |
| `DELETE /admin/federation/rules/{ruleId}` | | `FederationSettings` | 404 `NOT_FOUND` |
| `GET /admin/federation/accounts` | | `AccountFederationList` | |
| `PUT /admin/federation/accounts/{accountId}` | `SetAccountFederationRequest` | `AccountFederationList` | 404 `NOT_FOUND` |
| `POST /admin/federation/key/rotation` | `StartKeyRotationRequest` | `FederationSettings` | 409 `CONFLICT` with a [reason](#reasons-of-a-refusal): `NO_DOMAIN`, `MODE_OFF`, `KEY_CHANGED`, `DOCUMENT_NOT_LOADED`, `DOCUMENT_HAS_OTHER_KEY`, `KEY_FILE_WRONG` |
| `POST /admin/federation/key/rotation/finish` | `FinishKeyRotationRequest` | `FederationSettings` | 409 `CONFLICT`: `NO_DOMAIN`, `NO_ROTATION`, `KEY_CHANGED` |
| `PUT /admin/federation/key/backup` | `ConfirmKeyBackupRequest` | `FederationSettings` | 409 `CONFLICT`: `NO_DOMAIN`, `KEY_CHANGED`, `KEY_FILE_WRONG` |
| `POST /admin/federation/self-test` | | `SelfTestReport` | 409 `CONFLICT`: `NO_DOMAIN`, 429 `TOO_MANY_REQUESTS` (another one runs, or 5 started in 10 minutes) |

- `StartKeyRotationRequest.keyId` is the current key that the administrator sees. So a second click makes no second key.
- The self-test has its own time limits: 35 seconds for the browser and 30 seconds for the call to `federation`. It has no
  parameter for a target.
- After the first start with a domain, the mode is `OFF` until the administrator changes it. The self-test works in this mode.
- `FederationSettings.ownKeyRejected` is true when each known instance rejects the signatures of this one. The own key can be a replaced one.
  `ownKeyRejectedSince` has the first day of this state, without a time.
- `FederationSettings.proxy` comes from the gateway: what it saw in the last hour about the reverse proxy in front of the web app.
- `federation` doesn't know the roles. Only `withAdministrator` in the gateway checks them.

#### Reasons of a refusal

`ApiError(code, message, reason, values)` says why the server refused a request. The app makes the sentence from `code`,
`reason`, and `values`. It never shows `message`, which is English text for `curl` and for the logs.

- `reason` tells the causes of one code apart. It is absent when the code says enough.
- `values` has the numbers and the names for the sentence: `value` (the name of the wrong value, `ValueName`), `min`, `max`, and
  `itemKind`. It has no free text. A limit such as `CRATE_FULL` has `max` without a reason.
- A reason tells no more than the user can already know. These answers have no reason: a login, an invite code, a password link,
  a wing that the account doesn't have, a visit, and the library of another user.
- An app that doesn't know the reason uses the text of the code.

| `ApiErrorReason` | Cause |
|---|---|
| `NO_DOMAIN` | The instance has no domain |
| `MODE_OFF` | The contact with other instances is off, so nobody can load the new key |
| `KEY_CHANGED` | The key in the request isn't the current one. Another tab changed it. |
| `DOCUMENT_NOT_LOADED` | This instance can't load its own published document |
| `DOCUMENT_HAS_OTHER_KEY` | The published document doesn't have the current key |
| `KEY_FILE_WRONG` | The key file doesn't have the current key |
| `NO_ROTATION` | No rotation waits |
| `TOO_SHORT`, `TOO_LONG` | `value` has fewer characters than `min`, or more than `max` |
| `OUT_OF_RANGE` | The number or the date in `value` isn't between `min` and `max` |
| `WRONG_CHARACTER`, `WRONG_FORMAT` | `value` has a character that it can't have, or isn't written as such a value |
| `DUPLICATE` | A list has the same `value` two times |
| `OTHER_INSTANCE` | The invite link works only on the library that made it |
| `ITEM_IN_CRATE` | The item is in the crate |
| `WRONG_KIND` | An item of the kind `itemKind` can't have this value |
| `ITEM_HAS_LINES`, `ITEM_HAS_EPISODES`, `ITEM_HAS_PLAY_TIME` | The user did something with the item, so it can't move to the cart |
| `LAST_SHELF`, `SHELF_HAS_ITEMS` | The shelf can't go away |
| `STATUS_NOT_IN_WING` | Not each item of this wing can have the status |
| `WISHLIST_CHANGED` | Another device changed the trays of the wishlist |
| `WRONG_TRAY` | The item can't go to this tray, for example because its place is a shelf |
| `OTHER_CREATOR` | Another account wrote the edition or the record |
| `RECORDS_OF_THE_DAY` | The account wrote `max` records in 24 hours |
| `COVERS_OF_THE_DAY` | The account added `max` covers in 24 hours |
| `COVER_EMPTY`, `COVER_TOO_LARGE`, `COVER_TOO_NARROW`, `COVER_ANIMATED`, `COVER_TOO_MANY_PIXELS`, `COVER_TOO_MANY_SCANS` | The picture can't be a cover |
| `OWN_ADDRESS`, `OWN_DOMAIN` | The address is the one of the user, or the domain is the one of this instance |
| `LETTER_IS_NO_REQUEST` | The letter has nothing to accept |
| `REQUESTS_OF_THE_DAY`, `FRIENDS_FULL`, `INVITES_FULL`, `BLOCKS_FULL`, `RULES_FULL` | The user or the instance has `max` of them |
| `SELF_TEST_RUNS` | Another self-test runs |
| `OWN_ACCOUNT`, `ACCOUNT_IS_OFF`, `ACCOUNT_IS_ACTIVE` | The administrator can't do this with the account |

A service sends the reason in the gRPC trailer `art-library-refusal`, and the values in `art-library-refusal-value`, `-min`, `-max`, and
`-item-kind`. `Refusal` has them. `RefusalReason` has the same names as `ApiErrorReason`. The gateway ignores an unknown value.

Another instance never sends such a reason to the app. Its calls have their own closed list in the trailer `art-library-reason`
([federation.md](federation.md#rules-for-the-contract)), and `federation` turns each answer into a `RoomClosedReason` of this instance.

No answer has a friendship, a user of another instance, or the time of a contact (P-049, P-052).

`GET /.well-known/art-library` is outside `/api/v1` and needs no session. It returns the instance document as JSON. When
federation is off or the instance has no account, it returns 404 without the reason. When `federation` isn't available, it
returns 503.

### Health routes

`GET /health` and `GET /ready` need no session. [Health](#health) describes them.

## Contract rules

The `.proto` files have the rules and the errors of each call. The suites in `shared/client-testing` check
the same rules through the client API. They run on the in-memory gateway in `shared/client`, and on the real services
in `services/all-in-one`. The tests of `library` and `catalog` must check the rules too.

### Who checks what

| Layer | Checks |
|---|---|
| View model | The values, with the functions in `shared/domain`, to show an error while the user types |
| Gateway | The session, the JSON, and the values, with the same functions. It also checks that the edition of a new item exists. |
| `library`, `catalog` | The values again, then the IDs, then the business rules |

- When several errors apply, the order is: session, values, IDs, state.
- A login doesn't check the limits of the values. A value out of the limits returns
  `INVALID_CREDENTIALS`.
- A blank optional text means "not set" and isn't an error: subtitle, publisher, publication date, language, ISBN,
  cover key, invite code, review, and the query parameter `moveItemsTo`.

### Failed calls

- Only a status of 400 to 499 means that nothing changed.
- After any other failure, the result of a change is unknown: no complete response, a status of 500 or higher,
  or a successful response that the client can't read. The client loads the library again.
- The client never sends a `POST` again automatically.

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
| Move from a shelf to the cart | None. Rejected when the item has a read or an opinion (T-041, T-103), also of one season, an episode seen, or an own total of the hours. |
| Move between shelves or inside a list | No change |
| Put an item into the crate | No change. An item from the cart still has none. |
| Move from the crate to a shelf | No change. An item without a status gets unread. |
| Move from the crate to the cart | None. Rejected as from a shelf. |
| Add a read when the status is unread or reading | Read |
| Add a line of one season, or punch an episode | No change |
| Add a read when the status is another one | No change |
| Change a read, cross it out, or write it again | No change |
| Set, change, cross out, or write again the opinion or the private notes | No change |
| Delete a custom status | The built-in status that the user selects |

The format, the copies, and the position (standing, in a stack, or face-out) stay in all these actions.

### The crate

An item has one of three places: a shelf, the cart, or the crate (P-116). A book in the crate waits there without a time limit. It is out of the
library at once, but it keeps its status, reads, opinion, format, private notes, crossed-out lines, and the mark "hidden".

| | A book in the crate |
|---|---|
| `Library.items`, `shelves`, `cart` | They don't have it. So each count, search, and layout ignores it. |
| `Library.crate` | It has the complete book for the owner, the oldest one first, and its old place in `from`. `Library.editions` has its edition. |
| A friend, another instance | As a deleted book, see [Hidden data](federation.md#hidden-data) |
| The same edition again | 409 `ALREADY_IN_LIBRARY`. The card catalog and a copy of a friend's book say that the book is in the crate. |
| A change of the book, its opinion, or its reads | 409 `ITEM_NOT_IN_LIBRARY`. Only a move, or emptying the crate, accepts it. |
| The deletion of a custom status | It gets the replacement, as the other books. |

**The old place.** `CratedBook.from` is a target for `PUT …/place`. The rules for a book whose old place changed:

| The old place | `from` | The move puts the book |
|---|---|---|
| The shelf or the cart is as before | The place with the old index | To the same position |
| Another book is at the position now | The same | To the position. The other books move by one. |
| The list has fewer books now | The same | To the end |
| The shelf is deleted, and its books went to another shelf | The other shelf, with an index after the end | To the end of this shelf |
| The shelf was empty when the user deleted it | Absent | The user selects a shelf. The client has no default. |

**The two checks of a client.** `PutInCrate` has the items that the client knows in the crate, and `EmptyCrate` has the items that the user saw. When the
crate has other ones, the answer is `CRATE_CHANGED`, and nothing changes. So no book falls that the user didn't see, and two devices together can't
fill the crate above its space. An item that comes into the crate during `EmptyCrate` stays.

**The space.** Only the client knows the sizes of the books, from their editions. `CrateShape` in `shared/client` has the inner width, and `arrange`
computes the place of each book. The server has only a limit against a wrong client, `CRATE_MAX_BOOKS`.

**Emptying the crate** deletes the items with their reads, opinions, private notes, and crossed-out lines. The editions, also the ones by hand with their covers, stay in
`catalog` (P-128).

`DELETE /library/items/{itemId}` deletes an item of any wing at once, but only an untouched one on the cart: it has no read, opinion, private note, crossed-out line, or progress. The
notes of a season count too. It is for a copy that the reader takes out of the bag again. Each other item goes through the crate, so `ITEM_NOT_NEW` protects the words of the reader.

### Deliveries

A delivery is a list of new things that waits until the user gives each thing its place (P-239). [The porter's trolley](delivery-trolley.md#3-the-state-a-book-waits-for-a-place) has
the plan, and `library.proto` has the rules of each call. In the book room, a card on the bookcase stands for the lists that wait, and the trolley brings their books. The film room shows no delivery yet.

- A waiting thing is a line of `Library.deliveries` and no item. So no rule for items needs an exception for it.
- `Delivery.ready` is false until the first search is complete or the user stops it (P-271). Before that, nothing can get a place.
- The client searches with a job for many ISBNs and sends the results. The lines are on the server before the search starts, so the next page goes on after a page closes. While no page is open, nobody searches.
- The deliveries have an order, the oldest first. "Later" makes one the last one (P-267).
- With `canComeBack`, the lines stay as `TAKEN` with their item. Each change of the item ends the way back for its line (P-269). `Libraries.change` has the rule for all calls, so a new call can't forget it.
- `Library.linesHereAlready` in `shared/api` finds the things that the user has already. The server skips them in a take.
- Limits: 500 lines in one list, and 2,000 lines in the deliveries of one wing. A delivery writes no record, so it doesn't count for the 500 new records of a day.

### Crossed-out lines

A read, an opinion, or a private note that the user crosses out stays with its item, without a time limit (P-125). `LibraryItem.crossedOut` has these
lines, first the reads in the order of the card, and then the opinions and the notes with the last one first.

| Rule | Value |
|---|---|
| What it counts for | Nothing: no rating, no sorting, no status, no last read, and not the rule for the cart |
| Who gets it | Only the owner. For a friend, it is a deleted line, see [Hidden data](federation.md#hidden-data). |
| ID | Each crossing makes a new one, and a line never changes. So the ID says exactly which text the user saw, and "Rub it out" needs no other check. |
| Write it again | A read gets its old place among the reads with the same date. An opinion or a note changes its place with the one that is there now. |
| A book on the cart | It keeps its lines. Only a note can be written again there, because a book on the cart has no read and no opinion. |
| A book in the crate | It keeps its lines, and nobody can change them. |
| A save from another device | A save has the values that its user saw (`shown`). When other values are stored, the save keeps them as a crossed-out line in the same transaction. |
| Limit | 50 lines for one item (`CARD_MAX_CROSSED_OUT_LINES`). Above it, the call fails and changes nothing, also a save that would have to keep a text. |
| End | "Rub it out", the end of the item, or the end of the account |

### Changes

Each call that changes the library returns a `LibraryChange` with each changed entity and each changed
list. The client applies it with `Library.with`.

- Each wing of an account has a revision. It starts at 0, and each successful change of the wing increases it by 1.
- `Library.with` applies only the change of the same wing with the next revision. For all other changes it returns
  `ReloadNeeded`, for example when another device changed the library.
- A view model sends the changes one at a time. It loads the library again after `ReloadNeeded`.
- A change of a manual edition doesn't change the revision, because the edition is in the catalog.

### Editions

- An item has only the ID of its edition. `Library` has the editions in a separate list.
- For `GET /library`, the gateway gets the editions with `GetEditions`, at most 500 in one call. When the
  catalog isn't available, the answer is 503.
- An edition that the catalog doesn't have is absent from the list. The gateway logs an error, and the
  client shows a placeholder for the item.
- For a new item, the gateway gets the edition before it calls `AddItem`. The `LibraryChange` has this
  edition. All other changes have no editions, so the gateway doesn't call the catalog after a change.

### Order

- Reads: newest date first, then the reads without a date (P-085). For equal dates and for reads without a date, the read that
  was added last is first. `ReadTable.newestFirst` has this order for all queries of `library`, and `newestDateFirst` in
  `shared/domain` has it for the clients and the tidy-up.
- The rating of a book on its sticker and in the tidy-up is `shelfRating` in `shared/domain` (P-086). A book without a read has the
  rating of its opinion. Otherwise only the latest read counts, also when it has no rating.
- Dates: a date without a month or a day is before the dates in the same year or month. The texts have
  the same order in Postgres with `COLLATE "C"`.
- Custom statuses: the oldest is first.

## Configuration

[README](../README.md#configuration) has the environment variables that the services read, with their defaults.

Each new configuration value has a default, also in the constructor of the configuration class. The
exception is a secret. So a new value of one service doesn't break the launcher or the tests of another
package.

## Parallel work

Each work package changes only its own paths:

| Package | Paths |
|---|---|
| WP2 | `services/catalog/**` |
| WP3 | `services/library/**` |
| WP4 | `services/gateway/**`, `shared/api/**` (a change needs the approval of the coordinator). In `shared/client`: `Http*Api.kt`, `GatewayHttp`, `GatewayClient`. |
| WP5 | `web/**`. In `shared/client`: the view models, the `js` source set, and `client/memory/**`. In `shared/domain`: `BookLook`, `ShelfSort`. |
| F2 | `common/federation/**` in `services/common` |
| F3 | `services/library/**` |
| F4 | `services/federation/**`, with `VisitService` for a friend on the same instance. The start of the `federation` service in `services/all-in-one`. Its lines in `settings.gradle.kts` and `deploy/**`. |
| F5, F7 | `web/**`. In `shared/client`: the view models, the `js` source set, `client/memory/**`, `WishlistCopy`, and `VisitRefresh`. |
| F6 | `services/gateway/**`, with the fake `MemoryServices.kt` in its tests: only the routes for friends, sharing, and visits. In `shared/client`: `HttpFriendsApi.kt` and `GatewayClient.kt`. In `services/all-in-one`: only `RealSuites.kt`. F6 reads the start of the services there and doesn't change it. |
| F11 | The routes `/admin/federation/**` in `services/gateway`. In `shared/client`: `HttpFederationAdminApi.kt`. |
| Coordinator | All other paths, for example `proto/**`, `shared/domain/**`, `shared/client-testing/**`, `services/common/**`, `build-logic/**`, `settings.gradle.kts`, `.github/**`, `docs/DECISIONS.md`, and the status lines in the docs |

- The interfaces in `AuthApi.kt`, `LibraryApi.kt`, `BooksApi.kt`, `FriendsApi.kt`, `VisitApi.kt`, `SharingApi.kt`, and
  `FederationAdminApi.kt` belong to the coordinator.
- WP5, F5, and F7 change the behavior of `client/memory/**` only with the approval of the coordinator, because its
  tests are the rules for WP2, WP3, F3, and F4.
- When a package needs a change in a path of the coordinator, it reports the change and doesn't make it.
- Each package can add its own lines to `gradle/libs.versions.toml`, the configuration table in the README,
  `deploy/compose.yaml`, and `deploy/.env.example`.
- The end-to-end tests of the features belong to WP6: `web/e2e` has the user stories in a browser. The tests in `services/all-in-one` run the four real services
  with fake book sources. The CI check of the images runs `deploy/smoke-test.sh`.

### Tests of a branch on GitHub

The slow tests of a branch run on GitHub's runners, so they take no test slots of the shared machine. The coordinator starts them with
`tools/ci-branch.sh BRANCH`. It pushes the commit to a branch `ci/<name>`, and this starts `.github/workflows/branch.yml`. The workflow has only the
right to read the repository, uses no secrets, and publishes nothing.

| Job | Runs |
|---|---|
| `kotlin` | `./gradlew build` without the timed tests |
| `kotlin-slow` | `slowTest` of `all-in-one` and `federation` |
| `web` | Lint, types, the lists of test names, the unit tests, and the build |
| `stories` | All user stories in three browsers, with `tools/e2e.sh --plain`: without WebGL, on the lists in place of the room |
| `site` | The IDs in the docs, and the build and the checks of the site |
| `room` | The room tests in Chromium, in 24 parts. Only with `tools/ci-branch.sh BRANCH --rooms`, because they take 24 runners. |
| `summary` | The result of each job and the names of the failed tests, except the ones of the room |

- The option `--rooms` adds `--rooms` to the name of the branch, and the workflow looks at this end of the name. A manual start of the workflow has the
  input `rooms`.
- A job that fails doesn't stop the others. The reports, the logs, and the traces of its failed tests are artifacts of the run for 7 days.
- `tools/ci-branch.sh` is the only way to push to these branches, and only the coordinator runs it. It builds the target `refs/heads/ci/<name>` itself, prints the refspec, and
  refuses everything else. `web/ciBranch.test.ts`, a part of `pnpm test`, tries this on a local repository.
- `--watch` waits for the end and prints the results. `--delete NAME` removes the branch `ci/NAME`.
- The runners have no graphics card, and their speed differs. So these tests still run on a developer's machine: the tests that measure time, the ones that
  compare pixels, the user stories in the room (`tools/e2e.sh`), the budgets of a frame in WebKit (`pnpm test:budgets`), `carried.spec.ts`, and the
  pictures of the catalog of the elements.

## Modules

| Path | Kind | Holds |
|---|---|---|
| `shared/domain` | Kotlin Multiplatform (JVM, JS) | Domain types and rules: ISBN check, limits of values, partial dates, status rules, sort orders, book look generation |
| `shared/api` | Kotlin Multiplatform (JVM, JS) | Request and response types of the gateway HTTP API |
| `shared/client` | Kotlin Multiplatform (JVM, JS) | The client API (`GatewayApi`) with an HTTP and an in-memory implementation, the library store, the layout of the bookcase, and the view models (T-065). Exported to TypeScript (T-004) |
| `shared/client-testing` | Kotlin Multiplatform (JVM, JS) | The test suites that each implementation of the client API must pass. Only tests depend on it. |
| `proto` | Protobuf | The `.proto` contracts of all services (T-002), and the contract between instances (`artlibrary.federation.v1`). The internal contract of the `federation` service is `artlibrary.friends.v1`. |
| `services/common` | Kotlin JVM | Code that all services share: configuration, database, gRPC server and client, health, telemetry (T-025), and the signed transport between instances (T-081) |
| `services/gateway` | Kotlin JVM, Ktor | The `gateway` service |
| `services/library` | Kotlin JVM | The `library` service |
| `services/catalog` | Kotlin JVM | The `catalog` service |
| `services/federation` | Kotlin JVM | The `federation` service |
| `services/sync` | Kotlin JVM | The `sync` service: the files of other book services, their mapping, the runs, and the entries. No route of the gateway starts an import yet. See [Import and sync](import-sync.md#architecture). |
| `services/all-in-one` | Kotlin JVM | The launcher for one process |
| `web` | TypeScript, React, Vite | The shelf scene (T-005) |
| `deploy` | Dockerfile, Docker Compose | The images of the services and the local deployment (T-022) |
| `build-logic` | Gradle | The convention plugins of the Kotlin modules, and the fixed versions of npm packages for Kotlin/JS |
| `build-settings` | Gradle | The repositories for the main build and for `build-logic` |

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
- Each feature (`auth`, `library`, `books`, `friends`, `federation`) has its own package in `shared/api`,
  `shared/client`, and `services/gateway`.
- `shared/*` has no JavaScript-only dependency in the common source set (T-021).
- `shared/api` uses the enums of `shared/domain`, so the names of their values are part of the HTTP API.
- An item has a kind (`ItemKind`), and a library has wings (`Wing`) that load alone. `wingOf` in `shared/domain` is the only mapping between them.
  An instance has only the books by default. The plan is in [media-model.md](media-model.md).
- `shared/api` has neutral names for what all kinds share: `Experience` is a read of a book, `RecordCover` is a cover, and `recordId` of an item is
  the ID of an edition. A name with "Book" is only about books.
- A service reads and writes only its own database (T-009). All reads go through
  `ServiceDatabase.query`, and all changes go through `ServiceDatabase.write`. Both keep the blocking JDBC calls
  off the threads of the server.
- `write` runs a transaction one time. Exposed repeats a failed transaction by default, and a repeat can store a
  change twice (T-063).
- The migrations of a service are in `db/<service>` in its resources.
- `shared/*` and the domain code of a service don't import kotlinx-rpc (T-024).
- A test in `proto` compares `artlibrary.federation.v1` with a table of all calls, fields, and numbers. A new line in the
  table is a compatible change. Don't change or remove a line.
- `artlibrary.friends.v1` uses message types of `artlibrary.federation.v1` for the room of a friend, so a friend on the own
  instance and on another one have the same answer. `artlibrary.federation.v1` never uses a type of another package of the
  project.
- A visit asks for one wing. `AskedWing` in `services/federation` is the only rule for which wings a friend sees. Each other wing is an empty library,
  so the answer doesn't tell if the owner has it (P-046). The reader removes an item with an unknown kind. See
  [Wings and kinds](federation.md#wings-and-kinds).

### View models

| View model | World object | Holds |
|---|---|---|
| `BookcaseViewModel` | Bookcase, cart, feather duster | The layout, the book in the hand, tidy-up |
| `OpenBookViewModel` | Open book | The library card, the ribbon with the statuses, the format |
| `ShelvesViewModel` | Brass labels | The names, the order, new and removed shelves |
| `CrateViewModel` | Crate | The books that are out of the library, their places in the crate, the floor, and the last fall. |
| `DeliveryViewModel` | The porter's trolley, its card on the bookcase, and the packing slip | The lists that wait, their search, the sum for the card, the packing slip, the loads of the trolley |
| `KeptThingsViewModel` | Ring of old labels, cut ribbons on the ribbon card | The things that can come back, the two steps to throw one away, and the problem of the last try |
| `CardCatalogViewModel` | Card catalog drawer | The search, the card that the user writes by hand, the new book in the hand, the text of a list of ISBNs until the user orders it |
| `OpenFilmViewModel` | Open film can | The card of a film, the place of each showing, the stamps of the copies |
| `OpenSeriesViewModel` | Open case of a series | The strip with the episodes of each season, the card of the series, the card of each season |
| `OpenGameViewModel` | Open case of a game | The card with the plays and their hours, the total, the copies, the additions |
| `ItemFacesViewModel` | Cans, cases of series, and cases of games on their shelves | What each item shows outside: title, status, rating, seasons, platform |
| `RecordCatalogViewModel` | Card catalog of the films and of the games | The search, the card by hand with seasons or platforms, the correction of a card, the new item in the hand |
| `ReaderCardViewModel` | Reader card at the front desk | The session, the account, the invites |
| `SettingsViewModel` | Desk drawer, lamp cord | The settings of the device |
| `FriendsViewModel` | Address book | The friends, the sent and received requests, the blocks, the card for a new friend |
| `InvitesViewModel` | Calling cards | The own invite links, and the text of a new one |
| `LettersViewModel` | Mail | Each letter that waits for the reader, and the times of the requests for new ones |
| `SharingViewModel` | Card "What friends see" | The five switches, one line for each open room, and the hidden items of each own room. It reads them from the `LibraryStore` of each room, and `refresh` loads the rooms that aren't there yet. `tryAgain` does a failed change again. |
| `ExportViewModel` | The copy of the own data | The option for the private notes, the progress in MB, the file, and the problem. No object of the room uses it yet. |
| `VisitViewModel` | The way to a friend's room | The phase of the visit, its progress, and the reason of a refusal |
| `ReadOnlyBookcaseViewModel` | Bookcase and cart of a friend | The layout. It has the state of `BookcaseViewModel`. |
| `ReadOnlyBookViewModel` | Open book of a friend, or of the own crate | The book |
| `CopyViewModel` | Copies of a friend's books | The copies that run, the last result, and the way back |
| `BrassKeyViewModel` | Brass key of the administrator | What needs attention: the key, its copy, the proxy |
| `ReadersViewModel` | Ledger "Readers" | The accounts, the contact with other instances, the two steps of an action |
| `PasswordLinkViewModel` | Sealed envelope | The link for a new password, until the sheet closes |
| `SignalBoxViewModel` | Signal box "Other libraries" | The mode, the lists of domains, the lamps of the self-test |
| `KeyCabinetViewModel` | Key cabinet | The key, its copy, a rotation that waits |
| `NewReadersViewModel` | Sign "New readers" | Who can register, and the facts of the library |

- The last six are only for an administrator. `AdministrationStore` has their data: it is empty without the role, and before the next reader is on the
  screen. See [The administration in the room](admin-room.md#6-the-structure-of-the-code-for-the-security-review).

- `SessionStore` owns the stores and the drafts of one client. The view models use its `api`, so
  a 401 from any call ends the session: the library is empty, and the drafts stay for the same account. A call that loads
  the library or creates an object first checks that the cookie still has the same account.
- Each wing has its own `LibraryStore`: one queue of changes, one revision, and one tag. So a slow change of a film doesn't block a book, and no view model
  needs a wing as a parameter. `SessionStore.library(wing)` returns the store, and `GatewayApi.library(wing)` the calls of one wing.
- `WingsStore` has the wings of the account in the order of the rooms. It loads at the same time as the library of the last room of the device
  (`SessionStore.expect`). Without a last room, the library waits for the wings: a new account has none, and the server answers 404 for a wing that isn't open. When the account doesn't have the wing of
  this library, the store stays empty, and this isn't a failure. The server doesn't know the last room of a device (P-164): `SettingsStore` has it.
- An account without a wing loads nothing until the reader chooses the first room at the desk. When the instance has only one wing with a room in the app, `SessionStore` opens it at once.
- `WingsViewModel` shows a new order of the rooms at once (`order`), and `opened` is what the server has. Only the last order waits for the server. When
  the reader gets one more room, `SessionStore` loads its library if the app already asked for it. The plan is in [The first room](first-room.md).
- `Drafts` holds the texts that aren't saved and the work that saves them, so both stay when a view model closes.
- `CrateViewModel` deletes books only after two calls of the room: `openFloor`, then `empty` or `dropOne`. The second one sends exactly the books of the
  first one. When the crate changes between them, the floor closes. The books stay in the state until the server answers, so no book falls that the
  server still has.
- `KeptThingsViewModel` throws a thing away only after two calls of the room: `loosen`, then `tearOff`. When the kept things change between them, nothing is
  thrown away.
- `OpenItemViewModel` is the base of the three view models of an open film, series, and game: lines, the line without an end, private notes, crossed-out
  lines, and statuses. Its rules are the ones of `OpenBookViewModel`, and all its texts are messages of the catalog. It never shows a text of the server.
- An action that the user probably wants next is an offer in the state, for example `offersFinish` after the last episode. The view model never does it by
  itself.
- `OpenBookViewModel` crosses a line out, writes it again, and rubs it out. The first `rubOut` only sets `rubbingId`, and the second one for the same line
  deletes it. Each other action between the two clears `rubbingId`.
- After an unknown result of a change, a view model looks for the change in the loaded library. It never sends the change
  again by itself. When the user tries again, it first looks for the result of the last try.
- `BookcaseShape` is the size of the furniture. The view models with a book in the hand use it too, so a book has the same
  size in the hand and on its board.
- A view model returns a `Message`, and the web app writes its text, see [Texts and formats](#texts-and-formats). `ReaderCardViewModel` and the view models of
  films, series, and games do it today. Most of the other view models still have sentences: `Messages.kt`, and the checks in `shared/domain`.

### What the objects of films, series, and games get

The functions are in `art-library-client`. Each `gateway` is the one of the room: `getRoomGateway(gateway, 'VIDEO')`.

| Object | Function | State | Actions of its own |
|---|---|---|---|
| Open can (F6) | `createOpenFilmViewModel` | `OpenFilmView`: `item`, `card`, `statuses`, `media`, `venues` | `chooseVenue`, `setMedium` |
| Open case of a series (F7) | `createOpenSeriesViewModel` | `OpenSeriesView`: also `seasons`, one `SeasonRowView` for each row | `openSeason`, `openSeries`, `pressEpisode`, `punchNext`, `unpunchLast`, `setEpisodes`, `watchAgain`, `chooseVenue`, `setMedium` |
| Open case of a game (G1) | `createOpenGameViewModel` | `OpenGameView`: `total`, `mainCopy`, `copies`, `editions`, `additions`, `extents` | `chooseExtent`, `typeTime`, `openTotal` to `saveTotal`, `addCopy`, `chooseMainCopy`, `removeCopy` |
| Items on the shelves | `createItemFacesViewModel` | `ItemFacesView`: `faceOf(itemId)` with `film`, `series`, or `game` | None |
| Drawers of the card catalog | `createRecordCatalogViewModel` | `RecordCatalogView`: `cards`, `sourceNote`, `manual`, `inHand` | `chooseKind`, `type`, `choose`, `chooseCopy`, `placeOnShelf`, `openCard`, `saveManual`, and one for each field and row |
| Signs of the platforms | `getGamePlatforms`, `getGameStores`, `gameCopy` | Code, title, group, and usual case | None |

- The three open items share the actions of `OpenItemViewModel` in the same script, for example `pullOut`, `writeEntry`, `saveEntry`, `finishToday`,
  `crossOut`, `writeAgain`, `rubOut`, and `setStatus`.
- `BookView` still has a face for each item, so the room can change one kind at a time.

### Texts and formats

| Part | Holds |
|---|---|
| `shared/messages` | The catalog: all texts of the app with a name and a note, see its [README](../shared/messages/README.md) |
| `web/src/texts/texts.ts` | `t` for a text, `say` for a message of a view model, `writeDate` and `writeDay` for a date |
| `web/src/texts/Formats.ts` | The formats of the region and the alphabet. No other code calls `Intl`. |
| `ClientMessages` | One function for each message that a view model returns. The build makes it from the catalog. |

- The build makes the types and the arrays from the catalog. The browser gets no parser for the syntax.
- The words have the language of the app, English (USA). Dates and numbers have the region of the browser. `SettingsStore` can keep another region, and no object of the
  room sets it yet.
- An object paints a text only when it prints its papers, and never in a frame.
- The services have no catalog and no formats. The errors of the gateway still have an English text (step 3 of [the plan](i18n.md#10-build-steps)).
- The tidy-up compares two texts with the alphabet of the language of the app. The server gets the finished order.

### Friends in the client

`SessionStore` also owns `FriendsStore`, `SharingStore`, `VisitStore`, and `CopyStore`. The end of a session clears all of them, also for the same
account. A store that a view model used before loads its data again after the next sign-in.

**One state.** Each answer about the friends has the complete state. `FriendsStore` sends one call at a time, so an older answer never replaces a newer
one. It loads the friends again after an unknown result, a 404, and a 409.

**What the sender of a request sees (P-046).**

- `FriendsViewModel.sendRequest` shows the result after at least 1 second. The card and the list of the friends change at the same moment, so the time of
  the answer is invisible.
- Each request ends in the phase `SENT`. Only an error of the own side has another end, after the same time.
- The client never tells a decline, a block, and an unknown address apart, because `SentRequest` doesn't. A card has no state for it.

**Letters.** The server sends no event for a new letter. `LettersViewModel` asks at the sign-in, at each focus, when the page becomes visible, and each
5 minutes while the page is visible. Two requests have at least 10 seconds between them. A hidden page and a page without a session ask nothing. The
call for the friends also checks the account, and `SessionStore` takes the new account from this check. So the letter about a password link needs no other
call.

Each question asks first for the list of the opened letters (`OpenedLetterList`), and the letters show only after its answer or its failure. When all
sources answered, the app tells the server which letters of the list don't exist any more. A letter that the reader opens counts as opened at once. When
the call for it fails, the next question sends it again.

**A visit.**

| Phase | Meaning |
|---|---|
| `Home` | No visit |
| `Waiting` | No page arrived |
| `Loading` | The room has the books so far. The reader can use it. |
| `Open` | The room is complete. `VisitRefresh` has the times of the confirmations. |
| `Closing` | The room must close. The books are still there for the motion. The state has no reason, so the motion is the same for each one. It ends after `finishClosing()`, or after 10 seconds. |
| `Refused` | The room is empty, and the state has the reason |

- `VisitApi.visit` calls `onPage` with a `VisitStep`: the time of the request, the start, and the room so far. A part has the shelves up to the one that
  grows. The last book of a page comes with the next page, because its reads can continue there.
- `ReadOnlyBookcaseViewModel` leaves out the last board of the shelf that grows, because the next book decides if the last book of a board leans. So no
  book changes its place when a page arrives (P-037). A change by the friend starts the load again, and the room then follows the new first page.
- A confirmation replaces an open room in one step, after all pages of the new version arrived.
- A new visit cancels the one before. The end of a visit drops the room. `VisitState.endedCovers` has the addresses of the images that the scene must drop.

**A room without actions.** `RoomSource` has only the state of a room. `LibraryStore` and `VisitStore` implement it. The read-only view models get a
`RoomSource`, so they have no function that changes a book. `VisitedRooms` gives the room of a friend the type `Library`. In it, no item has a private note
or the mark of a hidden book, because the answer of the server has neither.

**A copy.** `CopyStore` copies one book at a time with `WishlistCopy`, to the wishlist or onto an own shelf. A copy that runs ends also when the visit
ends. The state then keeps only the ID of the new book in the own library. `takeBack` deletes the copy again, and the server
refuses it for a copy that isn't new anymore. After a failure of the last step, a new try does
only this step again.

**The room in the web app.** `useVisit` decides which library is in the room. The scene has one room, and only its books, wallpaper, and private things change.
The change happens behind the closed door, and the door opens after 3 frames without a motion. See [Sliding door and visit](friends-room.md#sliding-door-and-visit).

**Demo data.** The web app reads these parameters from the address of the demo:

| Parameter | Effect |
|---|---|
| `?friends=1` | One friend in each state |
| `?friends=200&each=0` | 200 friends. 0, 1, and 12 work too. |
| `?friends=switches` | A friend who sees what the switches allow |
| `?hidden=1` | Two or three items of each room are hidden from friends. `?hidden=300` hides this number in each room. |
| `?contact=off` | The administrator turned off the contact with other instances |
| `?friendsFail=1` | The friends don't load |
| `?visit=<friend>` | The visit starts at once |
| `?delay=<ms>` | Each answer comes later |
| `?domain=1` | The instance has a domain, also without friends. `0` is none. |
| `?readers=<number>` | So many accounts. The own one is the administrator. |
| `?selfTest=<outcome>` | Each check of the self-test has this outcome |
| `?registration=<mode>` | The first registration mode: `OPEN`, `INVITE`, or `CLOSED`. The administrator can change it. |

 `createInMemoryGateway` has the parameters `domain`, `demoFriends`, `friendCount`, `openWings`, `readerCount`, and `selfTestOutcome`. With more wings than the books, the demo
account has films, series, and games with invented titles. `addDemoFriends` in `shared/client` has the table of
the demo friends. `simulateFriend` lets something happen on another instance.

## Data

`library` database:

| Table | Holds |
|---|---|
| `account` | User name, display name, password hash, role, time of creation, the four sharing switches, mark that the owner saved the switches, off or not, time of the last used password link, and the same time until the user puts the letter away |
| `session` | Session token hash, account, expiry |
| `opened_letter` | The letters that the reader opened: account, ID of the letter, time (P-263). The app makes the ID and says which ones are gone. An account has at most 1,000, and the oldest one goes away first. |
| `invite` | Invite code hash, expiry, administrator who made it. A registration deletes the invite that it uses. |
| `password_link` | The open link for a new password of an account: hash of the code, expiry. The use, a change of the password, and "off" delete it. |
| `account_deletion` | The deleted accounts whose data in the other services isn't gone yet: ID, user name |
| `reserved_user_name` | The hashes of the user names of deleted accounts |
| `wing_state` | The wings that an account opened: account, wing, position in the order of the rooms, revision, sharing counter, shared with friends or not. A new wing is shared (P-163). |
| `shelf` | Account, wing, name, position in the bookcase |
| `custom_status` | Account, wing, name, color, order of creation |
| `item` | Account, wing, kind, ID of the record in the catalog, shelf, position, ID of its stack or null when it stands, in the crate or not with the old shelf and the old position, built-in or custom status, format, time of creation, hidden from friends, position in the order by hand from before a tidy-up, rating and review of the opinion, face-out or not, the main edition and the own total of the minutes of a game, the parts of the cover for a standing item, a lying item, and the lid of a can, with the key of their picture |
| `old_shelf`, `old_shelf_item` | The labels of the deleted shelves that had books: account, wing, name, position, order of deletion. The items that come back, with their old positions. |
| `cut_status`, `cut_status_item` | The deleted own statuses: account, wing, name, color, order of creation, order of deletion. The items that get the status back. |
| `experience` | A read, a showing, or a play. Item and its kind, date or null (P-069), rating as a number of quarters from 4 to 40 (T-102), review, order of creation. Series: season. Film and series: venue. Game: extent and minutes. |
| `season_progress` | Item, season, episodes seen, rating and review of a season that isn't finished |
| `holding` | A copy that the user owns: item, order of the stamps, medium, or platform with case and store |
| `private_notes` | Item, season or null, text. The row goes away with its item. |
| `crossed_out_line` | Item, kind (experience, opinion, or notes), the season of the card, the values, the order of the experience, the order of the crossings. A row never changes. It goes away with its item. |
| `delivery` | A list of new things that waits: account, wing, key of the client, order of the lists, ready or not, time of creation. It goes away with its last line. |
| `delivery_line` | Delivery, position, the text that the user wrote, state, kind and ID of the record or null, and the item while "Bring them back" is possible |

- A wing is a room of the library: books, films and series, or games. It has its own shelves, cart, crate, statuses, revision, and sharing counter. An
  instance has only the books by default. See [Films, series, and video games](media-model.md).
- The kind of an item decides its wing. Foreign keys with the wing reject an item on a shelf of another wing.
- An item without a shelf is on the cart of its wing (T-063), or in the crate when `crated` is true. The position is the place in its list.
- An item in the crate has its old position, and its old shelf until somebody deletes the shelf. An item from a shelf has a status, and an item from the
  cart has none. So an item with a status and without an old shelf lost its shelf.
- Each query for a friend, for a count, or for a list must have a condition on `crated`. Without it, an item in the crate looks like an item on the cart.
- `old_shelf` and `cut_status` with their lists of items, and `item.hand_position`, are for the owner only ([Ways back](ways-back.md#4-the-other-ways-back)). No query for a friend reads
  them. An old shelf isn't a row of `shelf`, and a cut status isn't a row of `custom_status`, so no other query needs a condition.
- `delivery` and `delivery_line` are for the owner only. No query for a friend reads them, and only a thing that gets a place, or loses it again, increases the sharing counter.
  `DeliveryPrivacyTest` in `library` and in `all-in-one` checks it, and also that another account gets the answer for an unknown delivery.
- An item on a shelf has one status, built-in or custom. An item on the cart has no status and no opinion.
- `VisibleFacts.kt` in `library.sharing` has one rule for each column of `item`, `experience`, `season_progress`, and `holding`: always visible, visible with a
  switch, or never. A column without a rule stops a visit. See [What a friend gets](federation.md#what-a-friend-gets).
- An item on a shelf or on the cart can have private notes. Only the calls of the owner read `private_notes`. The filter for friends doesn't use
  this table, and a change of the notes doesn't change the version of a visit. See
  [What a friend can read](federation.md#what-a-friend-can-read).
- Only the calls of the owner read `crossed_out_line`. The package `library.sharing` must not name this table, and `SharingServiceTest` checks it.
- An account has at most one item for each kind and record. The record of a book is its edition.
- The sharing switches are on until the owner saves them (P-042, P-043). Friends see no wing before that. The sharing counter of a wing increases with each change of
  the wing, of the switches, of the display name, and of the order of the rooms, but not with a change of the private notes or when the user rubs a crossed-out line out, empties the crate, throws an old label away, or throws a cut
  status away. For the filter, see [Hidden data](federation.md#hidden-data).
- `library` checks the limits of the contract between instances for the visible library: 2,000 shelves, 200,000 items,
  100 own statuses, and 1,000 reads for one item. Above a limit, `GetSharedOutline` returns `RESOURCE_EXHAUSTED`. Hidden data doesn't count.

`catalog` database:

| Table | Holds |
|---|---|
| `work` | Source, key at the source, title, authors |
| `edition` | Work, source, key at the source, ISBN-13, title, subtitle, authors, publisher, date, page count, size, language, cover, address of the cover at the source, account that created a manual edition |
| `edition_isbn` | All ISBN-13s of each edition from a source. Manual editions aren't here, because a lookup never returns them (T-054). |
| `edition_alias` | Source, old key, edition. The source merged the edition with the old key into this edition. |
| `record` | A film, a series, or a game: kind, source, key at the source, account that created a manual record, original title and its language, year, minutes of a film, cover, address of the cover at the source, all titles in the form for the search, time of the last values |
| `record_title` | Record, language tag, title, title for the order. Today each record has one row: `en-US`. |
| `record_credit` | Record, role (director, creator, developer, publisher), position, name. The role must match the kind. |
| `record_identifier` | Record, kind, outside database, key. Several for one record, also of one database, so a source can join two records. Manual records have none. |
| `season` | Series, number (0 is the specials), name, episodes, year |
| `game_edition` | Game, position, platform, kind of the case, and for "Other" the name and the code from the user |
| `game_part` | Game, position, kind (DLC, expansion), name |
| `cover` | Key, content type, width, height, dominant colors. The key is the name of the file in `CATALOG_COVER_DIR`. The smaller images have no rows. |
| `isbn_batch` | The jobs for many ISBNs: account, time of the start, key of the client, canceled or not |
| `isbn_batch_item` | Job, position, ISBN-13, state, edition, version of the last change, and for a waiting ISBN: the source, the failed attempts, the splits of its group, failure of an earlier source |
| `cover_download` | The editions that wait for their cover in the background, failed attempts |
| `cover_upload` | Cover, account that uploaded it, time, and since when no record of the account has it. The copy of a friend's cover is an upload too. Two accounts can upload the same image. The export has these covers. |
| `deleted_account` | The IDs of deleted accounts. A row stays for 1 day. |

`federation` database:

| Table | Holds |
|---|---|
| `instance` | One row: the own domain, the mode for other instances, and the own endpoint with its number |
| `instance_key` | The public keys of this instance in their order: signature by the key before, state (`OLD`, `CURRENT`, `NEXT`), backup confirmed or not. The private key is only in the key file. |
| `replaced_key` | Each own public key that another one replaced. No command clears it, so `accept-key` never brings such a key back. |
| `peer` | Another instance that an own user has contact with, or that sent a message in the last 31 days: pinned key and its older keys, new key without a proof, key in the recheck, endpoints with a proof and their number for each key, number of loads with endpoints without a proof, features, times of the loads and the calls, reachable or not, last error and its day, time of its last message |
| `peer_rule` | The block list and the allowlist of the administrator |
| `account_rule` | The accounts with federation turned off |
| `friendship` | The record of one account for one address: ID for the account, ID of the friendship, superseded ID, address and account ID of the friend, key of the other instance, display name, state, own request or not, invite link not valid or not, canceled or not, waiting next to another record or not, answer to the last visit, times |
| `seen_request` | The IDs of the requests and the ends from other instances. A second request with one ID has no effect. A row stays for 31 days. |
| `letter` | The letters that aren't a friend request: a used invite |
| `user_block` | Account, user name and domain. A block without a user name is for the complete domain. |
| `friend_invite` | ID, account, the hash of the code with the address of its maker (absent after the use), last 4 characters of the code, times of the start, the use, and the expiry. A revoked link has no row. |
| `inbox` | The requests and ends from other instances that the service answered and didn't handle yet, with the registrable domain of the sender. At most 10,000 rows, and 1,000 for one registrable domain. |
| `stranger_message` | The number of messages from domains without a friendship, for one registrable domain and one day. A row stays for 31 days. |
| `outbox` | The messages to other instances: record, account, address, kind, IDs, proof of an invite and the key ID of its link, time of the first document without this key, sent one time or not, next try, failures, expiry, user name of a deleted sender |
| `deleted_account` | The IDs of deleted accounts. A row stays for 1 day. |

- Two friends on this instance have two rows in `friendship` with the same friendship ID. One transaction changes both.
- An account has at most one row for one address that isn't `ENDED`, and one more row for a request that waits next to it.
- A row stays for 30 days after its end. A request without effect also makes such a row for the recipient, and for a
  name without an account, so each request does the same work (P-046). For a request from another instance, this row leaves in the next
  cleanup, because `seen_request` has the ID. A name without an account has an account ID from a hash of the name.
- A change takes one advisory lock for each user name of this instance that it changes, in a fixed order. Then it takes a shared lock for
  each domain of another instance. A change of a key takes the exclusive lock of the domain.
- A row counts as ended when its expiry is over. A job stores the end and deletes old rows each hour. It also deletes each `peer` that no
  own user needs, 31 days after its last message.
- A message is in the transaction of the change that it tells. So a stop of the service loses none.
- The service keeps a copy of the keys and the rules in memory, because each call of another instance needs them. So one database has one
  `federation` process.

`sync` database:

| Table | Holds |
|---|---|
| `source` | One service of one account, for example its files from Goodreads |
| `run` | The journal, one row for each file: number, times, SHA-256 of the file, result. The service doesn't keep the file. |
| `run_entry` | Run, entry, and what the run says about it: new, changed, equal |
| `run_skipped_row` | The rows of the file that the service can't read, with the reason |
| `entry` | One book at the source: its ID there, state, and its line in a delivery of `library`. An account has one row for each source and ID. |
| `entry_facts` | All values of the source for the entry, with the private notes. A book in the room can have a second row with newer values that the user didn't answer yet. |
| `entry_read`, `entry_shelf` | The reads with their reviews, and the shelves, for a row in `entry_facts` |
| `deleted_account` | The IDs of deleted accounts. A row stays for 1 day. |

- All of it is private data of one account. No friend, no other instance, and no log gets it.
- A change of a source locks its row, so one source has one run at a time.

## Designs

Every color, texture, font, and size in the web app comes from a design token (T-015). A design is
a JSON file with a value for each token. The token schema gives the type and the range of each
token. The app rejects a design that has a value out of range.

### Design tokens

The files are in `web/src/design`:

| File | Holds |
|---|---|
| `warm-study.design.json` | The default design: a name and a value for each token |
| `films.colors.json` | The colors that only the room of the films has |
| `trolley.colors.json` | The colors of the porter's trolley. They come with its late script. |
| `schema.ts` | The type and the range of each token. The TypeScript type of a design comes from it. |
| `validate.ts` | `findDesignProblems` for a design from a user, and `parseDesign`, which throws |
| `contrast.ts` | The contrast of two colors, for the validation and for the spines |
| `design.ts` | `tokens`: the values of the current design. The scene and the sounds read them from here. |
| `css.ts` | The only code that turns tokens into CSS variables: `size.plank` becomes `--size-plank` |
| `fonts.ts` | The self-hosted fonts that a design can use |
| `companions.css` | The letters that a font doesn't have, from another font |
| `letters.ts` | Loads the fonts for the letters of the reader before the room shows the text |

| Token type | Value |
|---|---|
| Color | `#rrggbb`. The color of a light has a minimum luminance. |
| Number | A number in a range, with a unit: `mm`, `px`, `ms`, `deg`, `hz`, or a ratio |
| Font | The name of a font in `fonts.ts` |
| Spring | A duration and a bounce, each with a maximum |

| Group | Sets | Used by |
|---|---|---|
| `color.*` | Materials, inks for the day and the night, ribbons, and lights | `world/materials`, the pictures of the texts, and CSS |
| `material.*` | The roughness, the metalness, the sheen, and the clear coat | `world/materials/` |
| `texture.*` | The strength and the size of the patterns | `world/materials/surfaces.ts` |
| `light.*`, `shadow.*` | The lamp, the night, the light from the room, the shadows, and the exposure | `world/objects/LampObject.ts`, `world/objects/beams.ts`, `world/materials/environment.ts`, and `world/materials/eye.ts` |
| `font.*`, `size.*-text`, `size.page-*` | The texts | The pictures of the texts, and CSS |
| `size.*`, `radius.*` | The shape of the furniture | `world/room.ts` and `world/objects/furniture.ts` |
| `scene.*` | The lens of the camera and the smallest readable text | `world/framing.ts` and `world/CameraRig.ts` |
| `motion.*` | The springs, the times, and the distances of the motions | `world/springs.ts` and the objects |
| `sound.*` | The volume and the character of the sounds | `sound/recipes.ts` |

Validation:

- A value out of its range, a missing token, and an unknown token make a design invalid.
- The ranges of the lights have minimums that keep the spines readable, also with all of them at the minimum.
- Each ink has a contrast of at least 4.5 on its papers with the brightness `light.day-page`. The inks of the night have it on a page with the brightness
  `light.night-page`, also without other light.
- All texts of a spine have a contrast of at least 4.5 on their cloth (`world/books/spineColors.ts`).
- A cloth or leather spine has at most the chroma `color.cloth.max-chroma`, with the luminance of its cover color. A printed spine keeps its color.
  With 0.4, no color changes.
- The ink of a spine is matt (`material.spine-ink.roughness`), and the relief of the cloth or the leather doesn't go through it. So neither the grain
  nor the light on the cover cuts a letter.
- The soft edge of a shadow has the same five reads of the shadow picture in each pixel (`world/materials/shadows.ts`). The filter of three.js turns them
  by a noise, and the tops of the books looked like loose dots. The reads are one texel apart. With a longer distance, the texels show as steps.
- `web/firstPicture.ts` puts values into the HTML of the page when the app is built. It uses only a valid design.

How the tokens become a room:

- Materials: `surfaces.ts` draws the patterns one time on the graphics card. There are no image files. A length in `mm`
  is a millimeter of the room, so a pattern has the same size on each screen.
- Light: the light of the night is always there, and the lamp adds its light to it. So a switch never goes through black.
  - The moon shines from the left, through a window behind the reader. Its panes and bars are a patch of light on the wall,
    the bookcase, and the floor. The eye needs `motion.light` to get used to it.
  - The bulb throws a cone below the shade. The cone hangs on the lamp and swings with it. A second light at the height of
    the rim brings the light to the fronts of the furniture (`beams.ts`). The wall above the shade stays dark.
  - An open thing stands far in front of the furniture. The lights on the fronts come to the reader with it (`LIGHT_COMES_MM` in `depths.ts`), and go back with it.
  - The trays of a reading wheel stand nearer to the lights than the shelves. So the lights are weaker in the directions of the trays (`lightOnTrays` in `beams.ts`), and a row on a tray gets the light of a row at the wall. The weaker light ends softly at the left of the wheel and above it, so the wall has no second edge beside the wheel's shadow in a turn. While a thing is open, the trays lose this correction, because the lights are farther from them.
  - `Filament` gives the light of the bulb: about 200 ms to warm up, and a long orange glow after the switch.
  - Each of the two lights with shadows draws its shadows only while it is visible.
  - `environment.ts` adds the light around the furniture of the lamp and of the night into one picture, only while it changes.
  - `eye.ts` is the tone mapping. At night, all things lose most of their color, and pale things sink to the level of the
    dark ones. So a label is only a little brighter than its wood. A material with `OWN_LIGHT` has no such change: the desk
    with its lamp, and each paper in front of the reader. A thing that gives light, such as the bulb, keeps its light too.
  - In the tests without a graphics card, the picture of the light around the furniture changes only in some of the frames.
  An environment picture from the light tokens gives the metal its reflections.
- Motion: each spring gets the weight of its book, so a heavy book moves slowly and swings less. `Spring` in
  `springs.ts` also applies reduced motion.
- Sound: the recipes are filtered noise and low tones. There are no sound files.
- CSS: only the open book and the plain list use it. The open book sets `--mm`, the pixels for one millimeter, on its
  element with `data-scale`.

A style sheet has no colors, pixels, durations, text sizes, or font names, and a component has no colors or durations.
`pnpm test` in `web` checks it. The code can have proportions, and small lengths in `mm` that give an object its shape.

To add a token, add it to `schema.ts` and to each design file.

`SettingsStore` in `shared/client` keeps the settings of a device, for example the switch for the sounds. Each platform
gives it a `SettingsStorage`: the web app uses `localStorage`.

## Scene

The web app draws the room with three.js (T-074). The code is in `web/src/world`.

| Part | Does |
|---|---|
| `World.tsx` and its hooks | Give the state of the view models to the engine, and the inputs of the user to the view models |
| `Engine.ts` | Owns the 3D scene and what goes from room to room: the camera, the papers, the desk, and the shared materials. It finds the item under the pointer. |
| `rooms/` | The type of a room (`RoomDescription.ts`), the list of the rooms (`rooms.ts`), and one folder for each room |
| `StandingRoom.ts` | One room, built from its description. `inParts` builds it in parts, and the first room does all parts at once. It releases everything that only this room has. |
| `Stage.tsx` | The canvas. It creates the engine, and a new one after the graphics card lost its data. |
| `objects/` | One file for each object of a room. `roles.ts` says what each object can do, whatever it looks like. [Web app](../web/README.md#adding-an-object-to-the-room) describes how to add one. |
| `papers/` | The papers, the stamp, and the rubber in front of the reader: the lines of the library card, the text of the private note, the ribbon card, the label that the user types on, the slip about a problem, the cards of the front desk, and the printed card in the desk drawer |
| `useDesk.ts`, `deskPlan.ts` | The state of the front desk, and its place in the window |
| `first/` | The shutter in front of the room during the first load |
| `books/` | `Boards` has the places, a `Rack` in `racks.ts` says where each board of a piece of furniture is, with its height and its depth, `Actor` moves one item, `ItemInstances` draws all items, and `ItemField` connects them. `itemKind.ts` describes a kind of items, and `books.ts` is the first one. |
| `Travel.ts` | The only owner of the position of the shelves. Each input ends on a whole shelf. |
| `PointerControl.ts` | Turns the mouse and the finger into actions |
| `Mirror.tsx` | The DOM mirror |
| `testHook.ts` | The test hook |
| `testScript.ts` | Loads the test hook in a build with demo data |

A room is a value:

- `RoomDescription` has everything that differs between two rooms: the wall, the furniture, the objects and what holds them, the color for the hand,
  the sounds, the light of the night, the card catalog, the differences in the room of a friend, and the budgets. The rooms are `rooms/books/bookRoom.ts` and `rooms/films/filmRoom.ts`.
- One engine draws each description. It never asks which room it draws, and `rooms/rooms.test.ts` checks that. A new difference is a new member
  of `RoomDescription`.
- The materials have three sets. `materials.ts` has the shared ones, `furnitureMaterials.ts` the ones of the furniture and its objects, and
  `itemMaterials.ts` the ones of the items. The last two live as long as their room.
- All rooms have the same shaders with other values. So a new room compiles only the shaders that draw the
  pictures of its wall.
- `items` in the description names the kind of the items, see below.
- `library` gives the part of the reader's library that stands in the room. Each room takes only the items of its kind (`onlyItems`).
- `rooms.ts` lists the rooms that the app has. The account says which of them the reader has, and in which order (`session.wings`).
- The front desk isn't in a description, because the reader takes it from room to room.
- A piece of the furniture can be there only for the reader, or only for a guest (`onlyFor`). `StandingRoom.receiveGuest` shows the right ones. The floor
  with the trapdoor of the crate is such a piece, and the plain floor for a guest is another one.
- A painted shade on the floor or on the wall names its thing (`of`). `StandingRoom` draws the shade only while the thing stands in the room. A visit
  takes things away, and a friend who doesn't show the wishlist has no wheel. `headless/shades.test.ts` checks each of these states.
- `headless/rooms.test.ts` checks that each object reaches the thing that holds it.

An item on a shelf is a value too:

- `ItemKind` (`books/itemKind.ts`) has everything that differs between two kinds: the size of an item, its solid parts with their
  triangles, the texts and pictures on its edge and its front, the marks of the user, the boxes for the pointer and the collisions, the sounds, and the
  text for a screen reader. `books/books.ts` is the kind of the books, and `films/films.ts` the one of the film cans. `books/noItems.ts` is the kind of a room whose items don't exist yet.
- The field, the actors, and the instances never ask which kind they have. `books/itemKind.test.ts` checks that.
- An item has one of three positions (`books/positions.ts`): it stands, it lies in a stack, or it shows its front. Each one has a width on the
  board, a height over it, and a lift before the item comes out. `null` is a position that the kind doesn't have.
- An item that changes its position comes out, turns in front of the shelf, and goes in, like an item that changes its board.
- While an item comes out of a stack or goes in, the ones above it are in the air. The reader has it, so then they lie on each other.
- `BoardLayout` in `shared/client` is the only owner of the places. It gives each item its board, its place from the left, its position, its stack, and its height
  in the stack. `ItemPosition.kt` has the widths and the limits of a stack for each kind, and the web kinds read them from there.
- `BookcaseViewModel.turn` gives an item its next position and saves it as a move of this item. `BoardLayout` then gives the last items of a full board their
  places on the next board, as after a drop. `lastPlaced` names the item, and `ItemField.stopsOf` brings its board into the view when it changes.
- `PointerControl` and `useKeys` turn an item with the key R, a right click, or a second finger. An item in the hand turns too: its gap gets the new width.
- An item that lies and then shows its front makes one quarter turn after the other. With both at the same time, a long item would reach back into the shelf.
- `ItemField.spaceOf` has the bounds of an item at its place, for each position. `Picture` and `SceneWatch` can choose the items by them.
- The cover of an item that shows its front has a larger cell in `CoverShelf`: 224 × 336 px. There are 18 of them.
- The front has the ribbon of the status and the sticker with the rating as own parts (`books/frontMarks.ts`). An item in another position doesn't draw them.

The ribbon of a book:

- A real ribbon is fixed at the head of the spine, lies between the pages, and its end hangs out at the foot. So a shut book shows its end at the foot
  (`createFootRibbon`), and the open book shows all of it (`createOpenRibbon`): it comes out of the spine at the head, goes down along the fold, and hangs
  over the lower edge.
- The vertex shader forms the free part (`hangSilk` in `materials/bookMaterial.ts`). It gets the place of the board from the CPU (`ribbonTraits`): the silk
  falls to the board, lies on it, and hangs over its front edge. In a stack it goes over the lower books. Below a book in the air there is no board.
- `Actor.overhang` pulls the ribbon in: above a shelf label, so that it doesn't cover the words, and in the crate and on the lift.
- `RibbonSwing` moves the end. The length, the bow, the slant, the curl, and the time of the swing come from the number of the edition, so they are the
  same in each run and different from book to book.
- `PulledBook` has both ends. While the cover opens, the end below the shut book goes to the place of the end on the page, and then the other one takes over.
- The ribbon casts a real shadow. The collision check ignores it.

The film can (`films/`):

- All cans on the boards are one mesh with instances. The shader of the books has one more branch for them (`canShader.ts`), so all items have one program.
- `canForm.ts` has the measures: the lips, the tape, and the places of the picture, the title, the year, and the rating on the band.
- The atlas of the edges (`SpineAtlas`) has only the ink of a band: the title, the rule, the year, and the sticker. The paper has the color of the
  instance. The part of the poster comes from the pictures of the covers (`CoverShelf`). So the cans need no texture that the books don't have.
- A cell of the atlas belongs to a print, not to an object of the client: `PRINTED` in `SpineAtlas.ts` names what a print shows. So an item that moves or turns keeps
  its cell, and an item with a new print shows the old one until the new one is painted. A kind that prints one more property adds it there.
- A band has one cell in the atlas. When the can lies, the shader turns the squares of the year and the rating.
- The color of the tape is one number in `traits`, because the shader has no free attribute.
- `OpenCan` is the can in front of the reader. Its body and its lid have a finer mesh and the program of the cans on the boards. The reel, the leader, and the clip have the one of all solid things.
- `canPlan.ts` gives the places of the lid, the can, the leader, and the card in CSS pixels. `OpenCan` and the HTML use the same plan, so the words lie on their papers in each window.
- The leader is one ribbon with real holes along a way (`leaderPath.ts`). The way stays, and the film goes along it. Its geometry changes in each frame of its motion, and its memory
  stays the same. It lets a little light through with a constant of the graphics card, so it needs no shader of its own. It comes after all other things (`DRAW_ORDER.film`).
- `opensAs` in the kind says which papers the DOM shows for the item in front of the reader: the ones of a book, or the ones of a film. `canOpen` says which items the reader can take.

The travel case of a series (`films/`):

- A series is one item of the library, and `BookcaseRows.kt` gives it one case for each 20 seasons. Each case is an item of the field with its own ID, and `ownerId` is the ID of the series.
  The cases of a series move together.
- A case is one instance of an own mesh, and the shader of the items has a branch for it (`travelCaseShader.ts`). `OpenFilmItem` gives the item in the hand to `OpenCan` or to `OpenCase`.
- `OpenCase` has one spring for each part of a motion. `step` starts a spring only when the parts in its way are at rest, so the motions follow each other in both directions.
- The shut case hides its strip, the print of its cans, and the poster. `sendPictures` sends them with `PictureParts`, one part of 1 MB in each frame of the way to the reader, or of 2 MB with two pixels for one. The front wall opens only when all of them are there. With reduced motion, the way has no frames, so the case waits for them on its board.
- The strip is one mesh with folds (`stripGeometry.ts`) and one texture (`paintStrip.ts`). The rows run by the coordinates of the texture. The cans of the seasons are one mesh.
- `SeriesOnTable` connects the case with the DOM: `show` says what is on the table, and `listen` says which part is at rest. `SeriesTable.tsx` has the state of the papers: the can that is out, and the card.
- The buttons lie over the strip in the DOM. `stripPlan.ts` gives the places for them and for the painter.
- The light table for the picture of a film or a series is `rooms/films/table/TableObject.ts`. `RoomDescription.lightTable` brings its script with the first use. The table knows the open can or case only as
  `films/lightTableHost.ts`, and `films/RoomTablePage.tsx` knows the table only as `films/roomTable.ts`. `films/WithLightTable.tsx` starts both from the card. See [The light table](light-table.md).
- `CoverShelf` draws the chosen part of a picture into its cell (`FrontFace.partOf`). Two items can show different parts of one picture, so the key of a cell has the part.
- `papers/cardKind.ts` makes the same `CardState` for the card of a season as for the one of a film.

The papers of the kinds:

- `papers/cardKind.ts` makes one `CardState` from the view of an open book or an open film. The lines, the forms, the note, and the status card take only this state.
- Each kind has its own words: `BOOK_WORDS` and `FILM_WORDS`, and `BOOK_STATUS_WORDS` and `FILM_STATUS_WORDS` in `papers/statusWords.ts`.
- `usePages.ts` has the work of the pages for each kind: their picture, the stamp, the rubber, the circle of the Tab key, and the order of Escape.
- `useOpenItem.ts` chooses the view model by `opensAs`.

How a kind adds its shaders:

1. `createMaterials` makes the materials of the kind. They live as long as the room.
2. Each part in `parts` names its material. All parts are in the scene from the start, also when no item has them yet.
3. The thing in front of the reader comes from `create`. It puts a mesh for each shader that no part has into `later`.
4. `Engine.compile` compiles all of them before the first frame, or before `enterRoom` shows the room. `scale/kinds.spec.ts` checks it with a
   second kind that only the tests have (`scale/cans`).

The number of programs is in the budgets of the room.

Each atlas with the pictures of many items must keep two items apart (`books/smallVersions.ts`):

- `SpineAtlas` and `CoverShelf` do it for each kind. The sides of a front picture must be multiples of 4 pixels.
- A kind that makes its own atlas must call `shared.keepItemsApart(atlas)` in `createMaterials`. The atlas then has no small version in which two
  pictures are mixed. Its pictures need `MIXED_PX` between them, or cells with `WHOLE_PX` and `INSET_PX`.
- The shader of the books reads an atlas with `readCell` (`materials/readCell.ts`). The usual filter of the graphics card reads too far at the edges of a spine.
- Without these rules, a new picture of a hidden item changes the edge of a visible one, and the room draws no frame for it.

`Engine.enterRoom` puts another room in place of the current one:

1. It builds the new room outside of the scene, compiles its shaders, and draws its textures.
2. It takes the old room out and connects the new one with the papers and the library. The lamp stays as it was.
3. It releases the old room. `scale/rooms.spec.ts` counts what stays on the graphics card.
4. React connects all its effects again (`onRoom`).

Something must cover the room during the change. A room where a book, a paper, or a friend is in the view, or where
something moves in the crate or its floor is open, refuses it (`canLeaveRoom`).
The app calls it when the account doesn't have the room in the view: behind the shutter at the start, or in a short fade after a sign-in.

`Engine.goTo` moves the reader to the room beside the current one (P-139):

1. `prepareRoom` builds the next room and compiles its shaders. It starts when the hand or the focus is on a sign, or with the press. The arrow of the sign
   has a lamp, and it is on when the room is ready.
   On a laptop or a desktop (`canPrepareAhead`), it also starts without an input, 3 seconds after the room came to rest, and its parts wait while the reader does something (`RestGate`).
   The script does the work in parts too, so an input never waits for the whole room (`Engine.raise`). The materials, the open item, each object, the cabinet, and
   each part of the walls have a task for themselves. Then `StandingRoom.printAhead` draws the texts of the objects, one object in a task. `replaceRoom` draws only
   the texts that are old by then, for example after a change of the pixel density, the picture of the trolley, and the labels of the shelves. A new object of a room is
   a part without more code. Keep its `create` short: it is one task.
   The boards and the numbers of the lever and of the wheel depend on the library. `Engine.libraryOf` gives it to `StandingRoom.fitAhead` before the prints. The trolley and
   the delivery card are built in this step too, when their script is there.
2. The motions of the current room come to rest. Then the next room takes the place of the current one (`replaceRoom`), and React gives it the
   view models of its wing in the same frame. This is one task of the script, so keep it short. The keeper's side and the figures of the rooms go from room to room
   with the desk (`useLastingEngine`). They use only `Engine.shared`, the materials that no room releases. The first texts of the books start after the next frame.
3. The old room goes into a second `Scene`, at its place beside the new one. `Picture.setBeside` draws both scenes into the same picture.
4. `sendRoom` gives the new room to the graphics card, in parts of a frame each: the texts and the covers of the books (`ItemField.comeInParts`), the
   forms, and the words on the things. Until all of it is there, the canvas keeps its picture, and no text comes in slowly later. It waits for covers from the
   network at most 0.8 s. A reader who wants less motion sees a short fade now, and the steps 3 and 5 are not for them. For the other ones, `warm` draws the start,
   the middle, and the end of the way without showing them. So the motion sends nothing.
5. `CameraRig` moves the camera on `viewOnWay` (`ways.ts`). A wide window comes nearer in the middle, so two cabinets are never in the view together.
6. The old room releases everything. The kept picture is drawn again, and the room is at rest.

Why two scenes: the number of lights is a part of each shader. Each scene has the three lights of its lamp and the one of the desk, so both rooms use the
programs that are there. three.js connects a shared material with the lights of a scene when their version changes, and each scene has its own version
(`lights.test.ts`). The old room keeps its last shadows.

What stands beside a room is in its description (`extensions`), and `StandingRoom.setWays` builds it only on a side with a neighbor. Each room owns
the half of the column on its side. A room without a neighbor has the same picture as before these steps.

`useRooms.ts` connects the row with the app: the wings of the account, the last room, the reasons to stay, and the announcements. Each wing has its own view models
(`roomModels.ts`). They stay until the page closes. The item in front of the reader is an exception: its view model closes with the room (`useViewModel` with `room`).

Scripts:

| Script | Has | Loads |
|---|---|---|
| `index`, `design` | The entry, the shutter, and the design tokens | First |
| `World`, `three`, `react`, `client`, `texts` | The engine, the papers, the desk, and what they need | Together with the entry |
| `parts` | The modules that a room shares with the engine, that the room of the books shares with a late script, or that the engine shares with `friendPapers` (`scripts/sharedParts.ts`) | Together with the entry |
| `things` | The objects that more than one room has (`scripts/sharedParts.ts`) | Together with the entry |
| `bookRoom` | What only the first room has: its furniture and its description | Together with the entry |
| `filmRoom` | What only the room of the films has | Nobody loads it while the room is closed. An open room loads while the first one is at rest after the lift (`useLateScripts.ts`). |
| `BookPages` | The open address book | At rest after the lift |
| `SetPapers` | The near view of the television set | At rest after the lift in the room of the films, or with the first press on the set |
| `friendPapers` | What `BookPages` and `SetPapers` share: the card in the hand, the empty card, the calling card, and what friends see | With the first of these two scripts |
| `friendParts` | The order of the names, for the film room and for `BookPages` | Together with `filmRoom` or `BookPages` |
| `filmParts` | What the film room shares only with late scripts: the plans of the can, the case, the strip, and the television set, and `PartsMesh`, which the trolley has too | Together with `filmRoom` |
| `filmPapers` | The papers of an open film can and of an open series, and the index cards of the films and series | At rest after the lift in the room of the films, or with the first press on a can or on a drawer |
| `trolleyRoom` | The delivery card, the porter's trolley, and the packing slip | At rest after the lift in the room of the books. When a delivery waits already, at once: the shutter waits for the script, so the room begins with the card. |
| `lightPapers` | The window and the words of the light table, also as a plain page without WebGL | With the first press on "Move the picture" |
| `roomLightTable` | The light table as a thing of the film room | Together with `lightPapers`, only with a graphics card |
| `keeperRoom` | The objects and the words of the keeper's side of the front desk (`world/keeper/`) | At rest after the lift, only for an account with the role `ADMINISTRATOR`. Another reader never loads it. |
| `NoCard` | The note for a browser without a graphics card | Only there |

- `World` imports no code of a room, and a room doesn't import `World`. So the browser loads both at the same time. A part that papers or two rooms need is in a file of its own, for example `objects/plans.ts`.
- `scripts/preloadRoom.ts` names the scripts of the first view in the page. `chunks.test.ts` has a limit for each one.

Engine and React:

- React renders when the state of a view model changes. A motion doesn't go through React.
- The engine lives as long as the shape of the library. A new size of the window changes only the camera (T-078).
- The view models own the places of the books. The engine shows a change of a place as one motion.

Frames:

- `Motor` in `springs.ts` has all motions. It asks for a frame while something moves, and a room at rest draws nothing.
- A small motion, such as the tip of a book, has at most about 60 frames in a second, also on a faster screen.
- Only the books near the view have an actor. All books are five draw calls.
- The texts of the spines are in one texture. A book gets its text when the shelves come near to a stop. A late frame has several steps of the motions, but the texts go to the
  graphics card one time in a frame.
  - A frame of a motion draws only texts that come into the view, for about 5 ms. The boards next to the view get their texts at rest
    (`LinesAhead`), without a new frame. A part of this work ends after 4 ms or 4 pictures. No part comes after a press, also when the first frame of the motion is late.
  - Each painted text goes through `world/letters.ts`: the layout measures the letters with a font size of 100 px. Some browsers round the width of each
    small letter to a whole pixel, so a title had other lines on another system. `letters.test.ts` finds a file that measures alone.
    - For books, cans, and cases, the canvas also draws the letters with this size and scales them (`writeText`). Chromium builds a variable font again for
      each new size, and that needs up to 4 ms for one word on a fast computer.
    - Labels and signs keep a font of their real size (`writeLabel`): the browser makes the typewriter letters bold itself, and at 100 px their strokes
      would be thinner.
    - Also at 100 px, Chromium on Linux makes a line up to 0.4% narrower or wider than a Mac, and a letter up to 1% of its size higher. A title that just
      fits then breaks in another way. So the sizes of the letters on the books, the cans, and the cases come from the font files, with two tables. The
      film room's script has `films/bandLetters.json`. `books/bookLetters.json` is a file beside the fonts, and it loads with them. Without it, the browser
      measures.
    - A known limit: the system gives the letters that our fonts don't have, for example emoji and the letters of Chinese, Japanese, Hebrew, and Arabic. The
      systems have different fonts, so these titles can break in other places. In a test library, that was the case for 78 of 641 books, 144 of 607 cans, and 6 of 28 cases.
    - The words that the browser sets on a page keep their real size: the layout of the address book and `inkPainter.ts` must count as the page does.
  - A font file can come after the room drew a text. Then only a picture whose own text has one of the new letters is drawn again. A thing with words of the
    reader names them in `texts` (see `Body`). A thing without `texts` has only words of the app, and it is drawn again only when the first files of all fonts
    come late. The spines come first, then four drawn titles in a frame, and then one thing in a frame.
- A book on a board uses the small image of its cover, and the book in the hand uses the medium one. The scene doesn't load
  the large one.
- A cover picture that arrives late changes no book on its shelf (P-119). Behind the shutter, each picture goes onto its
  book. Later, a book that the reader saw without its picture gets it when the reader takes it, or when the room opens
  again. The pictures go into their texture while the room is at rest, without a new frame. While something moves, no new picture
  starts to load.
- When a book opens, React builds its page in parts between the frames, and `InkPicture` paints the text for the 3D pages while the cover
  is still shut. The title page comes one frame after the card, and a condition for the page must be inside of `useDeferredValue`: otherwise, React builds
  all of it in one frame. The canvas of this picture stays in the memory of the graphics card where the browser can do that.
- Each graphics card draws the full picture, in a motion too (P-123): up to two pixels for one CSS pixel, smooth edges, and all shadows in
  each frame. A slow card never gets a worse picture. The room saves work that nobody sees instead:
  - `picture/Picture.ts` keeps the last picture with its depth. `SceneWatch` compares the scene with the last frame, and only the rectangles
    with a change are drawn again. A new size, a move of the camera, and a change of the light draw the whole picture.
  - The shadow pictures are drawn again only when a light or a thing with a shadow changed.
  - While the lamp changes, the lamp and the moon both draw all shadows. So the parts of one thing that never move against each other throw one shadow, in one call and in a
    coarser form (`shareShadow` in `objects/plainShadow.ts`, and `StandingRoom.addAll` for the furniture). A thin part needs a small `shadowCell`, or its shadow gets narrower.
    The projector and the toothed band of the film wheel throw their exact shadows (P-309): `shadowCell: 0`, and `hasToothedShadow` in `objects/wheelForm.ts`.
    Don't leave out one of the two pictures in a frame: a cover that turns is then in its own old shadow, and the whole inside of the cover flickers (up to 162 of 255).
  - `drawOrder.ts` draws the near things first and the wall last, and `SolidBuilder` puts the near triangles of a thing first. So a card
    computes no light for most of the hidden points.
  - The result is the same as a complete new picture, except for a few values at the round sides of a spine: by 2 of 255, or by 4 after a
    jump of the shelves over many rows.
    `scale/picture.spec.ts` compares them.
  - A rectangle still sends all books to the graphics card, because they are one mesh. So a small rectangle on the shelves costs about a quarter of a
    complete drawing (D-PERF4-1).
- The shared builders decide how fine a form is, and not each object:
  - `facetsOf` in `objects/roundness.ts` gives a round thing its facets from its radius. At four times the usual size, a facet is a third of a pixel away
    from the real curve. `turned`, `slab`, `tube`, and `SolidBuilder` use it, also for a cylinder, a sphere, or a ring of three.js.
  - A form with less than 13 segments keeps its corners: a nut has six. A form with many more segments than it needs stays as its caller drew it.
  - `BeamLight` looks straight at the wall, and its frame ends at the room. Outside of its frame, a light has its full brightness and no shadow, so the frame covers each place
    of an open thing and of a wheel that turns. A point of the picture of the shadows is smaller than 1.6 mm on the whole
    wall. `smoothShadows` reads 5 x 5 points with 9 reads.
- Two ways to save the room behind an open book were measured, and they are not in the code:
  - The room as a kept picture, with only its shadows drawn again. The picture was right, but the same frame cost 116 % (1366x768) and 133 % (1440x900,
    density 2) of a complete drawing while a book comes out. The number of complete drawings went down, and the time didn't.
  - Two kept pictures, with and without the light of the lamp, and the shadow of the book computed from the depths. This draws no room, but a pixel at the
    edge of a thing holds two things with different shadows. There, up to 67 of 255 steps were wrong, and the limit is 24.
  - The lamp can't use kept pictures while it switches: it swings, so all its shadows move.
- A change that `SceneWatch` can't see stays invisible. It sees matrices, attributes, uniforms, materials, and the versions of textures. When the
  graphics card draws into a texture that a thing already shows, call `countDrawing` in `picture/reach.ts`.
- All motions have one clock. A frame moves them by a tenth of a second at most, in steps of 1/24 second or less. So a slow
  computer shows a motion in fewer frames, and it still shows all of it (P-103).
- In a browser without a graphics card, the processor needs about half a second for one frame. `findWebGl.ts` finds it by the name of the
  renderer, and `NoCard.tsx` shows a note instead of the room, with the way to turn the graphics card on. Only the tests draw the room there:
  `prepare` in `scale/silent.ts` sets the switch `roomWithoutCard`. They get the few pixels of `SOFTWARE_MOTION` and no antialiasing (P-122).

First picture (P-102):

- `web/firstPicture.ts` puts the shutters into `index.html`: HTML and a `<style>` element, without `style` attributes. They are there before the
  app, and nothing on them moves until the app knows the setting for the motion.
- Each room has its own shutter (P-164). `first/looks.ts` has the shutter of each room ID, because the page needs it before the script of the room.
  `headless/rooms.test.ts` compares this list with the descriptions. One small script runs before the first paint
  (`ROOM_SCRIPT` in `firstPicture.ts`). It reads the last room of the browser, puts its ID on `<html>`, and the style sheet chooses. It is a file of the origin, because the
  policy allows no script in the page. It accepts only the IDs in the list.
- The room in the storage can be one that the account doesn't have, for example after another reader signed in. Then its shutter stays, the first room of the account comes
  behind it, and the shutter lifts on this room.
- The curtain (`web/firstCurtain.ts`, `first/curtain.ts`) has 12 folds. Each one has a part of the hem and a lamp that `--first-progress` lights. In the lift, both sides
  of a fold follow the same curve as its neighbors, so the hem has no step. Only `transform` changes. With reduced motion, the curtain doesn't go up: it fades.
- `first/progress.ts` has the real waits of the load and the share of each one. The sign of progress on the shutter moves
  when one of them ends, and with each part of the shaders that is ready. It never goes back. With reduced motion, it moves only
  when a wait ends.
- Behind the shutter, `Motor` runs each motion to its end in a few frames, and the picture of the rest comes at once, in full
  quality. The shutter rolls up when this picture is there and the room draws no more frames. Until then the room is `inert`, and a screen reader hears only the status of the shutter.
- A page that is ready within 300 ms of its first paint has the same lift in less time (P-103). With reduced motion and
  without WebGL, the shutter fades. After that, it isn't in the page anymore.
- The page names all scripts of the first view, so the browser loads them at the same time (`scripts/preloadRoom.ts`). three.js,
  React, and the Kotlin client have their own files. Their names change only with their content.
- `Engine.prepare` compiles all shaders before the first frame, also the ones of the objects that come later, so no motion
  waits for a shader. `PatientCompiler` in `materials/patience.ts` gives at most three programs at a time to the graphics card, and asks
  later whether they are ready. A question that must wait would stop the page: Firefox compiles one program after the other.
  After the start, for example for the next room, each program has a task for itself, so the page can answer an input between two of them.
- The forms of a room go to the graphics card before the reader sees them (`picture/FormLoader.ts`), also the ones outside the window and the ones of an open book or can.
  Without this, three.js sends a form in the first frame that shows it. The points go in parts of about 350 kB while the shaders compile, and then the triangles. The room
  opens as early as before. For the room beside the current one, each part has a frame of a motion for itself. A form that is there already doesn't go again.
- `picture/PicturesAhead.ts` does the same for the words on the things outside the window, one picture in each part of the idle time. Before the way to another room, several of them go in one frame. A hidden thing keeps its picture for itself,
  because the pictures have a budget.
- Meanwhile, the library comes, and `ItemField` draws the first texts of the spines in parts of about 30 ms. The shutter
  waits for the last part.
- The shutter also waits for the cover pictures of the books in the view, but for at most 2 seconds (`COVERS_MS` in `useShutter.ts`).
- All solid things have one shader, and all parts of a book have another one. A thing chooses its parts with uniforms and not
  with `#define`, because each new source is a new program. Put a new surface into `solidMaterial.ts` as a uniform.
- When the code of the room doesn't load, a paper on the shutter has a link to try again. When no script runs, the style
  sheet shows the paper after 20 seconds.

Ways of the books (P-089):

- A solid thing never passes through another one. `scale/collisions.spec.ts` checks each frame of the known motions. The
  stress tests check random actions: `scale/stress.spec.ts` in the browser, and `headless/stress.test.ts` and `headless/stressAtOnce.test.ts` in Node. A
  failure names the library, the seed, and the round.
- A book comes straight out of its row, passes in a lane in front of the shelf, and goes straight into its gap.
- `planShuffle` in `shuffle.ts` gives the lanes to books that change their places together. Two books share a lane only
  when their ways don't meet. For many lanes, the books go in rounds. A book to or from a hidden board goes straight up or
  down, and the furniture cuts it.
- A book in the hand or on its way alone has a lane in front of these books. A later book has a lane further in front.
  No lane is in front of `LAST_LANE`, because the papers of the reader are there. Without a free lane, the action waits.
- A book that goes from its row into the crate passes behind the hand (`ItemField.laneBehindHand`). The hand can stay in front of the
  row, so the book would wait forever without this. An example is a book that the server didn't let out of the crate.
- A book that is still on its way into the crate when the user empties it comes into the crate first. Then it falls
  (`Actor.mustPlunge`).
- No motion waits with a time limit. A state of the library that can't start yet stays in `Engine.next`, and the motions
  on their way run faster until it starts. `ItemField.canArrange` lets it start only when each of its waits ends: a motion
  waits only for motions that started before it.
- The things in front of the shelves take turns: the books, the doors of the hidden boards, the labels, the duster, and the
  index cards. An index card comes out of its drawer and goes back only when nothing else moves there. When books move, the
  cards that are out come in front of all lanes, at the same place on the window (`Papers.makeWay`).
- The duster goes to its hook or leaves it only while no book is in the hand. A book opens only while the duster is on its
  hook.
- The doors of the hidden boards open for a new shelf only after each new book has left the lift.
- The porter's trolley comes only while nothing is in front of the bookcase: no paper, no open drawer, no open door, no thing in the hand (`Engine.isFrontFreeForTrolley`).
  The delivery card waits for the same things on each of its ways, because it passes at the depth of a label in the hand (`CardGates.areHandsEmpty`).
  While it stands, a thing that needs the space behind it asks `Porter.makeWay`. The trolley then rolls out, and it comes back when the way is free again.
  The things in front of the shelves pass its deck and its books, as they pass the counter of the lift (`ItemField.setTrolley`).
- "All to …" gives each book its place in the library at once. `Porter.arrange` holds the books back that are still on the deck or in a later load, so each one
  makes its way from the deck.
- A load changes only while the trolley is out of the view. The trolley ends the frame at each stop (`Motor.endFrame`), so also a slow computer draws the stop.
- When the user moves the shelves away from the place of a new book, the shelves show this place until the book is there,
  and then they go back (`Engine.detours`).
- An index card on its drawer stays at its place in the room while the camera goes down to the front desk.
- When the reader signs out, each book goes to its place first. Then the shelves leave with their books. A reader who signs
  in before the shelves are gone gets their library after that, and until then nobody can use the room
  (`Engine.isSwitching`).
- A book that is still in its row blocks no other book. It takes its lane when it starts, in front of the books that are out.
- A single book comes out of its row at once, or its action doesn't start. So a book in front of a gap never waits for a book
  behind it.
- `moveRow` in `rowSpace.ts` moves the books on a board. A book slides or leans only as far as the books beside it let it.
- A flying book has gates (`Gate` in `Actor.ts`). It goes into its gap only when the books beside the gap made room.
- During a tidy-up, the books that keep their order slide, and the other ones fly. They come out after the duster passed
  them.
- The book of the reader leaves its row before it turns. Its cover is shut before it goes back into its gap.
- The books in the crate stay until the user takes them out or empties it. Its bottom is a trapdoor. `?crate=5` or `?crate=full` puts books of the demo
  library into it.
  - `CrateLayout` in `shared/client` is the only code that knows what fits, and it gives each place. `CrateShape` has the measures of the object, and
    `headless/crateLayout.test.ts` compares them. A book that gets thicker by a lookup presses the others, and the crate is full then.
  - `BookcaseView` and `CrateView` have the number of their library. The room shows only two views with the same number (`useSameLibrary.ts`), so a book is
    never in both or in none.
  - The floor has a real hole and a dark shaft (`trapHoles`). `Trapdoor` moves the boards in the same step as the books: a book
    pushes the boards under it down, and they open when it falls.
  - `layBoard` in `floorBoard.ts` cuts a floor board around the hole. The parts of one board have no edge between them, and their grain goes on.
  - The first pull at the ring opens a gap, and only the second one calls `empty`. The books fall when the view model has
    `lastFall`, so after the answer of the server.
  - The other books in the crate slide only while no book goes in or out and the bottom is shut (`ItemField.shiftCrate`).
  - A friend's room has no crate. Its floor is another mesh without the trapdoor, and the shades of the crate and of the duster are away too.
  - An open book from the crate or of a friend (`ReadOnlyPage.tsx`) has no view model that can change it. A crossed-out line opens there (`StillCrossedLine`), but it has no words to write it again or to rub it out. `PulledBook` brings it up between the other books first. The
    crate gets no other books until it is back.

DOM mirror (T-075):

- Each shelf is a list with all its books, and each object is a button, a switch, or a slider. The elements aren't
  visible, and the scene shows the focus.
- A mark of the focus shows only while the reader moves with the keyboard (P-215). `watchKeyboard` (`keyboard.ts`) knows it: a key
  that moves the focus or presses a thing starts it (Tab, the arrow keys, Home, End, Page Up, Page Down, Enter, Space), and a press of the pointer ends
  it. In a field, only Tab counts. The engine and the bookplate ask `isMovingWithKeyboard`. The styles start with `:where(:root[data-keys])`, which
  doesn't change their priority, and a rule in `world.css` takes away each outline without it. `:focus-visible` alone isn't enough: the browser also matches it when a script
  moves the focus after a click.
- The mirror and the pointer use the same items, so an object has the same name and action for both.
- Without WebGL 2, the mirror is a visible list.
- A text that the user reads or types is a DOM layer over the 3D page, for example the library card (`Page.tsx`).

Papers in front of the reader:

- `PaperLayer` connects a 3D paper with the DOM text on it. Both take their place from one rectangle of the window in CSS
  pixels, and each frame of a motion moves both. A paper has a home, for example the place of a label on its shelf.
- `buildSheet` (`paperSheet.ts`) makes each sheet: a front, a fine cut edge that is bright at the top and dark at the bottom, the sides, and a blank back. A
  slip is 0.28 mm thick, and a card 0.55 mm (`PAPER_MM`). A picture on a sheet keeps the fibers at their real size, because the geometry has them in `spread`.
- A paper keeps its real size. It comes nearer, so it gets larger as a thing in front of the camera does. It comes in one of three ways:
  - From the hand of the librarian, below the window (`fromHand` in `slipRect.ts`).
  - Out of a pocket or slits (`ScreenPose.peek`): the first half of the way is a slide, and `SheetCrop` hides the part that is still inside.
  - From its own place in the room, for example a label from its shelf.
- Each way starts from rest and has nearly one speed: a short spring (`motion.paper`) follows a target that moves for a longer time (`motion.paper-take`). A paper that a hand draws out from behind other things takes longer (`motion.drawn-take`).
  `pnpm catalog:pace` measures how each motion of the catalog is spread over its time. The paper leans back a little on its way, but not a card in a drawer beside other cards, and not the ink pad with its stamp. The lean is exactly 0 at both
  ends, because `isStill` starts the next step, for example the letter that comes out of its envelope.
- The marks for the keyboard are strokes of a pen, for all papers in `world.css`: two lines below a word, one line below a field, and one stroke in the
  margin of a field with many lines. A selected text has the ink of a marker. A transparent `outline` stays for the high contrast mode of the system.
- The DOM is always above the canvas. While the ribbon card or the stamp is over an open book, the pages show the picture
  of their text, and the elements are transparent. The engine changes both in the frame that it draws (`showText` in
  `PulledBook.ts`).
- The shader puts the picture on the page after the light, with the colors of the screen. On a book at rest, one pixel of
  the picture is one pixel of the canvas. So the picture looks the same as the elements.
- The light of the lamp gets weaker with the distance, but the words must stay readable at each place of the window. So the
  shader lifts a paper in front of the reader near to `light.day-page` (`solidMaterial.ts`). A part of the shadows stays.
- With the lamp off, the papers have the inks `color.night-ink.*`, and `light.night-page` keeps the pages bright enough to
  read. The inks change when the lamp has a quarter of its light.
- A paper that closes gives the focus back to its object in the same render (`giveBack` in `useFocus.ts`), so the next key
  finds it. An open book does it when it is back on its board.
- `StampTool` presses the stamp on a point of the window. The rating stamp lies on its side beside its pad (`padPlace.ts`). It gets up, takes its ink from the felt in
  `motion.ink`, and falls on the paper. The ink appears at the contact, `motion.stamp` later. Then the stamp lies down again. `stampForm.ts` has the forms of the stamp and
  of the tin with the felt. The stamp for the words has no pad and comes from outside of the window.
- `RatingStamp` has the state of the stamp for the ratings: the face of the brass wheel (`RatingWheel`), and the print that
  the paper shows. The view model gets a new rating at once. The print changes when the stamp hits the paper. `InkPad` has
  the control for the wheel.
- `FoldedNote` is the private note in the pocket. It isn't one of the `papers`: it is a part of the open book, so it moves with the book.
  `noteShape.ts` gives its places and folds. `PrivateNote` has its text. While the note moves, a picture of its own is on its panels, with the
  same shader as the pages. The picture goes away with the book. The cover of the book waits until the note is in its pocket.
  A crease is a steep slope at both sides of a fold. The light on a page is even, so `folds` of its material gives the light and the shadow of the creases back.
- `useWholeLines` slides a long text by whole lines, on the library card and on the private note.
- `CrossedLine` is a crossed-out line of the card and of the note. `lines.ts` finds the same line again after a change, because its ID changes when the user
  crosses it out or writes it again. Only one line of the open book is open at a time (`crossedLines.ts`).
- `PenStrokes` draws the strokes through a crossed-out line. It measures the rows, so each stroke ends with its words.
- `RubberTool` rubs a text out. While it moves, the pages show the picture of the text, and `inkPainter.ts` leaves the rubbed part out (`data-rubbed`,
  `rubbing.ts`). The rubber waits at the place of the ink pad, so the pad comes only after the rubber is away. On the note, it waits beside the head of the sheet.
- `ringFill` in `ratingRing.ts` gives the filled part of the ring for the card and for the sticker in `paintSpine.ts`. The
  painter of the page picture (`inkPainter.ts`) draws the circles and the paths of an SVG picture.
- `LabelRing` is the ring on the wall. It uses the names and the material of the spare label holder, so it needs no texture. A label that comes back is drawn by the ring until it is in
  front of the furniture, because the labels of the shelves have the light of the bookcase. A label from the hand waits in front of the doors until they are open.
  The hook of the ring is always in the wall, also without a ring (`tagRing.ts`). Each old label is in a case with the
  form of a luggage tag (`caseForm.ts`): two layers of card, a window, and an open lower end. The label is the paper strip that it was on its shelf, and it
  never changes its form. The words go down along the case. `planCases` (`ringPlan.ts`) gives the places in two fans of five, and no case covers a name.
  `freeBelow` (`ringPlace.ts`) measures the wall between the hook and the crate as the reader sees it, and the twines get shorter when it is low.
  `caseMoves.ts` has the ways of the case, of its label, and of its card with the question. The chosen case swings up level on its twine. Its card turns with it,
  slides out of the open end, goes around the end, and opens below it. The colors of the cases and of the twine are a part of the picture with the names (`patchOf` in `TextSheet.ts`).
  At rest, the ring is two drawings: the brass with the nail of the spare labels, and the papers with their twine. Each of them has simple forms for its soft
  shadows (`joinWithShadow`), because each frame of the lamp draws the shadows two times. The papers lie closer to each other than `bias` and `normalBias` of the
  lights allow, so each paper is 3.9 mm nearer to the light in the picture of the shadows (`SHADOW_LIFT`), also while it moves
  at the wall. A paper that comes off the wall is at its own place.
- The strip of the crate (`CrateStrip`, `stripRect.ts`) has its home behind the books. While it moves there or comes from there, `Papers.hasPaperBehind` holds the
  next change of the library. While it goes home, the books in the crate keep their heights and the gap stays open. A paper starts on its way in a layout
  effect, before the room gets its new books. `drawnOut.ts` has its way: the strip always goes through one line above the books, its upper edge comes to the
  reader first, and below the lever it only slides along its own plane. Each room says with `lever.below` how low its lever ends.
- The chain of the lever is one closed loop of instances (`chainLoop.ts`). It moves with the gear, and each link goes to the place of the next one.
- `WheelObject` is the reading wheel of the wishlist, see [The reading wheels](reading-wheels.md). `wheelPlan.ts` has its sizes and the places of its trays, and
  `wheelForm.ts` has its geometry. `WheelWay` says which board of the pile lies on which tray. A load changes only while the wheel is at a whole tray, because then
  nobody sees the trays behind the front ones. So `Travel` draws one picture at each whole tray that a turn passes. `Rack` (`books/racks.ts`) gives the
  place of a board for the bookcase and for the wheel.
- `OldLabels` has the words of the ring from near. The ring never leaves the wall: `CameraRig.goNear` brings the camera to it and back to the same place, and the
  words follow the papers. The names on the wall get more pixels before the camera starts, and give them back after it. A low window shows a part of the ring,
  and the camera goes to the label with the focus. A tear goes through a case and its label below the hole. The large part turns and falls
  (`tornTag.ts`), and the stub stays on its twine. The empty ring then leaves up with its stubs. An empty case waits on the ring for the next label. Without
  one, a new case comes down from above the room, goes back over the wire, and hangs itself on the ring (`comingFrom` in `caseMoves.ts`). The other cases make space
  only when the new one goes between them. The label starts when its case hangs (`LabelRing.expect`), so one thing moves at a time. The books of the shelf start in
  this time, and the label then waits for them too. `Glide` (`springs.ts`) gives these ways a fixed time. Only one label comes to the ring at a time.
- `tearing.ts` has the tear of an old label and of a letter: the hands bend the paper, the tear runs from one edge to the other one, the pieces turn away from each other,
  and then they fall. `finePaper.ts` cuts the flat paper into small triangles, and the processor moves its points, so no shader is new. The ID of the paper gives the line
  of the tear. A card with words on the page tears flat (`fallOf` in `tornFall.ts`), because its words can't bend.
- `CardRibbons` draws the ribbons of the ribbon card, also the cut ones with their open threads, and it moves the needle.
- `ProblemSlip` says why the room couldn't save something. `useProblem.ts` chooses the problem of the open book, of the card catalog, of a shelf, or of the ring. The slip lies
  beside the crate or beside the open book (`slipRect.ts`). It has no time limit: it goes away after "Put away", or when the action works.
- `tryAgain` of a view model does the failed action again. `canTryAgain` says when that can help (`Problem.canPass`). It loads the library first, so a
  change that the server saved already isn't sent again.
- A removed book is in the mode `crate` of its `Actor`. It isn't in the layout of the library then.
- `CatalogCard` shows the index cards of an open drawer. Each kind of card is one `IndexCard`: for one book, for a card by
  hand, and for a list. `GuideCards` is the guide behind them, and its tabs are a value. `FilmCatalog` has the cards of the films and series.
- `catalogKind.ts` brings the two view models of the card catalogs into one form, `CatalogState` and `CatalogModel`. `useCatalog`, `ResultCards`, and the common
  cards read only this form. `RoomDescription.catalog` says which view model a room has and what each drawer brings.
- The filled index card of an item comes out only after the open item is back at its place (`correct` in `World.tsx`).
- `placeCard` (`catalogRect.ts`) puts the card on the upper edge of its drawer. In a narrow window, the camera first goes to
  the part of the bookcase with the drawer. The choice of a shelf moves nothing. While the books of a list come out, the
  card stands beside the opening of the drawer.
- `CardSheet` builds the card with its thickness, the hole for the rod, and the thread into the drawer. All sizes of the
  text come from `size.card-line`, the distance between two printed lines.
- A card has two sides. `Paper.turnOver` turns it, and the text changes in the frame in which only the edge is visible.
- No text can push a word off the card. A long text ends with dots, the names of the shelves scroll on their side of the card,
  and lines without a book are on several cards with 3 lines each.
- The text of a card is above the canvas, but books pass in front of the card. `Papers.uncover` cuts the outline of each
  such book out of the text in each frame (`cutOut.ts`).
- A push on the drawer, a click on the furniture or the wall, and Escape close the drawer. The view model keeps all texts.
  Only "Tear it up" and "Another list" clear a card.
- `useCatalog` connects the drawers, the cards, and the way of the new books. A drawer stays open until its card is down and
  the last book of a list is out of it (`onDrawerFree`). A single new thing comes with the lift, so its drawer shuts after its card. The user can add one book while a list is on its way.
- A book from a drawer has the legs `rise`, `forth`, `across`, and `in` (`Actor.emerge`), and `carry`, `above`, and `down` on
  the way back (`Actor.store`). It takes a lane in front of the shelves like a book from the hand, so the gates of
  `ItemField.isOpen` keep it away from all other books. Only one book at a time is over a drawer.
- A single new book comes up with the lift in the counter beside the drawers, at its full size. `objects/liftPlan.ts` has the sizes and the
  motion without a picture, `liftForm.ts` the forms, and `LiftObject.ts` the moving parts. One winch does all: its first turns open the
  flaps, and the next ones raise the platform (`Winch`). `LiftRun` says who is on the platform and when the lift shuts.
- The furniture moves the board of the new book into the view while the book comes up. The book waits on the platform until this board is at rest
  (`ItemField.isPlaceReady`), and then it goes to its place in one way.
- A book from the lift has the legs `raise`, `forth`, `across`, and `in`. Its lane is always in front of the open flaps. A book whose way goes
  through the place of the flaps waits until they are shut (`ItemField.isLiftClear`). The lift doesn't start while such a book is on its way
  (`ItemField.needsOfLift`), so none of the two waits for the other one.
- `LiftPlace.shows` is the side of the new thing: a book shows its cover and stands against a rail, and a can or a case shows its edge and stands in a groove of the
  platform. `rooms/films/liftCounter.ts` has the counter of the film room.
- The counter of the lift stands in front of the furniture. A thing in the hand that is lower than its top stays in front of it (`Boards.clearAt` with
  `bottom`). While the flaps are open, the counter counts as high as they are.
- The books of a list come one by one. When more than 10 books wait, the same motion plays up to 3 times faster. The books of
  a list that is taken back do the same.
- A book waits in the drawer or in the lift for its cover for at most 1.2 seconds. Without a picture it has its cloth cover with the title.
- `Travel` moves before all other motions of a frame (`Motor.lead`), so a book never is one frame behind its board.
- Escape closes the innermost thing first: a form or a card, then the book.

Friends in a room:

- The logic of the friends doesn't know how a room shows them. `RoomDescription.friends` (`FriendsDescription.ts`) has the form: its 3D objects, the papers in front of
  the reader, and their late script. The book room has the address book with the letters (`friends/book.ts`), and the film room has the television set
  (`rooms/films/friends.ts`). Without WebGL, both rooms show the plain pages of the book (`plainFriends`) and a
  button for the letters (`letterButton`).
- `FriendsForm` is everything that the engine knows about a form: how near it is, if it is at home, and what covers its words. `bookForm.ts` is the one of the
  address book. No other code of the engine names the book, the rack, or the letters.
- `useFriends` has the view models and the way of the object: `none`, `open`, and `leaving`. The steps are pure functions in `flow.ts`. The visit of a card waits
  there until the object is at its place.
- `useFriendsHand` has the one thing that the reader took: a friend, an empty card, or an invite. The first press asks, and the second one ends it. The steps are pure
  functions in `hand.ts`.
- `friendsPlain.spec.ts` does each function of the friends in both rooms without WebGL.

Address book:

- `FriendsRack` and `AddressBook` are two objects in `web/src/world/objects`. `planRack` gives their places from the place of the bell, so they move
  with it. The rack has the item of the pointer, of the keyboard, and of the mirror. Its second space is for the letters.
- One body has all states of the book: in the rack, on its way, open, and with a turning leaf. Three springs move it: the way, the cover, and the
  leaf. The book leaves its rack only when no other thing is in front of the shelves (`canLeave`).
- The cloth of the shut book is one mesh, and the wires of the rack throw no shadow. So the book in its rack has only four meshes: the cloth, the pages, the label,
  and the word on it.
- `LiveForm` is a surface that bends: it asks each patch for its points again, so paper keeps its length and its texture. The spine, the pages at both sides
  (`PageStack`), and the leaf that turns (`TurningLeaf`) are such forms. `bookForms.ts` has the shapes.
- The page materials make the light of the room even, so the words stay readable. So the shadows on the pages are in the brightness of their points (`dim`, `pageTint`).
- `Handled` moves the book, its cover, and the leaf: a thing follows a hand, starts softly, and lands with the rest of its speed.
- The front desk waits until the book is in its rack (`isBookLeaving` in `useDesk`), because the camera moves down with it.
- `BookPages` and everything below it is a late script (`bookScript.ts`). The rack and the shut book are in the script of the room. When the reader presses the
  book before the script is there, `OpenBook` brings the shut book to the reader, and it waits there without a frame. The cover opens after the first
  `setPages`. When the script doesn't load, the book goes back, and `ClaspSlip` has the reason and "Try again".
- `BookPages` has the words. They are HTML on the pages, and `quad.ts` puts them into the perspective of a page that turns.
  On the leaf, `WordStrips` shows them in seven flat strips that follow its bend. In front of the reader,
  the pages have no perspective, so the letters lie on whole pixels. The cards, the tabs, and the pocket are parts of one mesh for each side.
- `layOutPages` fills the pages once for each opening. So a torn card leaves its slits empty, and no card jumps below the pointer. Only the open pages
  are in the HTML. A hidden list for the screen reader has the friends of the other pages, and it is there only while the book is open.
- `CardInHand` is a card in front of the pages, with its way out of the slits and back. `FriendCard`, `EmptyCard`, and `CallingCard` are its contents.
  Each press except the second one puts the card back. `tearLine` gives the torn edge, and `TornCard3D` moves the halves. The words of the pages are
  HTML over the canvas, so `FriendsForm.cover` cuts a hole into them below each card.
  The rubber hides the words too, but the reader still reaches the boxes and the words below it. So its hole is a mask (`rubberMask.ts`, `FriendsForm.coverWithRubber`)
  and not a `clip-path`, which takes the presses away. WebKit shows nothing outside of the box of a masked element, so each tab has its own mask.
- A sent card gets its place while a leaf turns: `BookPages` keeps the old layout for the pages that the leaf doesn't uncover yet, and `followCards`
  keeps the tabs.
- When the friends didn't load, a clasp holds the cover (`setClasped`), and a press on the book shows a slip with the reason.
- `Engine` hides the rack, the book, and the letters in the room of a friend (`visit.hidden` in the description of the room).

Television set:

- `FriendsSet` in `rooms/films` is one body: the set, the rack, and the cartridges. It has five meshes: the walnut, the brass, the glass, the knob, and everything with a
  printed color. `PartsMesh` keeps all cartridges, the reel, and the film in one mesh, and moves the points of the parts that move. So a cartridge costs no draw call.
- `friendsSetPlan.ts` has all places and the near view. `rowLoop.ts` rolls the row through the closed half, where the cartridges get other names. `rowChange.ts` brings a new
  cartridge into the row and takes one away, one change after the other. The row changes only while the reader is near and holds nothing.
- `handWay.ts` and `slotWay.ts` are the ways to the hand and to the slot. A thing that turns back in the middle of its way goes back on the same way.
- `SetPicture` is the one picture with all colors, names, and plates. A new name writes only its own part. `isPaperOpaque` of `solidMaterial` gives the light of a paper only
  to the labels, so the cases keep their color by night.
- `TubePicture` draws the glass: the line, the room of the friend, the snow with the reason, and the dot. `tube.ts` has the times.
- `SetPapers` is a late script (`setScript.ts`). It puts a button on each cartridge and has the hand, the leaflet, and the slip. `CartridgeInHand` has the words on the broad side.
- `FoldedSheet` is the leaflet of "You" and the sheet of a letter: three leaves that unfold when they are clear of the case (`foldPlan.ts`). Its words are one HTML element. Until the sheet is flat,
  this element shows only the first leaf, and inert copies show the other two.
- `HolderContext` lets `FriendCard`, `EmptyCard`, and `CallingCard` work in both rooms: the thing in the hand is a sheet of card or a cartridge, and `useCardTexts` gives the words
  that fit to it.
- `waitSign.ts` says who shows the wait of a visit. The set shows it until the first answer, and the door comes after that. A refusal before the door is snow on the glass.

Letters:

- The letters are a part of the form of the friends (`letters` in `FriendsDescription.objects`), so another room can show them as another object. The film room has no letters yet:
  they wait in the room of the books. `useLetters` has the logic for all rooms.
- `FriendsRack` also builds the chute, in the same mesh as the rack. `Letters` has the envelopes. While they stand still, all of them are one mesh. So a room with
  letters needs one more draw call than a room without them, for any number of letters.
- `useLetters` keeps the order in the rack and the phase of the letter in the hand. The order changes only while no letter is in the hand.
- `Letters.settle` brings the rack to the last list. It does this only while the room is calm (`isCalm`), so a letter never comes during another motion. The engine calls
  it at each rest.
- `LetterPaper`, `LetterWords`, and `Envelope3D` are in the late script of the address book, because an accepted letter always needs its pages. The way of the paper
  begins at the envelope of the rack (`placeOf`).
- The height of a sheet comes from its words. `LetterPaper` measures them before the paper comes.
- `useFriends.openForCard` opens the book for the card of a new friend. The book opens without this card. Then a leaf turns to its page, and `onSlot` gives the
  place where the card goes.
- An accept is complete when the letter is gone and the friend has a card. A letter that is gone without an answer of the reader isn't valid any more.

Front desk:

- The desk belongs to the place of the reader, not to the room: it stays at the same distance from the camera in each
  window. `planDesk` gives this distance, so the reader card always has a size for reading and typing.
- The reader has three views: the library, the desk, and the open drawer. `CameraRig.look` moves the camera up or down
  and shifts the lens. The camera never turns, so the DOM text fits on its paper without distortion. In a narrow
  window, the reader leans back from the open drawer.
- In the library view, the desk is completely below the window. The bell on the bookcase (`DeskBell`) calls it. The
  camera goes down only so far that this bell stays in the view, and the desk comes up for the rest. The desk follows
  the camera to each side, so the card is in the middle at each stop.
- The place of the desk is only right at a usual place of the camera (`CameraRig.isAtUsualPlace`). In a near view of the wall, and on the way to it and
  back, the desk isn't in the scene. The rig keeps the order: the near view ends completely before the desk comes, and the desk goes down completely
  before a near view starts. `scale/views.spec.ts` goes into each view and out of it with the collision check. A new view needs its way there.
- The floor of the room ends at the desk (`Engine.floorEnd`). The desk is lower than the floor on the window, and the
  floor would cover its front.
- `World` mounts `ReaderCardViewModel` in `useDesk`. It asks for the session again each time that the page becomes
  visible.
- `DeskPaper` puts DOM text on a paper that is a part of the desk. `DeskObject` reports the place, the axes, and the
  hidden parts of the paper in each frame.
- `DeskCards` moves the two cards in the slot: the card of the reader and the blank card of a new reader. To change
  their places, the front card sinks, the other one rises over it, and both change their planes. A change on the way
  goes the same way back. The words of a session change only while the cards are out of the view (`renewCard`), and also the words of the own card and of its two forms.
- The hand pushes a card into the slot or pulls it out (`useHand` in `ReaderCard.tsx`). Enter and the invisible buttons
  do the same. Without a session, the desk holds the card.
- `RailRun` has the moving parts of the rail: the cord, the wheel, and the catch. It belongs to the desk and knows only the two ends of the thing that runs there. `DeskObject` asks it
  before a walk starts, so the catch lets go first. `DeskWalk` moves as the weight does: faster to the left, even to the right.
- `DeskObject.free` decides which parts can move now. The drawer waits for the felt cap.
- While the reader is at the desk or signed out, the slip and the labels that the user types on go away. The slip
  comes back after that. The text of a label stays in its view model for the same reader.
- Without a session, `Engine.setAway` moves the shelves of the reader up and out of the furniture, and empty boards
  take their place. Then the engine forgets the books. An open book, a label, and the duster go back first, a book on
  its way finishes it, and the books in the crate sink.
- The choice of the motion in the drawer is stronger than the setting of the device. `design/reducedMotion.ts` has the
  result, and the style sheets read it from `data-motion` of the root element.
- The text of a password is only in its field and in the view model. The test hook and the mirror never have it.

Test hook:

- The hook and the collision check are a script of their own, `testHook`. `App.tsx` loads it together with the engine, but only in a build with demo data and
  in the development server (`testScript.ts`). The build for readers has no such script, and no address turns it on. `chunks.test.ts` fails when a
  file that only the tests use is in a script of that build.
- With demo data, `window.room` has the measured values of the scene: the books, the collisions of their 3D boxes, the
  pixels in front of the furniture, and the number of the frames. `failNextChange` makes the next save fail, and
  `failNextLookup` makes the next lookup or search fail.
- `room.addressBook` has the state of the address book, `room.friendsOnServer` the addresses on the server of the demo, and `room.seenByFriends` what a
  friend gets. `failFriends` makes the friends fail. `requestsOnServer` has the addresses of the sent requests, `openInvitesOnServer` only the number
  of the open invite links, and `declineRequest` declines a request on the other side.
- `room.letters` has the envelopes in the rack. `requestFromMany`, `simulateFriend`, and `askForLetters` bring a letter or take it back, and `knownBySender` has what a reader
  of the own instance knows about the demo account.
- `window.desk` has the moving parts of the front desk. `failNextEntry` makes the next sign-in or registration fail, and
  `endSession` ends the session.
- `watchCollisions` starts the check for things that pass through each other (`collisions.ts`), and `stopCollisions`
  returns its report. The volumes are oriented boxes around the drawn parts. A part that doesn't fill its box, for example a round disc, also has
  the slanted sides of its form. A sheet that bends has one box for each strip (`BENT`). The check has 120 samples for one second of
  motion and a tolerance of 0.5 mm, or half of the thickness of a thinner thing. Between two samples it looks each 4 mm along a straight way, and it finds
  a thing that goes completely through another one. A thing that turns around a line goes on an arc, so the check allows it the distance between the arc
  of its middle and the straight way. While something turns fast, or a paper goes fast, the check has up to 8 times as many samples. It ignores feathers, cords, and ribbons, the parts that the furniture hides, the
  parts outside of the window, and two parts of the same object, for example two labels. Without a test, nothing of it runs.
- `pnpm test:scale` uses it to check the scene with 2,000 books.
  `SCALE_PORT` gives the tests another port, so two worktrees can run them at the same time.

### Performance budgets

The room must be smooth on an average laptop from 2015 on and on a phone from 2020 on, with the full picture: at least 30 frames in a second for
everything that a person sees (P-122, P-123). A laptop that is 4 to 6 years old must have 60.

| What | Target with 2,000 books |
|---|---|
| Frames of a motion | 60 in a second on a laptop that is 4 to 6 years old, 30 on one from 2015, and none longer than 33 ms |
| First changed frame after an input | 50 ms |
| Shutter with the sign of progress | 1 s with a warm cache, 2.5 s with a cold one |
| Room ready, the shutter goes up | 4 s |
| Room at rest | No frames |
| Memory | Less than 500 MB, and no growth when a book opens and closes 50 times |

Nobody measured the room on such computers. Two stand-ins run in Chromium on a fast one, an Apple M4 Max:

| Stand-in | Graphics | Scripts | For |
|---|---|---|---|
| Laptop that is 4 to 6 years old | 7 times slower | 4 times slower | Intel Iris Xe |
| Average laptop from 2015 | 30 times slower | 6 times slower | Intel HD 520 and UHD 620 |

- The factors of the graphics come from public OpenCL results of Geekbench: an M4 Max has about 115,000 points, an Iris Xe 13,000 to 19,000, a UHD 620
  4,300 to 5,500, and an HD 520 about 3,500. So an HD 520 can be 32 times slower.
- One core of a laptop from 2015 is 3.5 to 4 times slower than one of an M4 Max. The factor 6 leaves space for other programs and for a processor
  that is hot.
- `--slow N` lets Chromium run the scripts N times slower.
- `--graphics N` is a card that is N times slower than an M4 Max at its full speed. It draws each thing many times in one call, and the card can't leave out
  hidden pixels. One copy needs about as long as one drawing of the room on a warm card (1.0 to 1.2 times), so N copies are N times slower.
- A card saves power when it has little to do, so the time of one frame is no measure: the same frame needed 1.0 ms and 1.8 ms on one day. `scale/graphicsCard.ts`
  measures a fixed drawing on a warm card right before the room, and it takes fewer copies when the card is slower at that moment.
- **The target is one number: the card from 2015 needs 0.6 ms for one layer of this drawing** (one million pixels, five textures, four lights). That is 30 times the
  0.0195 ms of an M4 Max. The factor is uncertain: Geekbench gives 21 to 33, and the numbers of the makers give up to 46.
- `--graphics` doesn't slow the copy of the picture to the screen, the uploads, the compiler, and the memory, and it has no heat. So a real laptop can
  be slower.
- Use one of the two switches at a time, so a long frame shows its cause.
- Don't wait with `expect` while a motion is measured. Until it is fulfilled, it writes a text of the complete page, and with slow scripts this stops the
  frames for a second.

The frames of 20 motions with 2,000 books, with scripts at full speed. The screen has 60 pictures in a second, so a frame is in time when it comes with the
second picture at the latest (33 ms). The next longer frame has 50 ms.

| Window | Laptop | 21 times slower | 30 times slower | 46 times slower |
|---|---|---|---|---|
| 1366x768, density 1 | The average one from 2015 | All frames of 20 motions | All frames of 20 motions | All frames of 15, 95 % in the other 5 |
| 1920x1080, density 1 | A better one from 2015 | All frames of 18 motions, 95 % in the other 2 | All frames of 15, 95 % in the other 5 | All frames of 8, 95 % in 2, 10 motions miss |
| 1440x900, density 2 | One from 2015 with a high-resolution screen | All frames of 10, 95 % in 1, 9 motions miss | All frames of 8, 95 % in 2, 10 motions miss | All frames of 4, 95 % in 3, 13 motions miss |

- We calculate with 30. The columns 21 and 46 are the two ends of the uncertainty.
- With 7 times slower graphics (Iris Xe), all frames of all motions come in time at 1920x1080 and at 1440x900 with density 2, and 95 % come with the
  first picture (60 in a second). Nobody measured the slow scripts of that laptop in the same way.
- With 6 times slower scripts at 1366x768, 95 % of the frames of each motion come in time, also together with 30 times slower graphics. Single frames
  need 50 to 100 ms: a book that comes out or goes back, and a label that is dragged.
- The motions that miss are in D-PERF4-2 to D-PERF4-5 and D-PERF4-9.

To measure all motions, run this on a quiet computer:

```sh
cd web
pnpm frames --slow 6
pnpm frames --graphics 30 --size 1920x1080 --density 1
pnpm frames --room films --graphics 30 --size 1366x768 --density 1
```

`web/scale/budgets.spec.ts` checks the budgets. The counts are the same on each computer, and the merge check has them. The ones with a star
belong to the room, and they are in its description (`RoomBudgets`):

| Budget | Bound | Counts |
|---|---|---|
| `drawCalls` * | 210 | The most in one frame of a motion. The thing beside the room and the sign are 10 to 22 of them. A room without a neighbor doesn't have them. |
| `triangles` * | 860,000 | The most in one frame, with all shadows |
| `shadows` | 2 | Pictures of the shadows in one frame |
| `bufferBytes`, `textureBytes` | 750 KB, 4.2 MB | Bytes that go to the graphics card in one frame, with one pixel for one. The keeper's side keeps them with two pixels for one: its pictures have 24 MB there, and `PictureParts.ts` sends them in parts of 2 MB while the card goes down before the walk. On a busy computer, the picture of the open page and a group of spine texts can come in the same frame: 3.8 MB. |
| `WHOLE_PICTURE` | 13 motions | Only these draw the whole picture again. All others draw the parts that changed. |
| `WITHOUT_SHADOWS` | 2 motions | The stamp and its wheel draw no shadow again |
| `compiles` | 0 | Shaders that compile in one frame, or in one task before it |
| `lights`, `textures`, `textBytes` * | 4, 42, 70 MB | The room at rest. The film room has 48 textures. |
| `texturesOpen` * | 45 | The room while a book is open, in each state of its papers (P-302). The film room has 48 for each state of an open can or series. |
| `programs` of the room * | 40 | All shaders of a visit. All of them compile before the shutter goes up. |
| Commits of React | 30 | One motion |
| Commits and layout questions before the first frame | 5, 230 | From an input to the first frame after it |

Each test of a motion gives its frames to `expectFramesInBudgets` in `scale/frameBudgets.ts`, which checks all numbers of a frame together and prints them with `BUDGET_LOG=1`.

- While something moves, a frame has all work for the graphics card since the last frame.
- At rest, the page answers between two tasks, so each task counts for itself. A frame that draws nothing counts like a task, because the canvas keeps its picture.
  These tasks have an entry of their own, "…, while nothing moves", with the same budgets for the bytes. One of them can compile one shader, and a frame that moves none.
- No frame is left out, also not the first one, and not one before the way to another room.
- `KNOWN` in `scale/knownExcess.ts` has the motions that are over a budget today, each with its row in `docs/tech-debt.md` and the highest value. A higher value fails. A repaired
  motion fails too, until its entry is gone.

The room at rest has 144 draw calls with 2,000 books and a neighbor. The bound is below 150. All letters in the rack together add one, so a room with letters has one more.

Three rules keep the counts low and change no pixel:

- The boards of all shelves are one geometry, and `VisibleRows` gives the graphics card only the triangles near the opening.
- A thing whose shadow nobody can see needs no `castShadow`. A solid one gets the mark `SOLID`, so the collision check still finds it. Compare the pictures
  of the catalog too: there, a thing stands alone, and its shadow can be in sight.
- A side that nobody can see, for example the back of the wheel's sign, isn't visible until it turns.

The desk, the keeper's side, and the figures of the rooms free their pictures on the graphics card when they go out of the view (`release`). The canvases stay, so the next visit only
uploads them again: 1.6 MB in one frame for the card with the sign of the rooms, and 2.7 MB for the keeper's side. The test "the desk leaves no picture behind" checks it.

`pnpm test:budgets` counts the draw calls and the triangles in WebKit. Run it before a merge as a part of `tools/verify.sh --only package,ids,site,web,budgets`.
The complete check doesn't have the part `budgets`, because its part `room` has the same tests.

The address book with 200 friends, the letters, a visit to a friend with 2,105 books, the way home, and a door that stays shut have the same bounds of a frame. The first door compiles its shaders
while the room is at rest, before it moves (D-FIRSTCAN-4).

`web/chunks.test.ts` builds the app and has a limit for the size of each script, without compression and with gzip. The gzip is `pako`, zlib in
JavaScript, because `node:zlib` finds other sizes on macOS than on Linux. The test has two lists:

- The scripts of the first view. The page names all of them, so they load at the same time.
- The late scripts, for example `BookPages` with the open address book and the open letters. `useLateScripts` loads them one after the other when the shutter is gone and the
  room is at rest. The page doesn't name them, and no script of the first view needs them at once. The script of the next room ends together with the
  library of that room. After the last one, `Engine.isStartComplete` is true, and `rest()` of the browser tests waits for it.

A new late script is a `createLateScript` in the list `late` of `World.tsx`. Its object must have a way to wait without it.

`web/fonts.test.ts` has a limit for the font files of a library, in thousands of bytes. The shutter waits for these files:

| Library | Files | Limit |
|---|---|---|
| Each library: Latin letters | 503.0 | 513 |
| With Cyrillic letters, in addition | 226.2 | 231 |
| With Greek letters, in addition | 123.3 | 126 |

The nightly tests measure the times on the stand-in. On a busy computer, they end as "not measured":

| Time | Limit |
|---|---|
| The longest stop of the page behind the shutter, with `--slow 4` | 900 ms |
| The first frame after an input, with `--slow 4` | 110 ms |
| Frames with `--slow 4`: 95 %, 99 % | 20 ms, 60 ms |
| Frames with `--graphics 10`: 95 % | 20 ms |
| Frames with the graphics of the laptop from 2015 at 1366x768: 95 % | 33 ms |
| The longest frame while the first book comes out, with `--slow 6` | 100 ms |

`web/scale/load.ts` measures a first visit in each browser, with the time of each step. A cold visit has a new profile and
shaders that no cache of the system knows:

```sh
node web/scale/load.ts --runs 5
```

To raise a budget on purpose:

1. Measure the motions before and after the change with both commands.
2. Change the bound in `budgets.spec.ts`, in the description of the room, or in `chunks.test.ts`, and in the table above.
3. Write both measurements into the commit.

### The catalog of the elements

The catalog shows each element of the world alone: an object, an item, a paper, a part of the wall. The code is in `web/catalog`. Only the command and
the tests load it, so the app has nothing of it.

| File | Has |
|---|---|
| `list/` | One entry for each element: its ID, its name, its source files, its states, and its motions, each with the way of the reader to it |
| `pick.ts` | The words for the items of a picture, for example a stack of three cans, or four items in the crate. A choice fails when the room doesn't have it. |
| `stand.ts` | The stand in the page. It takes everything else out of the picture of the real room, and puts a gray ground below or behind the element. The element stays at its place, with its own lights. |
| `words.ts` | The words of a paper as a sheet of the room, for the pictures from the side |
| `steadyPage.ts` | Takes the chance out of the page: random numbers, work for an idle browser, and waits for the graphics card |
| `shots.ts`, `shoot.ts` | The pictures: from the front, from the side, and near, by day and at night. A motion runs on the held clock of `scale/clock.ts`, frame by frame. The clock waits for the event of an animation that ended, and a recording for the motions of the page too, for example a line of a card that closes. |
| `frames.ts` | One WebP for each motion, with all its frames. A frame has only the rectangle that changed, and 4 pixels around it, or the marks of the compression beside a moving edge would stay. The frames come from pictures without a compression, or its noise would be a change in each frame. The page draws the frames on a canvas, so stepping needs no decoder for animations and works in each browser, and from the disk too. The page draws the ten steps of a motion from the same file. |
| `page.ts`, `html.ts` | The page with the pictures, and with the state of each element in [visual-audit.md](visual-audit.md) |
| `mask.ts` | Which pixels of a picture show the element itself. The stand takes the view on a white and on a black ground, and without the things around the element. The element has the same color in all of them. A shutter gets its mask from the page, so the room behind it doesn't count. |
| `look.ts`, `compare.ts` | The rule that says when an element looks different than in the shoot of its last stamp |
| `review.ts` | The history of an element, and the reason for a new review in words |
| `staged.ts` | The elements that only the catalog shows in another way, with the reason |
| `terms.ts`, `terms/` | The dictionary of the names in the reports: the things, the motions, and the words of the work, each with its other names, its meaning, and its elements |
| `dictionary.ts` | The dictionary on the page, with its search and its small pictures. A small picture is a cut of the sheet of an element, so the page has no more files. |

- `pnpm catalog:shoot` in `web/` takes all pictures into `web/catalog/out`. With IDs, it takes only these: `pnpm catalog:shoot books-lamp can-open`.
  After a stop, `--missing` goes on. An element that fails is red on the page, and the command ends with code 1.
- Each new element needs an entry in `terms/things.ts`, or a place in the `elements` of an entry. A part of an element with a name of its own gets an entry with `shownIn`.
  A thing that is decided and not built has `planned` with its decision. Remove `planned` and add the element when the thing is built. No two entries share a name.
  `terms.test.ts` checks this.
- An element leaves the catalog only at the word of the stakeholder. Take it out of `list/`, of its row and the shared faults in `visual-audit.md`, and write it into the table
  "The elements that left the catalog" there. `elements.test.ts` checks this. The names stay in the dictionary, with what replaces the thing.
- An entry never names an item by its ID, because a change of the demo data gives the ID to another item. The shoot of an element fails when the room
  doesn't have the items of the entry, when its items are on two boards, when a motion changes nothing or doesn't end as its `ends` says, or when the near picture shows
  almost only the wall.
- The pointer starts each state and each motion, and never a key (P-214). A test looks for keys in the lists. Only the words on a paper come from the
  keyboard.
- The picture of a motion shows the thing that the reader presses, and the board that a book lands on. `fit` keeps such a picture as near as the books
  need, and the furniture goes over its edge. `itemsOf` shows all items of the cart or of the bookcase, also the ones that come with a scroll.
- A wall is in the picture with the floor and with all its boards (`walls`), and a floor with the wall and the crate over its trapdoor. A thing that stands on the
  bookcase has the bookcase below it. `fit` also keeps these pictures as near as the element needs.
- Two shoots of the same code give the same look, and almost always the same files. The browser starts with `isSteady` (`scripts/browserArgs.ts`): the caret doesn't blink, and only a real
  motion of the pointer changes what is under it. Without this, Firefox sends the pointer again when the stand enlarges the page, and another word gets its
  color. The random numbers and the date are the same in each shoot. A picture waits for the motions of the page too, because the room doesn't know about them.
- By day, a picture from the side has a soft light from the camera. The lamps of the rooms leave the sides black that the reader never sees. The other pictures
  have only the lights of the room. With another number of lights, three.js compiles each shader again. three.js draws nothing with a shader that doesn't compile, and
  goes on, so the stand gives an error then, and the shoot of the element fails.
- A thing that furniture carries, for example the label of a shelf or a drawer, has this furniture in `parts` and itself in `fit`. So its shadow falls on the same
  surface as in the room.
- With the ground `wall`, the stand also draws the soft shade that the room paints on the wall for the thing (`Piece.of`), for example behind the bell.
  With the ground `floor`, it draws the ones that the room paints on the floor. A thing that moves on the floor has its shade in its own group and brings it along.
  Only a thing without a shade in the room gets a soft shade of the stand.
- The lights of the book room are weaker in the directions of the trays (`lightOnTrays`). A picture without the wheel has the whole light, or the outline of the
  weaker light is on the gray wall.
- An element with the ground `wall` or `column` has the wall at its place in the room (`WALL_Z`, `COLUMN_DEPTH`), so its shadow has the size and the softness of the room.
  A thing on the floor of the room has this wall behind it too. A bookcase there needs its boards in `parts`, because they are its back. The ground `floor` is right below the element, but never below the floor of the room. A wall far behind an element (`air`) gets no shadow of it. In the room, furniture is there.
- A state under the pointer needs a thing that looks different while the pointer stays there. A thing that only swings and comes to rest has a motion.
- A state under the pointer has the frame and the ground of the state at rest (`pointer`), so only the element moves between the two pictures.
- Some presses move the view of the reader, for example the bell of the front desk. The shoot writes a note for each such motion. With `keepsView`, the picture
  keeps the view from the start, or the bell seems to slide.
- A motion never waits for the room to rest, because its clock stands still. The shoot fails after 45 seconds without a step.
- `pnpm catalog:page` builds the page in `web/catalog/out/page`. It uses nothing from another host.
- Build into a copy of the complete directory of the last page. `build.json` there has the stamps of each element, and `look` has the pictures that gave the last
  stamp. Publish `index.html` and the files of `files` in `build.json`. Nobody publishes `look`.
- The build prints the elements with another look. Look at the old and the new pictures of each one. When only the staging changed, for example a date in the demo
  or another part of the view, write the element, its last stamp, its states, and the reason into `staged.ts`. Then build again from a copy of the same last page.
- A change of a room, for example another place of its lamp, changes the pictures of all elements there. To find the elements that have a change of their own, put
  the old numbers of the room back for one shoot into another directory (`--out`), and compare it with the last page. An element that is the same there has only
  another staging. Never commit these numbers.
- A new object, item, or paper in the world needs its entry in `web/catalog/list` and its row in `docs/visual-audit.md`. `catalog/elements.test.ts`
  fails without them.
- `docs/visual-audit.md` also has the faults that many elements share, each with its elements. An element with a fixed finding leaves this list.
- The games room isn't in the list of the rooms yet. Its elements load through `loadCabinet` of the test hook, as in `scale/cabinet.spec.ts`.
- Two states of an element with equal pictures have one place on its sheet. A sheet with many pictures makes them smaller, because a WebP has at most
  16383 pixels in each direction.
- Small elements beside each other on the page have one file for their sheets, up to a height of 8000 pixels. Two equal files are one file.
  An action has one recording: when the wheel shows how it refuses a book, the book has no second motion of that.
- The page has limits of 240 files and 60 MiB. The host of the page takes at most 256 files in one call and 64 MiB.
- The pictures never go into Git.

**The review marks.** The reader marks an element as reviewed on the page. The page keeps the marks with `window.claude.use('db')`, in the collection
`reviews`. The ID of a document is the ID of the element, and the document is `{ pictures, at }`. `pictures` is the stamp of the element at that time: the commit
and the time of a shoot, as the line "Pictures" shows it. The host must give the page its database. Without it, the page says so in one line, and all other parts work.

| The mark | The page says |
|---|---|
| There is none | Not reviewed yet |
| The element looks the same since the stamp of the mark | Reviewed, with the date |
| The element looks different since then, or has something new | Needs re-review. A line says which pictures are the reason, and how many other elements changed in the same build. |

The badge and the button are at the name of the element and below its last picture. The page has all stamps of an element, each one with the pictures that changed.
So a mark also holds on an older stamp when nothing changed after it.

An element gets a new stamp when a picture or a motion of it looks different, or when it has a new one:

- An element that nobody shot again keeps its stamp.
- On a wall, on a floor, or on a column, the whole picture counts, with the ground and the shadows on it (`partOf` in `compare.ts`). A thing in the air has only the
  gray wall far behind it. That wall has no shadow and doesn't count. The element itself and the things around it do (`mask.ts`).
- When only the pixels around the element changed, the reason says so. The element itself is what `fit` names, without the parts that only a state or a motion adds.
  For an item, the furniture and the objects of the room are around it.
- For a thing in the air, an edge and a clear glass mix with the gray wall, so the mask doesn't have them. The build doesn't see a change that is only there.
- A picture from the side has a light and words that the room doesn't have. The shoot takes it a second time without them, and the build compares only this one.
- A state or a motion that is gone changes nothing. One with a new name and the same look isn't new. A new view of an old state isn't new either, for example a
  wall from the side.
- An element in `staged.ts` gets a new stamp without a change, so its marks hold. The page shows the reason in its notes.
- A picture is the same when at most 100 pixels are other ones, at half of the size. A pixel is another one when a channel differs by more than 16 of 255 from
  its old place and from all pixels directly around it. The two outermost pixels don't count. An edge can lie a part of a pixel beside its old place. The graphics
  card can also round a value in another way after a new load of the page, and the compression makes 8 to 15 of 255 of that over an area.
- A motion is the same when it takes the same time, and each frame has the same frame at most one step of 50 ms earlier or later. The limit for a channel is
  24 of 255 there, because the frames have a lower quality. The build compares them at a quarter of the size.
- The comparison is always with the shoot of the last stamp. So many small differences never add up to a large one without a new stamp.

## Federation (milestone 2)

[Friends and federation](federation.md) has the design.

- An instance has its own domain and an Ed25519 key (P-051, T-017). It signs each request to another instance.
- The `federation` service owns the key and the friendships. It is the only service that other instances call.
- Each instance stores its side of a friendship.
- When a user visits a friend, the instance of the user calls the instance of the friend (T-018). The instance of
  the friend checks the friendship, removes the hidden data, and returns the library. The reader's instance doesn't
  store it.
- The contract is the protobuf package `artlibrary.federation.v1`. A change to a published version must be backward
  compatible. A change that isn't backward compatible gets a new package version.
- Other instances must reach the instance on port 443, directly or through a tunnel of the self-hoster. The project
  has no relay (P-054).

## Deployment

| Target | Form | Status |
|---|---|---|
| Local | Docker Compose: Postgres and the services (T-022) | Milestone 1 |
| Self-hosted | One all-in-one image and Postgres (T-007). For federation also an own domain and a reverse proxy, reached directly or through a tunnel on a rented server (P-054). | Planned |
| Cloud | k3s on Hetzner, the same images | Planned |

A public instance needs a reverse proxy in front of the gateway. The proxy must have:

- TLS, because the gateway serves only HTTP. Set `GATEWAY_PUBLIC_URL` to the `https` address, so that the session
  cookie is `Secure`.
- The header `X-Forwarded-For`. Set `GATEWAY_TRUSTED_PROXIES` to the address of the proxy, see
  [Source of a request](#source-of-a-request).
- The header `Strict-Transport-Security` (HSTS), because the gateway doesn't send it.
- A time limit for the headers of a request. The gateway closes a connection after 75 seconds without traffic. A
  client that sends its headers slowly has traffic, and only the size limit of the headers stops it.

- The Docker images store the cover files in `/data/covers`.
- The images `gateway` and `all-in-one` have the built web app in `/web`. The build of the web app uses the gateway on
  the origin of the page.
- The Compose file publishes the gateway, and Postgres for the development. Both listen only on `127.0.0.1` of the host.
  With the profile `observability`, it also publishes Grafana. The other services have no published port.
- The gRPC ports of the services have no authentication. A process in the Compose network can call each of them: it can delete an account,
  or make a password link and take over an account. So run no other container in this network, and publish no gRPC port.

## Observability

Each service exports traces, metrics, and logs with OpenTelemetry (T-020). The export is off until
`OTEL_EXPORTER_OTLP_ENDPOINT` has a value. A trace continues from the gateway into the services, and
each log line of a request has the trace ID.

| Part of `services/common` | Work |
|---|---|
| `TelemetryRedaction.kt` | The lists of the attributes that can leave a service. All other values stay in the process. |
| `ServiceLog.kt` | The only log appender. It hides personal data, limits the length and the repetitions, and writes to the console and to the export. |
| `ErrorText.kt` | The text of an exception without personal data. An exception with a safe message implements `SafeMessage`. |
| `TelemetryRecorder` in the test fixtures | Records the export and the console for a test |

Rules for new code:

- Put no ID, name, title, ISBN, search text, or address into a message of the level `INFO` or higher. Write it with `DEBUG`.
- `LogStatementsTest` has a list of the arguments that a log statement can have. Add a new one only when none of its values is personal.
- Give `telemetry.withoutPropagation()` to a client or a server that connects to the outside.
- Don't log `e.message`. Give the exception to the logger, or use `e.logText()`.
- Add a new label of a metric to the list. Its values are a fixed list in the code.

[Observability](observability.md#what-leaves-a-service) has the lists. The dashboards and the administrator view are planned.

## Mobile

Planned. The mobile apps use `shared/domain`, `shared/api`, and `shared/client` with native UIs
(T-021).
