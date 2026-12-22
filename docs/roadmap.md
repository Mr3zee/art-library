# Roadmap

## Milestones

| Milestone | Content | Status |
|---|---|---|
| 1 | Books, solo library on one local instance | In progress |
| 2 | Friends, federation between instances, relay | Planned |
| 3 | Design editor, design sharing | Planned |
| 4 | Movies and series | Planned |
| 5 | Video games | Planned |
| 6 | Music, sync import from streaming services | Planned |
| Later | Cloud cluster on Hetzner, observability stack, administrator dashboard, mobile apps | Planned |

## Milestone 1 work packages

| ID | Work package | Depends on | Status |
|---|---|---|---|
| WP1 | Build skeleton: Gradle modules, one gRPC call through kotlinx-rpc, Kotlin to TypeScript export, Compose file, CI | | Done |
| WPC | Contracts: `.proto` files, gateway HTTP types, client API interfaces, in-memory implementation of the client API, domain types | WP1 | In progress |
| WP2 | `catalog` service: ISBN and title lookup, edition cache, cover storage | WPC | Planned |
| WP3 | `library` service: accounts, sessions, items, reads, statuses, shelves, positions | WPC | Planned |
| WP4 | `gateway` service and the HTTP client in `shared/client`: HTTP API, sign-in, covers | WPC | Planned |
| WP5 | View models and web scene on the in-memory client API: bookcase, books, cart, card catalog, library card, default design, animations | WPC | Planned |
| WP6 | Integration: web scene on the real API, end-to-end tests | WP2, WP3, WP4, WP5 | Planned |

Each work package ends with a review by a separate agent and a green CI run.
