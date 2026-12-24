# The speed of the film room

This note answers one question: can the room draw 2,000 round film cans with the full picture, at 30 frames per second or more, on an average laptop
of 2015? It is for the builders of step F3 in `docs/media-rooms.md`. The code of the measurements is in `web/spikes/cans`, and its README has the commands.

## 1. The answer

**Yes on Iris Xe. On a laptop of 2015: yes with limits at 1920×1080 with density 1, and no at 1440×900 with density 2.**

| Computer (stand-in) | 1920×1080, density 1 | 1440×900, density 2 |
|---|---|---|
| Iris Xe | Yes: 60 frames per second | Yes: 60 frames per second |
| Laptop of 2015 | With limits: 31 to 44 frames per second on average, and up to 6% of the frames are later than 34 ms | No: 24 to 28 frames per second on average |

- **Cans are cheaper than books.** The graphics card needs 0.72 to 0.96 times the time of the books, in each motion and at both sizes. The mean frame is shorter too. But the cans alone don't make the room fast enough where the books aren't.
- **The limits:** the can of section 3, no more things in the room than in the spike, and no slow scripts at the same time. The margin is small. In round three of the performance work, the calibration of the stand-in gave 46 copies at 1920×1080 in place of 35. With such a card, the cans would miss the target too.

## 2. How we measured

- The room of the product draws all 2,000 items as cans. The lamp, the shadows, the motions, and the layout don't change. So "cans against books" compares only the items.
- The film rows are lower, so a view has more items: 75 cans and 16 on the cart, against 60 books and 14.
- **Counts** (triangles, draw calls, bytes, shaded points) don't depend on the load of the computer. They are final.
- **Times** are ratios: cans against books, in turns in one run. They come from a quiet window at a load of 3.5 to 6.1, and no pair of turns of section 4, "Frame time", differs by more than 15%.
- The stand-in for a slow laptop draws each thing many times. Its factor changes with the power state of the graphics card. So the ratios are sure, and absolute frame times are only an indication. The calibration gave 35 copies (2015) and 9 (Iris Xe) at 1920×1080, and 27 and 6 at 1440×900 with density 2.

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
- Real lips need 476 triangles (5 rings) or 796 (9 rings). At the size of the shelf, the only difference is a slightly brighter lip. On the stand-in for a laptop of 2015, a frame needs 1.06 to 1.19 times the time with 5 rings, and 1.11 to 1.27 times with 9.
- A book has 360 (paper), 504 (cloth), or 1,848 (leather) triangles, and 26 more for the pages and the ribbon. So a can is lighter than each book, and a second mesh for far cans saves nothing that counts.

### Band

| | Books | Cans |
|---|---|---|
| Texts near the view | 105 | 120 |
| Atlas at density 1 | 67.1 MB | 44.7 MB |
| Atlas at density 2 | 111.8 MB | 111.8 MB |
| Most bytes in one frame, lever and scroll at 1150×650 | 1,725 KB | 1,332 KB |

One atlas for all 2,000 bands isn't necessary. The atlas of the product holds only the items near the view. 

With scripts 6 times slower:

| Work | Time |
|---|---|
| Paint all 120 bands again | 10 to 19 ms, in 6 or 7 parts of at most 4.6 ms |
| Paint all 105 spines again | 25 to 28 ms, and 153 ms with the search for the lines of the texts |
| Poster: the page decodes the file (342×513, 25 KB) and draws a part | 5.2 ms for one |
| Poster: `createImageBitmap` cuts and scales the file | 1.5 ms for one |
| **Poster: the server cuts the part (64×140, 2.6 KB)** | **0.7 ms for one** |

- Let the server cut the poster. For 120 cans, the page loads about 310 KB in place of 3 MB. At density 2 the part must have twice the width and height, which we didn't measure.
- We don't know the time of the first search for the lines of the bands. The lines were probably known before the test of the cans.
- Keep the lessons of the earlier rounds: paint in parts, use one text size, and load no poster in a motion.

### Frame time

Cans as a part of the books, in turns in one run. A range has the four turns of two runs, and "2 turns" the two of one run.

