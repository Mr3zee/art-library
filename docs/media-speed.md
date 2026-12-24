# The speed of the film room

This note answers one question: can the room draw 2,000 round film cans with the full picture, at 30 frames per second or more, on an average laptop
of 2015? It is for the builders of step F3 in `docs/media-rooms.md`. The code of the measurements is in `web/spikes/cans`, and its README has the commands.

## 1. The answer

**The work for the graphics card fits. The frame time isn't confirmed.**

- By the counts, a view of cans costs about the same as a view of books: 20% fewer triangles and 5% fewer draw calls in the most expensive frame, and the same number of shaded points (169 against 168 for 100 pixels). This holds only with the can of section 3.
- No comparison of frame times ran, because the computer was never quiet enough. Section 7 has the commands. **Do them before F3 starts.**
- The books are the reference, and in round three of the performance work they did not hold 30 frames per second on the stand-in for a laptop of 2015: the lever at 1440×900 with density 2 had a median of 50 ms. So nobody can promise 30 frames per second for cans at that size. A cheaper item alone doesn't solve this.

## 2. How we measured

- The room of the product draws all 2,000 items as cans. The lamp, the shadows, the motions, and the layout don't change. So "cans against books" compares only the items.
- The film rows are lower, so a view has more items: 75 cans and 16 on the cart, against 60 books and 14.
- **Counts** (triangles, draw calls, bytes, shaded points) don't depend on the load of the computer. They are final.
- **Times** are ratios: cans against books, in turns in one run. No timed comparison ran in valid conditions (a load of 12 or less). Each time in this note was measured at a load of 14 to 45. It is an indication and needs a new run.
- The stand-in for a slow laptop draws each thing many times. Its factor changes with the power state of the graphics card, so absolute frame times are only an indication.

## 3. The recommended can

| Part | Recommendation |
|---|---|
| Mesh on the shelf | One strip for the rim with 32 parts on the front half and 8 on the back half, and two flat lids: 156 triangles |
| Lips of the rim | Only in the normals, not in the mesh |
| Mesh in the hand | Its own mesh with 72 parts for each half and 9 rings: lid and body, 1,724 triangles each |
| Second mesh for far cans | None |
| Shadow | The mesh of the can itself, as for books. All counts of this note use it. |
| Back of the cabinet | One flat plate for each bay, the last part of the mesh of the boards |
| Shader | One more branch in the shader of the books. No new program. |
| Band | A cell of the atlas that exists, 184 mm high. The status tape is a stripe in the shader. |
| Order | Cans near the middle of the view first |
| Separators, cases of series | One instanced mesh for each |

## 4. The seven questions

### Geometry

How many points of the picture differ by more than 24 of 255 from a can with 360 sides (the full view, about 90 cans):

| Parts, front and back | Triangles | 1150×650, density 1 | 1150×650, density 2 | 1920×1080, density 1 | 1920×1080, density 2 |
|---|---|---|---|---|---|
| 16 and 4 | 76 | 3,310 | 24,012 | 13,730 | 79,798 |
| 24 and 6 | 116 | 437 | 3,457 | 2,076 | 18,354 |
| **32 and 8** | **156** | **103** | **554** | **434** | **4,369** |
| 48 and 8 | 220 | 38 | 134 | 145 | 455 |

- With 32 parts, the largest error of the edge is 0.29 pixels at 1920×1080 with density 2 (calculated). We see no facet in the pictures. With 24 parts, the error is 0.52 pixels.
- Lying cans in a stack need the same mesh: 437 points at 1920×1080, density 1.
- Smooth normals hide each facet inside the rim. Only the outline can show one.
- A can in the hand shows its full circle. There, 64 sides have an error of 0.29 pixels, and 96 sides 0.13. So 144 sides are more than enough.
- Real lips need 476 triangles (5 rings) or 796 (9 rings). At the size of the shelf the only difference is a slightly brighter lip.
- A book has 360 (paper), 504 (cloth), or 1,848 (leather) triangles, and 26 more for the pages and the ribbon. So a can is lighter than each book, and a second mesh for far cans saves nothing that counts.

### Band

