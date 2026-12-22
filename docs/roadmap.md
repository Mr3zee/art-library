# Roadmap

## Milestones

| Milestone | Content | Status |
|---|---|---|
| 1 | Books, solo library on one local instance | In progress |
| 2 | Friends, federation between instances, relay | Design in progress |
| 3 | Design editor, design sharing | Planned |
| 4 | Movies and series | Planned |
| 5 | Video games | Planned |
| 6 | Music, sync import from streaming services | Planned |
| Import | Import and sync with other book services. See [Import and sync](import-sync.md) | Design proposed, questions open |
| Later | Cloud cluster on Hetzner, observability stack, administrator dashboard, mobile apps | Planned |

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
| WP5d | WebGL renderer for the scene on the existing view models: materials, lamp light and shadows, 2,000 books, DOM mirror for accessibility (P-033, T-074, T-075) | WP5c | In progress |
| WP5b-1 | View models for editing: reads, status, format, shelves, card catalog, sign-in and registration, settings | WP5d | Done, not merged. WP5b-2 merges it. |
| WP5b-2 | Editing in the scene: the view models of WP5b-1 on world objects | WP5b-1, WP5d | Planned |
| WP6a | Integration of the services: end-to-end tests on the real services through the HTTP client, the web app in the image, the page security policy | WP2, WP3, WP4 | Done |
| WP7 | Cover size classes for the scene, and the account ID in the library response | WP6a | Done |
| WP6b | Integration of the scene: the web scene on the real API, end-to-end tests in a browser | WP5b-2, WP6a | Planned |

Each work package ends with a review by a separate agent and a green CI run.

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
| M2 | WP5d, WP5b | Planned |

