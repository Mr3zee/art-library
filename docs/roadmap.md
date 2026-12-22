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
| WPC | Contracts: `.proto` files, gateway HTTP types, client API interfaces, in-memory implementation of the client API, domain types | WP1 | Done |
| WP2 | `catalog` service: ISBN and title lookup, edition cache, cover storage | WPC | In progress |
| WP3 | `library` service: accounts, sessions, items, reads, statuses, shelves, positions | WPC | In progress |
| WP4 | `gateway` service and the HTTP client in `shared/client`: HTTP API, sign-in, covers | WPC | In progress |
| WP5a | View models and web scene on the in-memory client API: design tokens, room, bookcase, books, cart, open book with library card, drag, tidy-up. First visual demo | WPC | In progress |
| WP5c | Scale and craft pass on the scene: a test with 2,000 books (P-030), then material detail, light, motion with weight, textures at the resolution of the screen (P-029) | WP5a | Planned |
| WP5b | Web scene, editing: reads, status, shelves, card catalog, sign-in, settings | WP5a, stakeholder feedback | Planned |
| WP6 | Integration: web scene on the real API, web app in the image, end-to-end tests | WP2, WP3, WP4, WP5b | Planned |

Each work package ends with a review by a separate agent and a green CI run.