| Motion | Card time, 1920×1080, density 1 | Card time, 1440×900, density 2 | Mean frame, 1920×1080, density 1 | Mean frame, 1440×900, density 2 |
|---|---|---|---|---|
| Lever | 0.82–0.86 | 0.86–0.91 | 0.85–0.90 | 0.88–0.93 |
| Scroll through the shelves | 0.89–0.92 | 0.89–0.90 | 0.91–0.96 | 0.93–0.99 |
| An item comes out | 0.72–0.81 | 0.82–0.84 | 0.81–0.85 | 0.87 |
| An item goes back | 0.89–0.94 | 0.90–0.93 | 0.85–0.90 | 0.87–0.90 |
| Lamp off | 0.88–0.93 | 0.88–0.89 | 0.88–0.93 | 0.88–0.91 |
| Lamp on (2 turns) | 0.85 | not measured | 0.86–0.87 | not measured |
| Tidy-up of a row (2 turns) | 0.86–0.96 | not measured | 0.87–0.95 | not measured |

On the stand-in for Iris Xe, the card time is 0.75 to 0.92 times the time of the books, and all medians and p95 are 16.7 or 16.8 ms. One late frame of 100 ms exists when an item comes out, for the cans at both sizes and for the books at 1920×1080.

Frames on the stand-in for a laptop of 2015, in ms. "Late" is the share of the frames above 34 ms. Median, p95, and p99 are the higher value of the two runs.

| Motion | Item | 1920×1080, density 1: mean | median, p95, p99, worst | late | 1440×900, density 2: mean | median, p95, p99, worst | late |
|---|---|---|---|---|---|---|---|
| Lever | Books | 29–32 | 33, 50, 50, 50 | 6% | 40–41 | 50, 50, 50, 50 | 58% |
| | Cans | 26–27 | 33, 33, 50, 50 | 4% | 35–38 | 33, 50, 50, 50 | 34% |
| Scroll | Books | 29–31 | 33, 33, 50, 50 | 1% | 41–44 | 50, 50, 67, 67 | 62% |
| | Cans | 26–29 | 33, 50, 50, 50 | 5% | 38–42 | 50, 50, 67, 67 | 49% |
| Comes out | Books | 28–29 | 33, 50, 50, 100 | 4% | 41–44 | 50, 50, 67, 100 | 57% |
| | Cans | 23–24 | 17, 33, 33, 100 | 0% | 35–38 | 33, 50, 67, 100 | 26% |
| Goes back | Books | 29–31 | 33, 50, 50, 67 | 5% | 42–46 | 50, 50, 67, 117 | 71% |
| | Cans | 25–28 | 33, 33, 50, 50 | 2% | 37–42 | 50, 67, 67, 117 | 47% |
| Lamp off | Books | 31–34 | 33, 50, 50, 67 | 9% | 44–47 | 50, 67, 67, 67 | 76% |
| | Cans | 28–30 | 33, 33, 50, 67 | 4% | 40–42 | 50, 50, 50, 50 | 51% |
| Lamp on | Books | 35–37 | 33, 50, 50, 67 | 23% | not measured | | |
| | Cans | 30–32 | 33, 50, 50, 50 | 6% | not measured | | |
| Tidy-up | Books | 33–34 | 33, 50, 50, 50 | 8% | not measured | | |
| | Cans | 29–32 | 33, 33, 50, 50 | 4% | not measured | | |

- The scroll at 1920×1080 is the one motion where cans have more late frames than books, although their mean is lower.
- With scripts 6 times slower and the usual graphics, the lever has no frame above 34 ms. In the scroll, 4 of 223 frames of the cans are above it, and 18 of 161 of the books. The two turns of the scroll differ too much for a ratio.
- Slow scripts and slow graphics together are not measured. A real laptop of 2015 has both.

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

| Shadow | Points of 2,073,600 | Time of a frame with new shadows, 2015 |
|---|---|---|
| **Full mesh for each can** | 0 | 1 |
| A prism of 44 triangles for each can | 2,884 | 0.99–1.01 |
| One prism for each group of six | 6,769 | 0.99–1.01 |
| No shadow of the cans | 52,567 | 0.96–1.11 |

The prism saves 112 triangles for each can in the shadow picture, but the frame isn't faster. So the shadows of the cans cost nothing that we can measure, and the can keeps its own mesh. Without the shadows, the picture is clearly wrong.

### Standing, lying, and rails

| Part | Triangles | Draw calls in a frame |
|---|---|---|
| Separator | 40 each | 1 for all |
| Two rails on each board | in the mesh of the boards | 0 |
| 8 lying cans in place of 8 standing ones | the same | 0 |

