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
| WP1 | Build skeleton: Gradle modules, one gRPC call through kotlinx-rpc, Kotlin to TypeScript export, Compose file, CI | | In progress |
| WP2 | `catalog` service: ISBN and title lookup, edition cache, cover storage | WP1 | Planned |
| WP3 | `library` service: accounts, sessions, items, reads, statuses, shelves, positions | WP1 | Planned |
| WP4 | `gateway` service and `shared/client`: HTTP API, sign-in, view models | WP2, WP3 | Planned |
| WP5 | Web scene: bookcase, books, cart, card catalog, library card, default design, animations | WP1 | Planned |
| WP6 | Integration: web scene on the real API, end-to-end tests, all-in-one launcher | WP4, WP5 | Planned |

Each work package ends with a review by a separate agent and a green CI run.
