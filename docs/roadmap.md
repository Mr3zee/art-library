# Roadmap

## Milestones

| Milestone | Content | Status |
|---|---|---|
| 1 | Books, solo library on one local instance | In progress |
| 2 | Friends and federation between instances | In progress |
| 3 | Design editor, design sharing | Planned |
| 4 | Movies and series | Planned |
| 5 | Video games | Planned |
| 6 | Music, sync import from streaming services | Planned |
| Import | Import and sync with other book services. See [Import and sync](import-sync.md) | Design proposed, questions open. The batch lookup of ISBNs in the catalog is done. |
| Hosted | Hosted instance on Hetzner and observability. See [Hosted instance](cloud.md) and [Observability](observability.md) | Plan proposed, questions open |
| Later | Mobile apps | Planned |

## Milestone 1 work packages

| ID | Work package | Depends on | Status |
|---|---|---|---|
| WP1 | Build skeleton: Gradle modules, one gRPC call through kotlinx-rpc, Kotlin to TypeScript export, Compose file, CI | | Done |
| WPC | Contracts: `.proto` files, gateway HTTP types, client API interfaces, in-memory implementation of the client API, domain types | WP1 | Done |
| WP2 | `catalog` service: ISBN and title lookup, edition cache, cover storage | WPC | Done |
| WP3 | `library` service: accounts, sessions, items, reads, statuses, shelves, positions | WPC | Done |
| WP4 | `gateway` service and the HTTP client in `shared/client`: HTTP API, sign-in, covers | WPC | Done |
| WP5a | View models and web scene on the in-memory client API: design tokens, room, bookcase, books, cart, open book with library card, drag, tidy-up. First visual demo | WPC | Done |
| WP5c | Scale and craft pass on the DOM scene: demo data with 2,000 books, sounds, settings store. The DOM renderer of this pass isn't merged (P-033) | WP5a | Stopped |
| WP5d | WebGL renderer for the scene on the existing view models: materials, lamp light and shadows, 2,000 books, DOM mirror for accessibility (P-033, T-074, T-075) | WP5c | Done. The check by the stakeholder in Firefox and Safari is open (Q-006). |
| WP5b-1 | View models for editing: reads, status, format, shelves, card catalog, sign-in and registration, settings | WP5d | Done |
| WP5b-2 | Editing in the scene: the view models of WP5b-1 on world objects. Stage 1 (reads, ribbons, format, labels, crate, slip), stage 2 (card catalog), and stage 3 (reader's card, desk drawer) | WP5b-1, WP5d | Done |
| WP6a | Integration of the services: end-to-end tests on the real services through the HTTP client, the web app in the image, the page security policy | WP2, WP3, WP4 | Done |
| WP7 | Cover size classes for the scene, and the account ID in the library response | WP6a | Done |
| WP6b | Integration of the scene: the web scene on the real API, end-to-end tests in a browser (`tools/e2e.sh`) | WP5b-2, WP6a | Done |

Each work package ends with a review by a separate agent and a green CI run.

## Milestone 2 work packages

The design is [Friends and federation](federation.md).

| ID | Work package | Depends on | Status |
|---|---|---|---|
| F1 | Contracts in `proto`, and a trial of the transport with kotlinx-rpc | | Done |
| F2 | Signing of requests and answers, limits, safe TLS client | F1 | Done |
| F3 | `library`: `FindAccount`, sharing switches, hidden books, filter | F1 | Done |
| F4 | Friendships on one instance, state table, invites | F1, F3 | Done |
| F5 | Web: door, address book, invites, blocks, switches | F1, WP5d | Planned |
| F6 | Gateway and HTTP client, visits on one instance | F4 | Done |
| F7 | Web: visit, copy to the wishlist | F5 | Planned |
| F8 | Remote friendships, keys, recheck, rotation | F2, F4 | Done |
| F9 | Security review 1: verifier and state machine | F8 | Done |
| F10 | Library and covers from another instance, in signed pages | F6, F9 | Done |
| F11 | Administrator routes, web UI, self-test | F5, F8 | The routes and the self-test are done. The web UI waits for F5. |
| F12 | Key backup and restore, upgrade of existing instances | F5, F8 | The commands, the scripts, and the guide are done. The letter and the hints in the room come with the web packages. |
| F13 | Deployment, two public paths, draft guides | F10, F11, F12 | Done. |
| F14 | Security review 2: exposed deployment, and F10 to F12 | F13 | An audit of the deployment files is done, and its findings are fixed. The adversarial test of two running instances didn't run: see Q-027. |
| F15 | Internet trial, final guides | F14 | Planned |
| F16 | End-to-end and compatibility tests | F7, F13 | Planned |

## Work packages from the answers of 2026-12-24

| ID | Package | Needs | State |
|---|---|---|---|
| L1 | Library model 2: ratings in steps of 0.25 (P-067), a read without a date (P-069), a rating and a review without a read (P-076), a private notes field (P-075), and the editing defaults of P-064. Contracts, database, `library`, the view models, and the filter for friends. Steps L1a to L1d in [Library model 2](library-model-2.md). | F10, WP5b-2 | Done, with one review of the whole package and its fixes. |
| L2 | Library model 2 in the room: the rating stamp and the sticker with steps of 0.25, the empty date line, the rating of a book without a read, the private notes on the library card, and the reads from the newest to the oldest (P-097) | L1, WP5b-2 | Done: the brass wheel, the ring sticker, the lines of the card, and the folded note. |
| F17 | Friends follow-ups: the list of open invite links with revoke (P-057), the notice for an invite with a wrong key (P-058), and the copy of a friend's book with the friend's data (P-060) | F10, F11 | The services and the client API are done. The address book in the room comes with F5 and F7. |
| A1 | Administrator actions on an account: turn off, delete, a one-time link for a new password, and the letter in the room (P-079) | F11 | The services and the client API are done. The objects in the room come with the web packages. |
| I0 | The porter's trolley and the state "waiting for a place" of a book (P-239 to P-241, P-266 to P-271, P-304; it replaces the delivery crate of P-095). A list of ISBNs from the card catalog is a delivery on the server, and the trolley brings its books in loads. The import uses the same trolley. | L1, WP5b-2 | Done on 2026-12-29 for the book room; the film room's trolley comes with its first import |
| I1 | Import from a Goodreads export file (`docs/import-sync.md`, P-068 to P-077). The core is done: the parser, the mapping, runs and entries with their identity, and deliveries for the books with an ISBN, in `services/sync`, in memory. The steps I1a to I1g follow. | I0, L1, L2 | In work: the core is done on 2026-12-29 |
| I1a | `sync` as a running service: its database, its contract, its start in all-in-one, deletion with the account, and the export | I1 | Done on 2026-12-29 |
| I1b | The gateway call for a file, and the object in the room for choosing it | I1a | Planned |
| I1c | A worker that finds editions: ISBN batches, then title and author, and links to books that the reader already has. Needs one real Goodreads export first, to confirm dates with only a year, the encoding, and line breaks in reviews. | I1a | Planned |
| I1d | `PlaceImported` and `UndoImported` in `library`: status, format, reads, opinion and private notes come with the book | I1a | Planned |
| I1e | The porter's trolley's loads for an import: a bundle for each shelf, plain paper for books without a match, the choice of a status for unknown shelves | I1b, I1c, I1d | Planned |
| I1f | The packing slip and the delivery book: marks, skipped rows, runs | I1e | Planned |
| I1g | Repeated runs: slips for books in the room (`GetImportState`, `ApplyImported`) | I1f | Planned |
| I2 | Continuous sync with Hardcover, with an app of each instance owner (P-074), and the slip in the book (P-073) | I1 | Planned |
| N1 | Preparation for other languages and regions: every text of the room, the services, and the letters comes from one catalog of messages with names and plural forms; dates, numbers, and sort order follow a locale setting; the layout takes longer texts and right-to-left scripts into account. The only language stays English (USA). | The rethink of undo (`docs/ways-back.md`), because it changes many texts | Planned |
| WB | Ways back without an undo with a time limit (`docs/ways-back.md`): the crate as a trash bin with a trapdoor, crossed-out lines, old shelf labels, cut ribbons, "As it was", then the slip goes away | L2 | In work: step 1 |
| PF3 | The full picture at 30 frames per second or more on an average laptop from 2015 and a phone from 2020 (P-123), and the note for a browser without a graphics card (P-122) | Performance round 2 | Planned |
| AD | The administration as objects in the room (P-108): a design note first | F11, A1, F12 | Planned |
| HB | The help book on the front desk (P-114) | WB | Planned |
| MG0 | Movies and series, and video games: three explorations for the stakeholder: the look and the rooms (with sketches), the outside services for data, import, and sync, and the model and the services beside the book library. Then the decisions, then the build. Music waits (P-130). | – | In work |
| DS | The documentation website on GitHub Pages, in two parts: for readers and for people who run an instance. Its sources are in `site/`. A change of what a user sees or of what a deployer does updates it in the same branch. | – | In work |

## Work stream: the physical room

The stakeholder asked for this stream on 2026-12-24 (P-089). It runs beside the feature packages. A feature package
that adds an object or a motion passes the collision tests of V1 before its merge.

| ID | Package | Needs | State |
|---|---|---|---|
| V1 | Collision checker for tests, the first scenarios (put back, drag, full board, tidy-up, crate, papers, interruptions), and the fixes for the faults that they find | WP5b-2 | Done. The seven scenarios have no contact. A stress test with quick actions at the same time still finds contacts (D-WP5F-1, D-WP5F-4): V1b. |
| V1b | The contacts of the stress test, the stress test as a failing test, the focus fault D-WP5F-5, and the fixed waits in the browser specs that can hide races | V1 | Planned |
| V2 | Detail pass for the small objects: duster, bell, lever, lamp, crate, cart, fittings | WP5b-2 | Done |
| V3 | One planner for the paths of books: lanes in depth, the order of motions, interruptions. The motions of all packages use it. | V1 | Planned |
| V4 | The collision scenarios run in CI for each change of the scene, with the pictures of the worst frames as build output | V1, WP6b | Planned |
| V5 | Review of the whole room by an independent agent after each milestone: clipping, detail, sharpness, cost at rest. The stakeholder gets the list before the demo. | V1, V2 | Planned |

## Maintenance rounds

A maintenance round is a work package without features. A round starts in each of these cases:

- Three or four feature work packages merged after the last round.
- A milestone ends.
- CI fails for a reason that isn't a change in the code, or a review reports the same weakness a second time.

A round does these tasks:

1. Take the open items of [Technical debt](tech-debt.md) that are due, and fix them.
2. Update the dependencies, and run the full build and the end-to-end tests.
3. Check CI: failures without a code cause, the run time, and the tests that depend on real time.
4. Compare the docs with the code, and correct the docs.
5. Remove dead code, unused dependencies, and merged branches.

| Round | After | Status |
|---|---|---|
| M1 | WP2, WP3, WP4, WP6a | Done |
| M2 | S2, F1 to F6 | Backend part done. The web part waits for WP5b-2: D-005, D-007, D-016, and the `ws` override in `web`. |
| M3 | The development process: a quick and a full tier of the browser tests, free ports, one command for a new worktree, unique debt IDs with a check, cleanup of Docker resources of one project, `CLAUDE.md` with the rules for agents | Done. Open: the fixed waits in the browser specs that can hide races, and a nightly run of the three browsers (D-028). |