| | Books | Cans |
|---|---|---|
| Texts near the view | 105 | 120 |
| Atlas at density 1 | 67.1 MB | 44.7 MB |
| Atlas at density 2 | 111.8 MB | 111.8 MB |
| Most bytes in one frame, lever and scroll at 1150×650 | 1,725 KB | 1,332 KB |

One atlas for all 2,000 bands isn't necessary. The atlas of the product holds only the items near the view. Indications with scripts 6 times slower, at a load of 41 to 45:

| Work | Time |
|---|---|
| Paint all 120 bands again | 16 to 22 ms, in 6 or 7 parts of at most 4.5 ms |
| Paint all 105 spines again | 29 to 34 ms, and 276 ms with the search for the lines of the texts |
| Poster: the page decodes the file (342×513, 25 KB) and draws a part | 7.0 ms for one |
| Poster: `createImageBitmap` cuts and scales the file | 1.8 ms for one |
| **Poster: the server cuts the part (64×140, 2.6 KB)** | **0.9 ms for one** |

- Let the server cut the poster. For 120 cans, the page loads about 310 KB in place of 3 MB. At density 2 the part must have twice the width and height, which we didn't measure.
- We don't know the time of the first search for the lines of the bands. The lines were probably known before the test of the cans.
- Keep the lessons of the earlier rounds: paint in parts, use one text size, and load no poster in a motion.

### Frame time

**Not measured:** the ratio of cans to books on this computer, on the stand-in for Iris Xe, and on the stand-in for a laptop of 2015.

Only this is known: at 1150×650 with density 1 on the computer of the test, at a load of 25 to 31, both rooms had a median of 16.7 ms and a p99 of 16.8 ms in the lever, the scroll, the tidy-up of a row, the way out and back of an item, and the lamp switch. The worst frame was 16.8 ms, except for the way out of a can: 50 ms, in the motion that compiles a program (see "Draw calls").

Points that the card shades for 100 pixels at 1920×1080:

| | All | Items: shaded | Items: visible |
|---|---|---|---|
| Books | 168 | 60.5 | 38.1 |
| Cans, in the order of the row | 183 | 45.4 | 30.9 |
| Cans, middle of the view first | 171 | 33.8 | 30.9 |
| The same, and the back as the last part of the boards | 169 | 33.8 | 30.9 |

The order is free: the picture is the same in each point. The dark back is one flat plate for each bay. The cabinet of the spike has drawers that are too high, and the wood of the cabinet has 32 hidden points, against 10 in the book room. Step F4 can probably remove most of the difference.

### Shadows

Points that differ by more than 8 of 255 from the picture with the full mesh in the shadow:

| Shadow | Points of 2,073,600 | Time |
|---|---|---|
| **Full mesh for each can** | 0 | not measured |
| A prism of 44 triangles for each can | 2,884 | not measured |
| One prism for each group of six | 6,769 | not measured |
| No shadow of the cans | 52,567 | not measured |

The prism saves 112 triangles for each can in the shadow picture, but it is one more mesh. Use it only if the run of section 7 shows a gain. Without the shadows, the picture is clearly wrong.

### Standing, lying, and rails

| Part | Triangles | Draw calls in a frame |
|---|---|---|
| Separator | 40 each | 1 for all |
| Two rails on each board | in the mesh of the boards | 0 |
| 8 lying cans in place of 8 standing ones | the same | 0 |

A stack hides more of the lids: 39 shaded points of the items for 100 pixels, against 45 for standing cans (both in the order of the row). The time of each part is not measured.

### Series

A closed case is a box with bevels, metal corners, a strap, and a label with the poster: 616 triangles. It takes the place of three cans (468 triangles). All cases are one draw call. The time is not measured.

The open case and its punch card are paper, thus HTML. The 3D side has these tasks:

- Show the case at the reader and hide its instance on the shelf, as for a book.
- Show up to 20 season cans. With the mesh of the hand (lid and body as one mesh), they add one draw call and 57,520 triangles. The mesh of the shelf is enough for all cans except the one that comes out.
- Give the place of the card on the screen when the motion ends. While the card moves, the room draws no frames.

### Draw calls, programs, textures

