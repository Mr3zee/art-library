# Decision log

Each decision has an ID. `P` is a product decision and the stakeholder owns it. `T` is a technical
decision and the coordinator owns it, unless the row names the stakeholder.

To change a decision, add a new row that names the row it replaces. Don't edit the old row.

## Product decisions

| ID | Date | Decision | Source |
|---|---|---|---|
| P-001 | 2026-12-22 | The product is a personal digital library for books, movies and series, music, and video games. Its goal is the look of the user's own collections. | Brief |
| P-002 | 2026-12-22 | Implementation starts with books. The other art forms follow. | Brief |
| P-003 | 2026-12-22 | An item is on the wishlist or in the library. A library item has a status. | Brief |
| P-004 | 2026-12-22 | A rating is an integer from 1 to 10. | Brief |
| P-005 | 2026-12-22 | The statuses are read (watched for video), postponed, dropped, and statuses that the user defines. | Brief |
| P-006 | 2026-12-22 | Every UI element is an object of the library world. Books look like books and stand on shelves. | Brief |
| P-007 | 2026-12-22 | Every action that moves something has an animation. | Brief |
| P-008 | 2026-12-22 | Users create their own designs for all elements within bounds, and share the designs. | Brief |
| P-009 | 2026-12-22 | A user visits another library only when the two users are explicit friends. | Brief |
| P-010 | 2026-12-22 | Users can't comment on the content of other users. A user can't see the friends of a friend. | Brief |
| P-011 | 2026-12-22 | Lookup sources: ISBN for books, open databases for games and movies, sync import from the major streaming services for music. | Brief |
| P-012 | 2026-12-22 | An instance has many accounts. A user has the address `user@instance`. | Question |
| P-013 | 2026-12-22 | The web app renders a 2.5D shelf scene with a fixed camera, built from DOM elements and CSS 3D transforms. | Question |
| P-014 | 2026-12-22 | Milestone 1 is the solo library on one local instance. Milestone 2 adds friends and federation. Milestone 3 adds the design editor and design sharing. | Question |
| P-015 | 2026-12-22 | The license is AGPL-3.0. The public repository is `Mr3zee/art-library`. | Question |
| P-016 | 2026-12-22 | The user arranges books by hand between named shelves. A tidy-up action sorts one shelf by author, title, date, rating, or color. | Question |
| P-017 | 2026-12-22 | The default design is a warm wooden study: oak shelves, brass fittings, paper cards, lamp light. | Question |
| P-018 | 2026-12-22 | Each read of a book has its own date, rating, and review. The shelf shows the latest read. | Question |
| P-019 | 2026-12-22 | The format (paper, e-book, audiobook) is an optional tag. The format doesn't change the look of the book. | Question |
| P-020 | 2026-12-22 | Reading is a built-in status. The built-in statuses are reading, read, postponed, and dropped. This row adds to P-005. | Question |
| P-021 | 2026-12-22 | The world objects in [Product](product.md#world-objects) are the direction for milestone 1. The stakeholder reviews the objects at the first visual demo. | Question |
| P-022 | 2026-12-22 | A user adds a book by ISBN, by a search for title or author, or by manual entry with a cover upload. | Question |
| P-023 | 2026-12-22 | Unread is a built-in status for a library book that the user didn't start. Every library book has a status. The built-in statuses are unread, reading, read, postponed, and dropped. This row replaces the list in P-020. | Question |
| P-024 | 2026-12-22 | The date of a read is a day, a month, or a year. | Question |
| P-025 | 2026-12-22 | A named shelf is a section of the bookcase. When a board of the section is full, the section gets one more board. A named shelf has no limit on books. | Question |
| P-026 | 2026-12-22 | The stakeholder approved the direction of the first visual demo: the room, the bookcase, the books, the cart, the open book with the library card, drag, and tidy-up. | Demo |
| P-027 | 2026-12-22 | The spine of a book has a sticker with the rating of the latest read. The sticker doesn't show the year. A book without a rated read has no sticker. | Demo |
| P-028 | 2026-12-22 | A wide bookcase has two or more bays. The named shelves fill the bays in turn. | Demo |
| P-029 | 2026-12-22 | The scene must feel tactile, not like plastic: more detail in the materials, better animations, and higher resolution. | Demo |
| P-030 | 2026-12-22 | The scene works with a library of 2,000 books: the visuals don't break and the motion stays smooth. A test proves it. | Demo |
| P-031 | 2026-12-22 | The craft pass of P-029 covers four parts: book surfaces, wood and furniture, light and shadow, and motion. Higher resolution means sharp textures and text on a high-density screen. | Question |
| P-032 | 2026-12-22 | The library has quiet physical sounds. The sounds are on by default, and the settings drawer has a switch for them. | Question |
| P-033 | 2026-12-22 | The web app renders the shelf scene with WebGL. The camera stays fixed. This row replaces the DOM and CSS 3D part of P-013. | Question |
| P-034 | 2026-12-22 | The stakeholder approved the first WebGL build as the base. The books are the quality bar: the wood, the walls, the lamp, and the cart get the same level of detail. | Demo |
| P-035 | 2026-12-22 | The cord of the lamp turns the lamp off and on. When the lamp turns on, the app loads the library again. With the lamp off, the room has a dim night look. | Demo |
| P-036 | 2026-12-22 | The stakeholder uses Firefox. Each demo is checked in Firefox first, then in Chrome. | Question |
| P-037 | 2026-12-22 | A book changes its place only when the user moves it: its named shelf, its board, and its position on the board. The size of the window never changes the place of a book. | Demo |
| P-038 | 2026-12-22 | Nothing in the room appears or disappears abruptly. A resize of the window moves the camera, and the camera move has an animation. | Demo |
| P-039 | 2026-12-22 | The shelves of the bookcase travel inside the fixed case. A brass lever on the side of the bookcase moves them. The mouse wheel, the trackpad, a swipe, and the keyboard operate the lever. The travel stops on whole shelves. The room has no free scrolling. | Question |
| P-040 | 2026-12-22 | The stakeholder uses Firefox and Safari. Each demo is checked in Firefox, Safari, and Chrome. This row replaces P-036. | Demo |
| P-041 | 2026-12-22 | While the library loads, the room is visible and shows the load with an object of the room. The page is never blank. | Demo |
| P-042 | 2026-12-23 | Friends see the wishlist cart. The owner can hide the cart. | Question |
| P-043 | 2026-12-23 | Friends see the ratings, the dates, and the reviews of the reads. The owner has three switches for the library: ratings, dates, reviews. | Question |
| P-044 | 2026-12-23 | The owner can hide a single book from friends. A friend doesn't see the book, a gap, or a number. | Question |
| P-045 | 2026-12-23 | A user finds a friend by address, or by an invite link that works one time for 7 days. The app has no search for users and no list of users. | Question |
| P-046 | 2026-12-23 | The sender of a friend request learns nothing when the request has no success. The request stays "sent" and expires after 30 days. This is the same for a decline, a block, and an unknown address. | Question |
| P-047 | 2026-12-23 | A visitor can move the shelves, take a book, open the book, and read the library card. A visitor can put a copy of a book on the own wishlist cart. A visitor changes nothing in the room of the owner. | Question |
| P-048 | 2026-12-23 | A door with a mail slot holds the friends. Letters on the floor are friend requests. An address book next to the door has one card for each friend. The user goes through the door to visit a friend. The notice of a request has no number, no sound, and no e-mail. | Question |
| P-049 | 2026-12-23 | The owner doesn't learn about visits. | Question |
| P-050 | 2026-12-23 | The project runs no public relay. The relay is software that a self-hoster can run. A self-hoster makes the instance reachable, or runs a relay. | Question |
| P-051 | 2026-12-23 | Federation requires that the instance has its own domain. A relay carries data only for a domain that the self-hoster owns. | Question |
| P-052 | 2026-12-23 | An administrator sets federation for the instance to off, open, or a list of allowed instances. The administrator turns federation on or off for each account. The administrator doesn't see the friends of an account. | Question |
| P-053 | 2026-12-23 | When the key of another instance changes without proof, each user decides for each friend on that instance if the friendship continues. | Question |
| P-054 | 2026-12-23 | The project has no relay. A self-hoster makes the instance reachable directly, or with an existing tunnel on a rented server. This row replaces P-050 and the relay part of T-019. | Question |
| P-055 | 2026-12-23 | The stakeholder approved the design of friends and federation: equal instances with a `federation` service, the friendship flows by address and by invite link, visits and copies to the own wishlist, and the states of a friendship. | Question |

## Technical decisions

| ID | Date | Decision | Reason |
|---|---|---|---|
| T-001 | 2026-12-22 | Services communicate with gRPC through kotlinx-rpc. | Stakeholder requirement. |
| T-002 | 2026-12-22 | The `.proto` files are the source of truth for every service contract. | kotlinx-rpc gRPC is pre-1.0. With `.proto` contracts the wire format is standard gRPC, so another gRPC library can replace kotlinx-rpc. |
| T-003 | 2026-12-22 | The web server is Ktor. The database is Postgres. | Stakeholder requirement. |
| T-004 | 2026-12-22 | The web frontend is TypeScript. Business logic is Kotlin Multiplatform, compiled to JavaScript with TypeScript definitions. | Stakeholder requirement. |
| T-005 | 2026-12-22 | The frontend uses React, Vite, and Motion. | Motion gives layout and drag animations on DOM elements, which P-013 and P-007 require. |
| T-006 | 2026-12-22 | Milestone 1 has three services: `gateway`, `library`, and `catalog`. See [Architecture](architecture.md). | The split follows data ownership: user data, and shared metadata that every art form adds a provider to. |
| T-007 | 2026-12-22 | An all-in-one launcher runs the three services in one process. | A self-hoster runs one container and one database. |
| T-008 | 2026-12-22 | The browser calls the gateway with HTTP and JSON. The request and response types are in a shared Kotlin Multiplatform module. | A browser can't open a native gRPC connection. HTTP and JSON need no proxy. |
| T-009 | 2026-12-22 | Each service owns one Postgres database. Flyway runs the migrations. Exposed is the query layer. | A service can move to its own database server without a schema change. |
| T-010 | 2026-12-22 | Sign-in in milestone 1 uses a user name and a password (Argon2id hash). The session is stored on the server and the browser has an HttpOnly cookie. | No external identity provider is needed for a local instance. |
| T-011 | 2026-12-22 | An instance has a registration mode: open, invite, or closed. The first account is the administrator. | The instance owner controls who gets an account. |
| T-012 | 2026-12-22 | Book metadata comes from Open Library first and Google Books second. When both have no result, the user types the metadata. | Both sources are free and need no key for low volume. |
| T-013 | 2026-12-22 | The catalog copies cover images to the storage of the instance. | The library still shows covers when the source is offline or removes the image. |
| T-014 | 2026-12-22 | The catalog stores each edition with the key of its work. | Two friends with different editions of one work can be matched in milestone 2. |
| T-015 | 2026-12-22 | Every visual value comes from a design token. A design is a validated set of tokens in JSON. | The bounds of P-008 are the ranges in the token schema. The editor of milestone 3 edits tokens only. |
| T-016 | 2026-12-22 | The look of a book is generated: spine color from the cover, thickness from the page count, height from the physical size. | Open sources have cover images but no spine images. |
| T-017 | 2026-12-22 | Federation uses gRPC with versioned protobuf packages (`artlibrary.federation.v1`). An instance has a domain and an Ed25519 key, and signs each request. | A versioned contract lets instances with different releases communicate. |
| T-018 | 2026-12-22 | An instance reads the library of a friend from the instance of the friend on demand. Instances don't replicate libraries. | The owner instance checks the friendship on each read, so the end of a friendship takes effect at once. |
| T-019 | 2026-12-22 | The cloud cluster runs k3s on Hetzner with the same service images as a self-hosted instance. The cluster also runs a relay for instances without a public address. | One code path for cloud and self-hosted. A home server behind NAT can still federate. |
| T-020 | 2026-12-22 | Each service exports traces, metrics, and logs with OpenTelemetry. The Grafana stack (Prometheus, Loki, Tempo) is standard in the cloud and optional for a self-hosted instance. | One telemetry format for both deployments. |
| T-021 | 2026-12-22 | The shared Kotlin Multiplatform modules have no JavaScript-only dependency in the common source set. | The mobile apps (planned) reuse the modules with native UIs. |
| T-022 | 2026-12-22 | Local deployment is Docker Compose. | Stakeholder requirement: local only for now. |
| T-023 | 2026-12-22 | Opus agents implement each work package. A separate Opus agent reviews the change before the merge to `main`. GitHub Actions runs the build and the tests. | Stakeholder requirement. |
| T-024 | 2026-12-22 | The build uses the kotlinx-rpc dev build `0.11.0-grpc-191` from the kotlinx-rpc gRPC repository, with Kotlin 2.5.0. | The gRPC artifacts aren't on Maven Central. This is the first build that supports Kotlin 2.5.0. Build 191 has no release tag. After it, upstream merged breaking changes: a new `GrpcServer` API with a coroutine-scoped lifecycle, and the move of `kotlinx.rpc.protobuf` to `kotlinx.protobuf`. For a small upgrade, `shared/*` and the domain code of the services don't import kotlinx-rpc. |
| T-025 | 2026-12-22 | The module `services/common` holds the code that every service needs: configuration, the database connection with migrations, the gRPC server, and the health service. | Without it, each service has a copy of this code. |
| T-026 | 2026-12-22 | gRPC uses `grpc-netty-shaded` in place of `grpc-netty`. | Ktor uses Netty 4.2 and grpc-java uses Netty 4.1. The all-in-one launcher has both on one classpath. |
| T-027 | 2026-12-22 | In the all-in-one launcher, the services call each other with gRPC on localhost and on free ports. | kotlinx-rpc has no in-process transport. The code path is the same as with separate services. |
| T-028 | 2026-12-22 | The web app uses `shared/client` as a `file:` dependency on the npm package that the Gradle build creates. | pnpm installs the npm dependencies of the package, and each `pnpm install` copies the current build. A `link:` dependency doesn't install them. |
| T-029 | 2026-12-22 | The web app uses TypeScript 6.0. | typescript-eslint doesn't support TypeScript 7 yet. |
| T-030 | 2026-12-22 | The JavaScript tests of the shared modules run on Node.js, not in a browser. | The build needs no installed browser. |
| T-031 | 2026-12-22 | Each service has its own Postgres role, and the role can connect only to the database of the service. | Postgres enforces T-009. |
| T-032 | 2026-12-22 | The catalog owns the cover files. The gateway reads a cover with a server-streaming gRPC call (chunks of at most 64 KiB) and serves it with an immutable cache header. The key of a cover is the hash of its content. An upload is one unary call of at most 2 MiB. | The services need no shared volume. |
| T-033 | 2026-12-22 | `services/common` registers its own grpc-java transport providers. They set the bind address and add the OpenTelemetry interceptors. | kotlinx-rpc build 191 listens on all network interfaces and accepts no grpc-java interceptor. Upstream has builder factories after build 191, which can replace the providers. |
| T-034 | 2026-12-22 | The OpenTelemetry SDK runs in the service with library instrumentation, not with the Java agent. | The all-in-one image and the service images need no extra file or JVM flag. |
| T-035 | 2026-12-22 | The contracts are merged before the services: the `.proto` files, the gateway HTTP types, and the client API interfaces with an in-memory implementation. | The catalog, library, gateway, and web scene work packages run in parallel against the contracts. |
| T-036 | 2026-12-22 | Every library item is on a shelf. A new account has one shelf. A wishlist item is on the cart. | An item always has a visible place in the room. |
| T-037 | 2026-12-22 | The client computes the order of a tidy-up with the sort rules in `shared/domain`, then sends the new order of the shelf. | The sort keys (author, title, color) are in the catalog and the positions are in the library. The client has both. |
| T-038 | 2026-12-22 | The result of a title search is text only. The catalog stores an edition and its cover when the user picks a result. | The results are index cards in the card catalog. The catalog doesn't store editions that no user picked. |
| T-039 | 2026-12-22 | A service trusts each gRPC caller. The gateway resolves the session and sends the account ID in each request to `library`. | Internal gRPC listens on the internal network only. Federation gets its own authenticated service in milestone 2. |
| T-040 | 2026-12-22 | A session token is 256 random bits. The `library` database stores the SHA-256 hash of the token. A session ends 30 days after its last use. | A copy of the database doesn't give valid tokens. |
| T-041 | 2026-12-22 | A move from the library to the wishlist is rejected when the item has reads. | The move deletes the status, and the reads have no meaning on the wishlist. |
| T-042 | 2026-12-22 | The library of an account has a revision that increases by 1 with each change. The client applies a change only when the change has the next revision. Otherwise the client reloads the library. | Two tabs or two devices can change one library at the same time. |
| T-043 | 2026-12-22 | A library item has the ID of its edition. The library response has a separate list of editions. A change has editions only for a new item. | The gateway doesn't call the catalog after the library saved a change, so a saved change doesn't fail when the catalog is down. |
| T-044 | 2026-12-22 | After a response with status 500 or higher, or a network failure, the result of a change is unknown. The client reloads the library and doesn't send the change again. | A second send can save the change twice. |
| T-045 | 2026-12-22 | The gRPC message limit is 64 MiB for clients and servers. | The library of an account with 3,000 books and long reviews is larger than the default limit of 4 MiB. |
| T-046 | 2026-12-22 | An index past the end of a list means the end. A negative index is an error. When a request has more than one error, the order of the checks is session, values, IDs, state. | The in-memory gateway and the services must return the same error for the same request. |
| T-047 | 2026-12-22 | Registration returns a session. An invite works one time and expires after 7 days. | A new user doesn't sign in a second time. |
| T-048 | 2026-12-22 | The session cookie is `art_library_session` with `SameSite=Strict`. The gateway rejects a request that changes state when `Sec-Fetch-Site` is present and isn't `same-origin` or `none`. The gateway sends no CORS headers. | The cookie authenticates a JSON API, so another site must not be able to send a request with it. |
| T-049 | 2026-12-22 | `Authenticate`, `Register`, and `ChangePassword` can return `RESOURCE_EXHAUSTED` (HTTP 429). The library service limits the attempts for each user name and for the instance. | The password hash is slow. An open route without a limit allows password guesses and uses all CPU time. |
| T-050 | 2026-12-22 | Tidy-up sort rules: authors sort by last name, titles ignore The, A, and An, date and rating sort highest first, missing values are last, gray spines are last in the color sort. | One written rule for the web app, the in-memory gateway, and the mobile apps. |
| T-051 | 2026-12-22 | A read date in the future is accepted. The first shelf of an account has the name "My books". Two shelves or two custom statuses can have the same name. | The stakeholder can change these defaults at the visual demo. |
| T-052 | 2026-12-22 | The catalog stores an uploaded cover re-encoded and without metadata. The limits are 2 MiB and 40 megapixels. The cover key is the hash of the stored image. This row adds to T-032. | A photo can have GPS data. A small file can decode to a very large image. |
| T-053 | 2026-12-22 | When an edition is stored without a cover, the next lookup or import of the edition downloads the cover again. All source requests of one catalog call have 8 seconds in total. | One failed download must not leave the edition without a cover. The gateway stops a call after 10 seconds. |
| T-054 | 2026-12-22 | `LookupByIsbn` prefers an Open Library edition, then a Google Books edition. A manual edition is never the result of a lookup. | The data that one user typed must not be the answer to the lookup of another user. |
| T-055 | 2026-12-22 | The default registration mode is `invite`. The first account can register in every mode. | A new instance isn't open to everyone on its network. |
| T-056 | 2026-12-22 | The paths `proto`, `services/common`, `build-logic`, the CI file, and this log change only through the coordinator. Each work package owns the paths in the "Parallel work" section of [Architecture](architecture.md). End-to-end tests belong to WP6. | Four agents work at the same time without contact. |

## Open questions

| T-057 | 2026-12-22 | Google Books is a source only when `CATALOG_GOOGLE_BOOKS_API_KEY` is set. This row replaces the "need no key" part of T-012. | Google Books rejects a request without a key (HTTP 429, quota 0). |
| T-058 | 2026-12-22 | The catalog stores each cover as a JPEG with quality 0.9 and the original pixel size. TwelveMonkeys `imageio-webp` decodes WebP. | One stored format. The JDK has no WebP decoder. |
| T-059 | 2026-12-22 | A source that isn't the last one gets at most 5 of the 8 seconds of a catalog call. Equal lookups at the same time share one request to the source. | A slow Open Library leaves time for Google Books. Two users who add the same book cause one request. |
| T-060 | 2026-12-22 | Password hashes are Argon2id from Bouncy Castle with 19 MiB, 2 iterations, and parallelism 1. The hash stores its parameters, and a sign-in upgrades an old hash. | The parameters are a minimum configuration from OWASP. A later increase needs no migration. |
| T-061 | 2026-12-22 | Attempt limits: 10 for each user name in 15 minutes and 100 for the instance in 1 minute. Sign-in, registration, and password change have separate counts. The counts are in memory. | A stranger with wrong sign-ins must not block a password change from a valid session. A count in the database isn't needed for one process. |
| T-062 | 2026-12-22 | `ResolveSession` writes the session row only when the stored expiry is more than 5 minutes behind the new expiry. This row adds to T-040. | A page with many covers sends many requests with one session, and each write waits for the same row. |
| T-063 | 2026-12-22 | An item has its shelf and its position in the `item` table. The cart is a null shelf. There is no `placement` table. Each change locks the account row and runs one time. | One constraint covers the positions on shelves and on the cart. Exposed repeats a failed transaction by default, and a repeat can store a change twice. |
| T-064 | 2026-12-22 | The gateway has no session cache. A request has one deadline of 13 seconds for all its calls to the services. The client stops after 15 seconds. | The end of a session takes effect at once. The gateway must not send a change after the client stopped and reloaded. |
| T-065 | 2026-12-22 | The view models compute the layout of the bookcase in millimeters. All library changes go through one store that sends one change at a time, shows the change before the answer, and rolls back or reloads. | The mobile apps reuse the layout and the store. The store implements T-042 and T-044 in one place. |
| T-066 | 2026-12-22 | The web app uses demo data only in the development server or when `VITE_GATEWAY=demo` is set. | A production build with demo data loses every change on reload and shows no error. |
| T-067 | 2026-12-22 | Agents don't run recursive deletes, kills by name, Docker removals outside their own Compose project, or git commands that discard work. The project has deny rules for these commands in `.claude/settings.local.json`. | Several agents and the other work of the stakeholder share one machine. |
| T-068 | 2026-12-22 | A stored cover has a longest side of at most 2,000 pixels. The catalog rejects a JPEG with more than 100 scans, an animated WebP, and an image with a side ratio above 20:1. This row adds to T-052 and T-058. | A small file with many scans or frames can block the converter for minutes. A large image can use all memory. |
| T-069 | 2026-12-22 | The catalog downloads a cover only with HTTPS and only from `covers.openlibrary.org`, `archive.org`, `*.us.archive.org`, and `books.google.com`. The catalog checks each redirect. A value from a source enters a URL only after a format check. | A record of a source that anyone can edit must not select the host that the catalog calls. |
| T-070 | 2026-12-22 | The catalog sends at most 1 request each second to Open Library, or 3 when `CATALOG_USER_AGENT` has a contact. One lookup uses Open Library at a time. A lookup that waits too long returns `UNAVAILABLE` and doesn't use Google Books. | Open Library asks for these limits. Lookups at the same time must finish in order and not all fail together. |
| T-071 | 2026-12-22 | `UploadCover` returns `RESOURCE_EXHAUSTED` (HTTP 429) when the conversion doesn't finish in 8 seconds. | The converter handles one image at a time. |
| T-072 | 2026-12-22 | The gateway closes a connection after 75 seconds without traffic. The body of a request has 10 seconds, or 40 seconds for a cover. The upload of a cover has a deadline of 55 seconds in the gateway and 60 seconds in the client. This row adds to T-064. | A stalled request must not hold a connection. Common reverse proxies close idle connections after 60 seconds. |
| T-073 | 2026-12-22 | `gh pr merge` runs without `--delete-branch`. | With that flag, `gh` deletes the local worktree directory of the merged branch. |
| T-074 | 2026-12-22 | The scene renderer uses three.js with React Three Fiber. The renderer draws a frame only when something changes. Books are instanced meshes with physical materials, and the lamp is a real light with shadows. This row replaces the Motion part of T-005. | The stakeholder saw many visual bugs and a very high processor load with DOM and CSS 3D (P-033). Painted light and one textured layer for each detail don't reach the tactile look of P-029. |
| T-075 | 2026-12-22 | The page has a DOM mirror of the scene for the keyboard and for screen readers: each shelf and each book is a focusable element that isn't visible. Text that the user reads or types, such as the library card, is a DOM layer on top of the 3D page. | A canvas has no accessibility tree. DOM text is sharp, selectable, and editable. |
| T-076 | 2026-12-22 | A demo for the stakeholder is checked first in a real browser with a GPU, at several window sizes and pixel densities, with the processor load measured while nothing moves. | The demo of the craft pass was checked only in a headless browser at fixed sizes, and it broke on the machine of the stakeholder. |
None.

| T-077 | 2026-12-22 | The bookcase has a fixed shape in millimeters: two bays and one board width. The layout of the books doesn't use the size of the window. In a narrow window, the camera shows one bay, and the user pans to the next bay. This row replaces the part of P-028 that makes the number of bays depend on the width. | P-037. The same library has the same layout on every screen. |
| T-078 | 2026-12-22 | The scene creates its textures one time. A resize of the window changes only the camera. | The stakeholder saw new wood textures in each frame of a resize. |
| T-079 | 2026-12-22 | The development cycle has maintenance rounds. [Technical debt](tech-debt.md) lists the open items, and [Roadmap](roadmap.md#maintenance-rounds) states when a round starts and what a round does. | Stakeholder requirement. |
| T-080 | 2026-12-23 | [Friends and federation](federation.md) is the design of milestone 2. A new `federation` service holds the instance key, the friendships, and all contact with other instances. Two independent reviews checked the design. | P-055. One service is reachable for other instances, and the services that trust their callers stay internal. |
| T-081 | 2026-12-23 | An instance signs each request and each answer with one fixed profile of RFC 9421. A message counts only when it has the signature of the key that is stored for the friendship. Every failure before a valid signature gets the same answer. | The reverse proxy ends TLS, so TLS alone doesn't prove the instance. A different answer or a different response time shows which instances know each other. |
| T-082 | 2026-12-23 | An instance reads the library of a friend on demand and stores nothing of it. The instance of the owner filters hidden books and the switches before it sends data. Covers of a friend always come from the instance of the owner. | T-018, P-043, P-044. A shortcut for covers that the reader already has shows the instance of the friend which books the reader has. |
| T-083 | 2026-12-23 | Only a signed `EndFriendship`, or a signed `NOT_FOUND` answer to `ConfirmFriendship`, ends a friendship. Other failures pause the friendship or mark the friend as not available. | An answer without a signature, a lost message, or a paused account must not end a friendship for good. |
| T-084 | 2026-12-23 | The cloud cluster runs the same images as a self-hosted instance and has no relay. This row replaces the relay part of T-019. | P-054. |
| T-085 | 2026-12-23 | Federation has the work packages F1 to F16 in [Roadmap](roadmap.md). F1 tests the transport with kotlinx-rpc before other packages start. Two security reviews come before an instance is reachable from the internet. | The pinned kotlinx-rpc build can lack access to the message bytes and to the TLS options that the signatures need. |
| T-086 | 2026-12-23 | The transport of federation stays on kotlinx-rpc. The trial of F1 proved all needed properties with tests: the exact message bytes for signatures, rejection before the handler, signed answers, a TLS connection to a checked address, limits, and Ed25519 with the JDK. The code is in `services/common`. | The risk named in T-085 is closed. No second gRPC library is needed. |
| T-087 | 2026-12-23 | The gateway reaches `federation` on port 8483, and other instances reach it on port 8484. By default, a reverse proxy makes only the instance document and the federation path public. The web app is public only when the self-hoster turns it on. | A wrong proxy rule must not open an interface that trusts its caller. The first account of an instance is the administrator, so the web app must not be public before that account exists. |
| T-088 | 2026-12-23 | The federation contract has its own frozen limits for version 1, separate from `shared/domain`. A library stream has at most 4,096 messages and a cover stream 1,024. A higher limit needs a negotiated feature. A version of the contract stays supported for 12 months after its successor. | An older instance must still accept the library of a newer instance. |
| T-089 | 2026-12-23 | The `federation` service doesn't start when its key file is missing or differs from the public key in the database. A new identity needs an explicit command. An instance key must be canonical and in the prime-order group. Trace IDs don't pass between instances. | A lost volume must not create a new identity without a notice. The JDK accepts weak keys. A trace ID links the activity of users across instances. |
| T-090 | 2026-12-23 | A record of a friend request that isn't accepted answers a message with another key as if no record exists. For a read, the check of the state comes before the check of the key. | With a different answer, an instance learns that a user exists after it changes its own key. P-046 forbids that. |