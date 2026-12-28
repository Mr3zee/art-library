# The documentation website

The public site has two parts: "Use your library" for readers and "Run an instance" for deployers. GitHub Pages serves it.

| Task | Command in `site/` |
|---|---|
| Install | `pnpm install` |
| Preview, with a new build after each change | `pnpm dev`, or `PORT=5433 pnpm dev` |
| Build into `dist` | `pnpm build` |
| Build, and run all checks | `pnpm test` |
| Take the pictures again | `pnpm site:shoot` in `web/`. With names, only these: `pnpm site:shoot rating wheel`. |

## Files

| Path | Content |
|---|---|
| `content/` | The pages in Markdown. The lists in `scripts/pages.ts` have their order. |
| `images/` | The pictures of the room. `web/scale/shootSite.ts` takes them. At most 25, and at most 300 KB each. |
| `objects.json` | The objects of the room without a section, each with the reason |
| `topics.json` | The section for each group of texts of the app. "planned" has the groups that the app doesn't have yet. "builtButNotReachable" has the groups of a room that no reader can open yet. Both have their sections on `next.md`. |
| `scripts/build.ts` | The generator. `marked` reads the Markdown. |
| `scripts/check.ts` | The checks |
| `scripts/palette.ts` | The colors of both themes, from the design tokens of the room, and the lowest contrast of each pair |
| `styles/`, `client/` | The style, and the script for the search and the copy buttons. The site is readable without the script. |

## Write a page

Each page starts with these lines. The description says what the reader can do after the page:

```
---
title: Shelves and order
short: Shelves
description: After this page, you can name, move, sort, and remove your shelves.
---
```

`short` is optional. It is the name in the navigation.

| Form | Result |
|---|---|
| `[Backup](../run/backup.md#restore-a-backup)` | A link. The build and the check find a wrong one. |
| `![Text for a reader who can't see it](wheel.webp "Caption")` | A picture from `images/` |
| `> [!NOTE]`, `[!TIP]`, `[!WARNING]`, `[!COMING]` | An index card. "Coming" is for a thing that doesn't work yet. |
| `## The lamp {objects: Hanging lamp}` | The section explains this object of the tables in `docs/product.md`. Use a semicolon between two objects. |
| ```` ```yaml file=deploy/proxies/nginx.yaml ```` | A file of the repository, so the example can't get old |
| ```` ```yaml title="home.yaml" ```` | A file that the reader creates |
| `{{repository}}` | The address of the repository. Only the CI knows it. |

- One idea in a paragraph, short words, American spelling. Say first what to do, and then why.
- Describe what works today. Everything else is on the page `next.md`, without a date.
- The site is public. Example names are `library.example` and `example.org`.

## Checks

`pnpm check` fails for:

- a link without a target, or a file from another host. It lists the links to other sites and doesn't open them.
- a command, file, service, port, or path of the API in the part for deployers that the repository doesn't have
- a setting of the Compose files without a row on the page of the settings, or with another default
- an object of the room without a section
- a new group of texts in `shared/messages/en-US.json` without a line in `topics.json`, or a planned group that the app has now. So a new object can't come while `next.md` still promises it.
- a web app that perhaps can open a second room, while `topics.json` still has groups in "builtButNotReachable". The check looks only for a new use of the view model of the wings in `web/src`. It doesn't see another way into a room, for example a changed first room of a new account on the server.
- a color outside of the palette, or a contrast that is too low
- a picture without a use, or a picture that is too large
- an internal number, a path of a computer, or an address of a person

It doesn't run the commands of the guides. After a change in `deploy/`, run them one time.

## Publish

`.github/workflows/site.yml` publishes the site after a push to `main` that changes it. The owner of the repository turns it on one time:
**Settings**, **Pages**, **Source**: "GitHub Actions".