A stack hides more of the lids: 39 shaded points of the items for 100 pixels, against 45 for standing cans (both in the order of the row).

Time of a frame on the stand-in for a laptop of 2015, as a part of the time with standing cans, separators, and rails:

| Room | Without new shadows | With new shadows |
|---|---|---|
| Without separators | 0.93–0.98 | 1.00 |
| Without separators and rails | 0.95–0.97 | 0.97–1.02 |
| 8 cans of each board in a stack | 0.97–1.01 | 1.00–1.02 |

So separators and rails cost at most 7%, and a stack costs the same as standing cans.

### Series

A closed case is a box with bevels, metal corners, a strap, and a label with the poster: 616 triangles. It takes the place of three cans (468 triangles). All cases are one draw call. With one case on each board, a frame needs 0.98 to 1.11 times the time, so a case costs about as much as the cans in its place.

The open case and its punch card are paper, thus HTML. The 3D side has these tasks:

- Show the case at the reader and hide its instance on the shelf, as for a book.
- Show up to 20 season cans. With the mesh of the hand (lid and body as one mesh), they add one draw call and 57,520 triangles. **This is too much for a laptop of 2015:** a frame needs 1.27 to 1.40 times the time. Use the mesh of the shelf for all cans except the one that comes out, and measure it again in step F7.
- Give the place of the card on the screen when the motion ends. While the card moves, the room draws no frames.

### Draw calls, programs, textures

| Most in one frame, 1150×650 | Books | Cans | Budget of today |
|---|---|---|---|
| Draw calls (lamp switch) | 182 | 173 | 195 |
| Triangles (lamp switch) | 690,474 | 549,252 | 760,000 |
| Bytes to the card, textures (can or book out) | 2,282 KB | 3,592 KB | 4,200 KB |
| Programs in the whole visit | 25 | 24 | 40 |
| Textures | 39 | 39 | 40 |
| Lights | 4 | 4 | 4 |

- Use the shader of the books with one more branch. An own program gives the same picture, but each program needs about 190 ms to compile on the computer of the test, before the first lift of the shutter. A slow laptop needs more.
- The own program makes a frame faster: 0.81 to 0.98 times the time, because it has no light for fibers. The fastest frames differ by 5 or 6%. So it is the first reserve if F3 misses its target.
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
const MAX_PROGRAMS = 40    // spike: 24
```

F3 also needs two tests:

- The mesh of a can on the shelf has at most 160 triangles.
- In `web/scale`, a full frame of the film room needs at most the time of the book room, measured in turns in one run. This doesn't depend on the computer.

## 6. What doesn't fit, and the fallback

| Not possible, or not safe | Fallback |
|---|---|
| 30 frames per second on a laptop of 2015 at 1440×900 with density 2: 24 to 28 on average. The books have 21 to 25. | The quality levels of the product lower the number of pixels. The measurements kept the best level. |
| Each frame in 34 ms on a laptop of 2015 at 1920×1080: up to 6% are later | The same quality levels, or the own program |
| 20 cans with the mesh of the hand in an open case | The mesh of the shelf for all cans except one |
| Real lips on all cans on the shelf: 6 to 27% more time | Lips in the normals |
| 24 parts or fewer at density 2: the edge has an error of half a pixel at 1920×1080 | 32 parts at each density |
| 70 MB of bands at density 2: books and cans both need 112 MB | The budget counts only density 1. Decide if density 2 needs its own budget. |
| Own textures for the film room next to the ones of the book room | Use the same detail textures, or free one room before the other loads |

Risks that stay open:

- The stand-in isn't a real laptop of 2015. Its calibration differs between two days by about a third at 1920×1080, and the margin of the cans is smaller than that.
- Slow scripts and slow graphics together.
- The cans were measured on the engine before round three of the performance work. Its new drawing order can change the ratio.
- Real posters have more detail than the 24 drawn ones, and the time to load them isn't in any number.
- The bands of lying cans have the layout of standing ones in the spike.
- The spike can only change the order of the cans at the start. A row that moves needs the order of its new place.

## 7. How to repeat the measurement

`web/spikes/cans/window.sh` has all timed comparisons in one script and needs about 12 minutes. Start the two servers as the README of the spike says, and run it in a quiet window:

```sh
../tools/heavy-run.sh --quiet-window --no-docker --name NAME -- spikes/cans/window.sh DIRECTORY
```

Repeat it when round three of the performance work is in `main`, and on a real laptop of 2015 when one is there.