| Most in one frame, 1150×650 | Books | Cans | Budget of today |
|---|---|---|---|
| Draw calls (lamp switch) | 182 | 173 | 195 |
| Triangles (lamp switch) | 690,474 | 549,252 | 760,000 |
| Bytes to the card, textures (can or book out) | 2,282 KB | 3,592 KB | 4,200 KB |
| Programs in the whole visit | 23 | 22 | 40 |
| Textures | 39 | 39 | 40 |
| Lights | 4 | 4 | 4 |

- Use the shader of the books with one more branch. An own program gives the same picture, but each program needs about 220 ms to compile on the computer of the test, before the first lift of the shutter. This time is from a load of 14, and a slow laptop needs more.
- In the spike, the first can that comes out compiles one program in the motion. `Engine.compile` must know the material of the can in the hand.
- Textures are the tightest budget: 39 of 40. The film room can't bring its own textures while the ones of the book room stay on the card.

## 5. Budgets for F3

Proposed lines for `web/scale/budgets.spec.ts`, for 2,000 cans at 1150×650 with density 1. Where the cans need less than the books, the bound is about 10% above the value of the spike.

```ts
const CAN_FRAME_BUDGETS = {
  drawCalls: 195,          // spike: 173. The functional objects of the film room (F4) aren't in it.
  triangles: 605_000,      // spike: 549,252
  shadows: 2,
  bufferBytes: 180_000,    // spike: 162,000
  textureBytes: 4_200_000, // spike: 3,680,000
  programs: 0,             // spike: 1, see "Draw calls"
}
const CAN_ROOM_BUDGETS = {
  lights: 4,
  textures: 40,            // spike: 39
  textBytes: 50_000_000,   // spike: 44,700,000
}
const MAX_PROGRAMS = 40    // spike: 22
```

F3 also needs a test for the mesh: at most 160 triangles for a can on the shelf.

## 6. What doesn't fit, and the fallback

| Not possible, or not safe | Fallback |
|---|---|
| A promise of 30 frames per second on a laptop of 2015 at 1440×900 with density 2. The books don't hold it. | The quality levels of the product lower the number of pixels. |
| Real lips on all cans on the shelf: 5 times the triangles of the recommended can with 9 rings | Lips in the normals |
| 24 parts or fewer at density 2: the edge has an error of half a pixel at 1920×1080 | 32 parts at each density |
| 70 MB of bands at density 2: books and cans both need 112 MB | The budget counts only density 1. Decide if density 2 needs its own budget. |
| Own textures for the film room next to the ones of the book room | Use the same detail textures, or free one room before the other loads |

Risks that stay open:

- The frame times, see section 7.
- The cans were measured on the engine before round three of the performance work. Its new drawing order can change the ratio.
- Real posters have more detail than the 24 drawn ones, and the time to load them isn't in any number.
- The bands of lying cans have the layout of standing ones in the spike.
- The spike can only change the order of the cans at the start. A row that moves needs the order of its new place.

## 7. The run that confirms this

The computer needs a load of 5 or less, for about 45 minutes in pieces of 1 to 3 minutes. Start the two servers as the README of the spike says. Then run from `web/`:

```sh
R='cans&front=32&back=8&order=middle'
M="../tools/heavy-run.sh --no-docker --measure --name cans --"
# The number of copies for 7 and 25 times the time of the books: compare 1, 8, and 24, then use the results as LOW and HIGH.
for n in 1 8 24; do $M node spikes/cans/cost.ts 1920x1080@1 $n 6 books "$R"; done
for s in 1920x1080@1 1440x900@2; do for n in 1 LOW HIGH; do $M node spikes/cans/motions.ts $s $n 1 2 books "$R"; done; done
$M node spikes/cans/cost.ts 1920x1080@1 HIGH 8 "$R" "$R&shadow=light" "$R&shadow=row" "$R&shadow=none"
$M node spikes/cans/cost.ts 1920x1080@1 HIGH 8 "$R" "$R&fins=0" "$R&fins=0&rails=0" "$R&stacks=1" "$R&cases=1" "$R&open=20"
$M node spikes/cans/bands.ts 1920x1080@1 6 books "$R"
$M node spikes/cans/compile.ts 'cans&program=own' books
```

The number of copies is different for each size, so repeat the first step for 1440×900 with density 2.
