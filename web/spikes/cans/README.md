# Spike: 2,000 film cans in the room

This folder answers one question of `docs/media-speed.md`: how fast can the room draw 2,000 round film cans? It isn't product code. No product file
imports it, and `eslint.config.js` skips it. Remove it when step F3 is built.

The spike runs only with the code from before step F1, because it replaces files that have other names now. The can of the tests in `web/scale/cans`
goes through the seam of the product.

## How it works

`vite.config.ts` builds the room of the product two times from the same entry:

| Build | Port | Content |
|---|---|---|
| `books` | 5444 | The room of the product, without a change |
| `cans` | 5445 | The same room. `swap.ts` replaces five modules and three sizes, so all books are cans. |

So the lamp, the shadows, the shelves, the motions, and the layout are the ones of the product, and only the item is different.

| File | Replaces | Content |
|---|---|---|
| `canGeometry.ts` | `books/caseGeometry.ts` | The mesh of the can, of the separator, and of the shadow |
| `CanInstances.ts` | `books/BookInstances.ts` | The cans, separators, stacks, and shadows as instances |
| `paintBand.ts` | `books/paintSpine.ts` | The band: a part of a poster, the title, the year, and the rating |
| `canMaterial.ts` | `materials/bookMaterial.ts` | One more branch in the shader of the books |
| `cabinet.ts` | `objects/furniture.ts` | Boards with two rails and a flat, dark back |

What isn't real: the separators stand in the gap between two cans and cover 1.5 mm of each. The bands of lying cans have the layout of standing ones.
The open can shows the papers of a book. The drawers are as high as the free space below the rows.

## The variants

The address has the options, for example `http://127.0.0.1:5445/?books=2000&front=32&profile=5`. `options.ts` describes them: `front`, `back`, `profile`,
`program`, `shadow`, `fins`, `rails`, `backLast`, `order`, `stacks`, `cases`, `open`, and `posters`.

The recommended can is `cans&front=32&back=8&order=middle&backLast=1`.

## Measure

Build and serve, from `web/`. The script writes the process IDs for the stop at the end.

```sh
spikes/cans/serve.sh DIRECTORY
kill "$(cat DIRECTORY/books.pid)" "$(cat DIRECTORY/cans.pid)"
```

Run the measurements on a quiet computer. `cost.ts` and `motions.ts` compare in two turns and write `DROPPED` when the turns differ by more than 15%. All of them open no window, and each one draws books and cans in turns in one run.

```sh
M="../tools/heavy-run.sh --no-docker --measure --name cans --"
$M node spikes/cans/cost.ts 1920x1080@1 1 8 books cans              # one full frame of each variant
$M node spikes/cans/motions.ts 1920x1080@1 1 1 2 books cans         # the motions: size, copies, slow scripts, rounds
$M node spikes/cans/bands.ts 1920x1080@1 6 books cans               # the paint of the bands, and real posters
$M node spikes/cans/compile.ts 'cans&program=own' books              # the compile time of a program
node spikes/cans/hidden.ts 1920x1080@1 books cans                   # counts, so the load doesn't matter
node spikes/cans/facets.ts 1150x650@2 'cans&front=24' 'cans&front=48'
node spikes/cans/look.ts cans 1150x650@2 FILE.png
```

`window.sh DIRECTORY` runs all timed comparisons in one quiet window, the most important ones first. It needs about 12 minutes.

`standIn.ts` slows the graphics card. It is a copy from the third round of the performance work. The number of copies for a laptop comes from `cost.ts`:
the number for which a full frame of the books needs 7 times (Iris Xe) or 25 times (a laptop of 2015) its time.
