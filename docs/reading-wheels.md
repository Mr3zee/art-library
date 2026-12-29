# The reading wheels for the wishlist

Status: built. [What the build changed](#what-the-build-changed) has the differences from the first plan. It follows P-229: the book cart and the film trolley become reading wheels, after the book wheel of Ramelli (1588).

- Sections 1 and 2 are for the stakeholder, with the [questions](#7-questions-for-the-stakeholder).
- Sections 3 to 6 are for the builders.
- Build [the lift](lift.md) first.

All sizes are millimeters of the room. X goes to the right, Y goes up, and Z comes to the reader. Z = 0 is the front of the bookcase, and the wall is at Z = −262.
"Today" is commit `cc624cb2`. Angles start at the front of the wheel and go up over the top.

## 1. What the reader sees and does

### At rest

- Two large wheels stand side by side on one stand with casters. Level trays hang between them. Two whole trays stand free in front, one above the other.
- The sign "Wishlist" is a board on the still axle, between the two trays.
- At the right front, a brass box has the crank and the counter with the number of the tray. A post beside it has the scale with the pointer.

### What the reader does

| Action | What happens, step by step |
|---|---|
| Turn to the next tray (mouse wheel, finger, or a press on the crank) | The crank turns. Both wheels turn by one tray: 120 degrees in the book room, 90 in the film room. The lower tray goes up in front to the upper place, the upper tray goes over the top and down behind, and a new tray comes up from below. Each tray stays level. The pointer moves down by one step. |
| Turn back | The same motion in the other direction |
| Hold the crank | The wheels turn as long as the reader holds it, faster with a longer pull. After the reader lets go, they stop at the next whole tray, as the boards do today. |
| Turn with a finger on the trays | The trays follow the finger, and the wheels stop at a whole tray. |
| Take a thing off | The hand draws it forward off its tray, and it is in front of the wheel. The other things on the tray close up, and a gap stays at the end of the tray (P-235). The wheels stand still, also when the tray gets lighter. |
| Put a thing on | The hand holds it in front of a tray, the others make room, and the thing goes in. When the hand waits at the upper or the lower edge, the wheels turn, as the boards do today. |
| Put a thing on a full tray | In front of a full tray, nothing makes room. When the hand opens, the wheels turn until this tray and the next one are in front. The last thing of the tray crosses to the next tray, and then the new thing goes in. See [Things stay on their tray](#things-stay-on-their-tray). |
| Bring a thing that can't go there | The sign turns around its long side and shows the reason. It stays on its axle and keeps its size. |
| Open a thing | It comes to the reader as today, and goes back to its tray. |
| Get a new thing from the lift | The wheels turn until its tray is in front. Then the thing crosses the room and goes in. |

### Each case

| Case | What the reader sees |
|---|---|
| No thing, or 2 things | All trays hang there, and the first ones have the things. Everything is in the view, so the crank gives nothing: the wheels don't turn, as the lever moves nothing today. |
| A pile of up to 3 trays (books) or 4 (films) | Each tray has one load for good. |
| A long pile, for example 500 things | About 70 to 100 trays of things. Two are in front. The other loads change where nobody sees it, see [The long pile](#the-long-pile). |
| A far jump in a long pile, for example to a new thing | The wheels turn at most two full turns, and the last trays that come up are the right ones. The pointer goes along its whole way. |
| A friend's visit | The guest can turn the wheel, take a thing, and open it, as today. Each thing is on the tray where the friend has it, with the same gaps (P-243). When the friend hides the wishlist, the wheel isn't there. |
| Calm motion | The right trays are in front at once. |
| Night | The brass of the wheels and the crank catch the pale light. No new light. |
| A narrow window | The view stops at the wheel, as it stops at the cart today. |
| A browser without WebGL | No wheel. The wishlist is a list of buttons, as today. |

The order of the pile doesn't change. A tray is 186 wide, as the boards of the cart.

### Things stay on their tray

On the shelves, the books fill the boards without a gap, so one new book can move the last book of each board after it. On the wheel, a thing stays on its tray until the reader moves it
(P-235).

| Case | What happens |
|---|---|
| A thing leaves its tray | The gap stays. No thing comes from another tray. |
| The tray of the new thing has space | No other tray changes. |
| The tray is full, and the next one has space | The last thing of the tray crosses to the start of the next tray. A thick new thing can need the space of two thin ones, and then as few as possible cross. When the place is at the end of the full tray, the new thing itself goes to the next tray. |
| The next tray is full too | A new tray comes in between the two, and the last thing goes there (P-242). |
| A new thing without a place, for example from the lift | It goes to the end of the last tray, or to a new tray. |
| All things of a tray leave | The empty tray stays while a later one has things. |

**The new tray.** The wheels turn back until the later trays are behind the front ones. Nobody sees there that these trays get other places on the wheel. Then the wheels turn on, the empty
tray comes up, and the thing crosses to it. For a new tray after the first one, the empty tray before the start of the pile comes to the upper place for this moment.

**A friend's room (P-243).** The answer has the tray of each visible thing and nothing else about the trays. A thing that the friend hides leaves the same gap as a thing that the friend took
away, so the guest can't tell which one it is. "Hidden data" in `docs/federation.md` has the rule.

## 2. The mechanism and its real sizes

### What moves, and why a reader believes it

| Part | Motion | What drives it |
|---|---|---|
| Crank on the box in front of the right leg | Turns | The reader. It also turns when the mouse wheel or a finger moves the trays. |
| Wheels with brass teeth on the rim | Turn together around the axle | A small gear and a shaft from the crank |
| Trays | Go around, and stay level | Each one hangs on two pins above its load, so its weight keeps it level. |
| Pointer | Up and down on the scale | A cord on the shaft of the crank |
| Catch | Drops into the rim at each whole tray | Its spring. It gives the sound of the stop. |
| Axle, stand, casters, sign | Still | The sign turns only for a reason. |

### The sizes of the sketch don't work without a change

I calculated the way of each tray with its largest load as solid boxes.

| Finding | Sketch | Needed |
|---|---|---|
| Two trays with the largest books touch while they pass each other | Radius 192: they overlap by 0.3 | Radius 197 for 6 mm of air, 210 for 22 |
| Two trays with travel cases touch | Radius 202: they overlap by 0.5 | Radius 207 for 4 mm of air, 210 for 7 |
| The felt board behind the sign is in the way of the trays | 108 high | In the book room, a still board at the axle can be at most 92 high with radius 210 |
| The back tray hits the chair rail and the baseboard of the wall | The tray ends 2 mm in front of the wall. The rails stand out by 17 (books) and 12 (films). | The axle goes 39 (books) and 29 (films) to the front |
| The stand is too near to the crate | Its foot starts at X 1161, and the crate ends at X 1158 | The stand moves 6 to the right, to where the cart starts today |

### The sizes

| Size | Cart and trolley today | Book room | Film room |
|---|---|---|---|
| Trays | 2 boards in the view, on a long strip | 3 | 4 |
| Board of a tray | 186 × 200, 21 thick | 186 × 200, 10 thick | The same, with the groove for cans |
| Largest load | 262 and 200 high | 262: the tallest book | 200: a travel case |
| Radius of the pins | None | 210 | 218 |
| Axle | None | Y 391, Z 71 | Y 365, Z 71 |
| Outer radius of a wheel | None | 216 | 276, see [The long pile](#the-long-pile) |
| Back of a tray over its board | None | 268 | 214 |
| Top of the two front trays | Y 91 and 380; 91 and 317 | Y 80 and 444 | Y 114 and 410 |
| Front edge at rest | Z 0 | Z 276 | Z 326; the teeth of the rim Z 352 |
| Front edge while it turns | Z 0 | Z 381 | Z 389 |
| Depth from the wall, at rest | 262 | 554 | 614 |
| Highest load while it turns | Y 667 and 541 | Y 734 | Y 672 |
| Lowest tray, above the floor | 57 | 8 | 8 |
| Left end of the furniture | X 1167 and 1179 | The same | The same |

- The feet of the stand end at Z 228 with their casters, as in the sketch. The floor ends at Z 243 at the lower edge of a very wide window, so a foot further in front would be cut.
- The trays stand out over the feet. The stand is still stable, because the axle and all loads together have their middle at Z 71.
- A tray has low ends today. It gets a full back, and ends that go down to a low front, so that a book can't fall off and nobody looks through it.

### What the build changed

These sizes and forms differ from the sketch and from the first plan. The tests in `objects/wheelPlan.test.ts` and `objects/wheelSight.test.ts` hold them.

| Part | First plan | Now | Reason |
|---|---|---|---|
| Back of a tray | As wide as the tray | 5 wider at each side, and it starts at the underside of the board | The gap between a tray and its wheel showed the load of the hidden tray. |
| Board of the sign | 186 wide, with a strip of felt below it | A panel of the oak of the wheel, 202 wide, from wheel to wheel, without felt. The small label of the cart is on it, in the same size and with the same brass frame | The same gap was at both ends of the sign. |
| Thickness of the sign's board | 6 | 10 | The axle is 9 thick and goes through the board. |
| Left wheel | Panels between the spokes | The same panels. Its brass hoop is round across its width | The panels are the only way to close the view from the middle of the room. The round hoop has a bright line, also at night. |
| Radius of the pins, film room | 210 | 218 | Two trays with travel cases came nearer than 2.5 to each other. Now they keep 5. |
| Axle, film room | Y 360 | Y 365 | The larger wheel needs the same 8 of air above the floor. |
| Backs, film room | 205 | 214 | From a high camera, the reader saw the upper edge of the hidden cases. |
| Rim, film room | About 255 | 276 | With 255, a corner of the hidden load was in the view beside the wheel. |
| Teeth | On both wheels | 132 on the right wheel, and a plain brass hoop on the left one | Only the right wheel touches the small gear of the crank. |
| Crank | At the right side of the post, with an arm of 27 | In front of the right leg, on a box of dark brass. It faces the reader, and its arm is 13 long | At the side of the post it was outside of the window, because a nearer thing looks larger. In front, the reader sees its whole turn beside the small gear on the toothed rim. |
| Counter | At the upper end of the post | On the box of the crank | The edge of the window cut it. |
| Post, film room | As high as in the book room | Its upper end is at Y 213 | The large rim hides everything above that from the middle of the room. |
| Ends of a tray | As high as the back | As high as the back in their back half, and then down in a curve to 30 percent at the front, as on the desks of Ramelli. | The back hides the load of the tray behind it, so it is 6 higher than the highest book. The front half of an end hides nothing. |

One turn of the crank is one tray in both rooms. The gears that make this ratio are in the brass box behind the crank.

#### The depths of the papers and of an open thing

A tray reaches Z 276 at rest and Z 381 in a turn. In the film room, a tray reaches Z 326 at rest, and the teeth of the rim Z 352. Before the wheels, the papers and the open book were nearer to the wall than that, so a tray
would go through them. They come nearer to the reader now. Each one keeps its size in the picture, because its size follows its depth. All of them are in `web/src/world/depths.ts`.

| Thing | Z before | Z now | Reason |
|---|---|---|---|
| Veil behind an open thing | 96 | 357 | It is in front of the complete wheel at rest, also of the rims of the film room. A part in front of it would stay bright. |
| Card on the table, before it comes near | 104 | 363 | In front of the veil |
| Open book, can, and case, and the open address book | 250 | 527 | A page or a lid that turns goes behind this plane, and it stays in front of the veil and of the wheel. |
| Page, stamp, eraser, and ink pad | 258 | 535 | 8 in front of the open book, as before |
| Card of the ribbons | 263 | 540 | 13 in front of the open book, as before |
| Card of a friend, card in the pocket, and clasp | 330 | 607 | 80 in front of the open book, as before |
| Editor of a label | 150 | 373 | In front of the veil |
| Lamp's light and moon's light on the fronts, while a thing is open | As far away as always | 277 nearer to the reader | An open thing gets the same light as before the wheels. At its usual place, the light is so near that the edge of its picture crosses the thing. |
| Slip about a problem | 1,180 | 1,180 | It is in front of all things. |
| Cards of the index | 34 | 34 | They are beside the wheel and never in front of it. A card of the last drawer ends 3 beside it. |
| Label in the hand: of a shelf, or an old one from the ring | 82 | 82, and in front of the wheel 408 | It comes out to the reader beside the wheel, and then it goes in front of it, as the duster does. |
| Strip of the crate | Up to 1,180 | The same way out | It goes to the side only from Z 357 on, in front of the wheel. |

The wheels don't turn while a thing is open.

### The wider room

A thing at Z 225 looks 9 % larger than one at Z = 0, so the crank needs more width in the picture.

| | Book room | Film room |
|---|---|---|
| Width today (`createRoom`, `layOutFilmRoom`) | 1,423 | 1,447 |
| Width with the wheel | 1,505 | 1,540 |
| Because of | The crank and its post | The same, and 13 more of wall for the ring of old labels between the lever and the wheel |

The sketches said 60 to 75 more. The larger wheel and its place beside the crate make it about 82. The crank can't go behind the right wheel, because the wheel then hides it.
In this width there is space for a small crank only. A crank with an arm twice as long needs about 25 more. The box and the post have at least 4 of wall beside them in each window that shows the whole room.

What the reader gets:

| Window | Book room: scale today and then | Film room | What changes |
|---|---|---|---|
| 1150 × 650 | 0.81 → 0.76 | 0.80 → 0.75 | Everything is 5 % smaller |
| 1440 × 900 | 1.01 → 0.96 | 1.00 → 0.94 | 5 % smaller |
| 1920 × 1080 | 1.35 → 1.28 | 1.33 → 1.25 | 5 % smaller |
| 2560 × 1100 | 1.39 → 1.39 | 1.39 → 1.39 | Nothing: the height decides |
| 1000 × 600 | 0.70 → one bay at 0.76 | One bay today | The book room no longer fits as a whole |
| 1024 × 768 | 0.72 → one bay at 0.97 | 0.71 → one bay | Both rooms show one bay |
| 390 × 844 | One bay at 0.75 | One bay at 0.75 | Nothing |

The whole room needs a window of 1,049 (books) and 1,074 pixels (films), in place of 992 and 1,009. The limit comes from the smallest text on a spine (`scene.min-spine-text`).

### The lamp of the book room

- The rim of the lamp is at Y 720 (`VISIBLE_MM` 74 below the top of the room), and its shade ends at Z 84. The books on the highest tray reach Y 734 while they go over the top. They would hit the lamp.
- The lamp must go up by about 34, as in the sketch. Then 20 are free, also for a lamp that swings.
- Today the complete lamp with its fitting is just in the view: the fitting ends at Y 794, and the room is 794 high. In a window that is wider than about 1.9 times its height, 34 mm of the
  fitting are then above the edge. In a window of 16 to 9 or narrower, the wider room gives this height back, and between them a part of it.
- The film room needs no change: 672 is below 720.

### The long pile

A wheel has 3 or 4 trays, and a wishlist can have 100. P-229 leaves open how this works.

The rule of this plan: **a tray gets its next load behind the front trays, only at the instant when the wheels pass a rest position, and only where no line of sight reaches
it.** Which load it gets:

- Film room: the upper back tray has the load before the visible ones, and the lower back tray has the one after them. So both directions are ready.
- Book room: there is one back tray. It gets the load before or after the visible ones at the start of a turn, when the direction is known.

With the open spokes of the sketch, the reader can see 13 % (books) and 11 % (films) of the back loads: at the left side, between the wheel and the front trays, and through the gap
between the front trays. A change there would pop. These parts close the view:

| Part | What it closes |
|---|---|
| Thin panels between the spokes of the left wheel | The view from the left |
| A full back on each tray, up to 268 high | The view through and over the front trays |
| The board of the sign on the axle: 202 wide and 86 high | The gap between the front trays |
| A larger rim in the film room (276) | The corners above and below the wheel |

With all four, no line of sight is left. `objects/wheelSight.test.ts` checks it for ten sizes of the window and all places of the camera.

## 3. What changes in the product

### The largest change: a tray has a depth

Today all things of the wishlist are on the plane Z = 0, and a scroll adds one number to Y. On a wheel, each tray has its own Y and Z, and both change in a turn. The front of the upper tray is 276 in front
of the plane where the hand holds a thing today.

| File in `web/src/world` | Change |
|---|---|
| `books/Boards.ts` | `floorOf` gives a height. It must give a place: height and depth. `openings.cart`, `rangeAt`, and `viewOf` ask the wheel which trays are in front. |
| `books/Actor.ts` | The poses on a board, `laneZ`, the legs `lane`, `across`, and `in`, `travelWith`, and the hand use the depth of the board. |
| `books/ItemField.ts`, `books/shuffle.ts` | The lanes in front of the wheel start at its front edge (`FRONT_MM` is 27 in front of the bookcase, `BEFORE_CRATE_MM` is 86). The way from the bookcase to the wheel goes to the front first, and then to the right. |
| `books/PulledBook.ts`, `films/OpenCan.ts`, `films/OpenCase.ts` | The way out of a tray and back starts at its depth. |
| `PointerControl.ts` | `areaAt`, the edges, and the point under the pointer use the plane of the tray. |
| `Engine.ts` | `show`, `applyScroll`, `limitTravels`, `gapSpot`, and `isFreeAt` |
| `StandingRoom.ts` | The trays are one instanced mesh. `addSpares`, `VisibleRows`, and the cutting range aren't used for the wishlist any more. |
| `Travel.ts` | Stays the owner of the position, in trays. It gets the largest number of turns for a far jump. |
| `spineProbe.ts`, `testHook.ts`, `collisions.ts` | The places of the trays |

### New modules

| Module | Content |
|---|---|
| `books/newTray.ts` | Finds the new tray and the things that cross in a change of the library |
| `objects/wheelPlan.ts` | Pure functions: the place of each tray for a position, the load of each tray, the width that the room needs |
| `objects/wheelForm.ts` | The geometries: wheels, trays, stand, crank. Each room gives its profile and materials. |
| `objects/WheelObject.ts` | The turning parts, the crank, the pointer, the counter, and the sounds. It takes the place of the lever of the cart. |

### Other changed files

| File | Change |
|---|---|
| `room.ts`, `rooms/films/layout.ts` | `cart` gets the axle and the radius. New widths, the crank's place, and the lamp's height |
| `rooms/RoomDescription.ts` | The builder `cart` gives the still parts, and `cartBoards` gives one tray |
| `rooms/books/furniture.ts`, `rooms/films/furniture.ts` | The stands |
| `rooms/books/bookRoom.ts`, `rooms/films/filmRoom.ts` | The object of the crank, and the names of the things that a guest can use |
| `objects/PaperSigns.ts` | The sign hangs on the axle. It no longer comes near and grows 1.9 times (`NEAR.scale`). The reason is on a larger board and is readable where it is. |
| `objects/LampObject.ts`, `objects/beams.ts` | The higher lamp. The light depends on the width of the room and on the lamp's height, so look at it by day and at night. |
| `framing.ts` | No change in the code, but new numbers in `framing.test.ts`: 1000 × 600 shows one bay |

### What goes away

- `buildCart`, `buildCartBoards`, `CART_POST_MM`, and `wheelsOf` in `objects/furniture.ts`. The casters move to the stand.
- `buildTrolley`, and `buildTrolleyBoards` with its strip of boards, in `rooms/films/furniture.ts`. The groove stays.
- `planCart` and `CartPlan` in `objects/plans.ts`.
- `cartLever` in `objects/LeverObject.ts` and the small form (`isSmall`) in `rooms/films/lever.ts`. The large levers of the shelves stay.
- The cutting of the wishlist at the edges of its frame: `uRange` and `uClip` for the cart.

### Data and texts

- **The number of the tray:** the server stores it for each item of the wishlist (`item.tray`), because the layout can't compute the gaps. The server doesn't know how wide a thing is. So the client
  decides the tray and sends it with the place (`ItemTarget.tray`: the number, a new tray, and the items that cross), and the server checks it. An answer has the numbers beside the IDs
  (`Library.cartTrays`), because a new tray changes many of them. `WishlistTrays.kt` in `shared/client` has the rules of the client, and `Libraries.traysAt` the ones of the server.
- **Kotlin:** `BookcaseShape.cartBoardMm` stays 186. The names `ItemPlace.Cart` and `cart` stay in the code and in the
  contracts. A long case still folds to 109 (P-206).
- **Texts:** only with a new name, see [question 5](#7-questions-for-the-stakeholder). They are in `shared/messages/en-US.json` (`shelf.cart.spoken`, `catalog.to-cart`, `catalog.added.cart.spoken`,
  `catalog.list.added.cart.spoken`, `crate.book.from-cart.spoken`, `crate.strip.put-back.cart`, `crate.back.cart.spoken`, `films.to-cart`, `films.added.cart.spoken`, `film.cart.spoken`,
  `client.catalog.on-cart.*`), `client.refusal.*`, and in `LeverObject.ts` ("Lever of the cart").
- **Documents:** `docs/architecture.md`, `docs/media-rooms.md`, `docs/visual-audit.md`. For the coordinator: the rows "Wishlist" and "Reason for a refused drop" in `docs/product.md`.
- **Site:** `use/room.md` ("The wishlist cart", "The sign on the cart", and the lever of the cart), `use/index.md`, `use/add-books.md`, `use/questions.md`, `use/keyboard.md`, `use/shelves.md`, `use/friends.md`,
  and `index.md`, with new pictures `room.webp` and `cart.webp`.

## 4. Times and turns

- One step uses `motion.shelf` (620 ms), as today.
- A tray moves on a circle. So the position of `Travel` is a number of trays, and the angle follows from it. A finger moves the lower tray to the upper place with a way of 364 (books) or 297 (films).
- Today a far jump also takes about one `motion.shelf`, for any number of boards. 80 trays in this time are 27 full turns, which no eye can follow and no wheel can do. So a far jump has at most two turns: 6 trays
  of books or 8 of films. It takes longer than one step. The builder chooses the time from strips of pictures.
- The first trays that leave are the real ones, and the last trays that come are the real ones. Between them, the loads are from the way.

## 5. Costs against the limits

Counted with the builders of the code, in Node: the cart of today has 25,816 triangles (brass 17,224, rubber 8,064, wood 528) and 392 for two boards. Most of them are in the casters. The rest are estimates.

| Draw calls at rest | Today | With a wheel |
|---|---|---|
| Still parts: wood, brass, rubber | 3 | 3 |
| Turning wheels: wood, brass | 0 | 2 |
| Boards or trays: wood, brass edge | 1 | 2 |
| Lever or crank | 8: plate, wheel, gear, arm, grip, chain, pointer, number | 4: crank, grip, pointer, number |
| Sign | As today | As today |
| Sum of the changed parts | 12 | 11 |

The trolley has one more part today, the orange grip of its bow. It can become the grip of the crank.

| Limit | Today | Wheel | With the lift and the wheel |
|---|---|---|---|
| Book room at rest: below 150 | 144 | −1 | About 146 |
| Film room at rest: at most 160 | 155 (D-F3-5) | −1 | About 157 |
| Draw calls in a motion: 210 and 215 | Not found | About even. The wheels are drawn again in each shadow picture. | Measure |
| Triangles: 860,000 and 900,000 | Not found | 0 to +6,000 in each picture, so up to +18,000 in the lamp's frame | Measure |
| Shaders: 40 of 40 | 40 | 0. The trays use a wood that is already instanced. Check this in the film room. | 40 |
| Upload in one frame: 750,000 bytes | Not found | The matrices of the visible and the hidden loads, in each frame of a turn. An array for 1,024 things has 65,536 bytes in each part of an item. | Measure the turn. If it is too much, send only the changed range. |
| Pictures of texts | 70 MB | One or two more trays than the reader sees, as today | No change |
| Scripts | `things` 271.7 kB, `World` 393.9 kB (limits) | About +10 kB, −8 kB for the cart, the trolley, and the small levers | Raise a limit to 2 % above the measured size |

Where the room comes from:

- The small lever has 8 parts that move apart. The crank has 2, and its plate is a part of the stand.
- Casters with fewer parts of a circle pay for the wheels. They are 25 in diameter, so about 19 pixels.
- A hidden load isn't drawn at rest. The tray keeps its full back, so its shadow on the wall doesn't change.

A frame of a turn moves large things in front of the wall. It changes about the right quarter of the picture, which is more than a scroll of the cart does. This matters for a slow graphics card. Measure it with
`pnpm frames` before the review of step 2.

## 6. Steps

### Step 1: Each board has a height and a depth

The room looks and works as before: all depths are 0. `Boards`, `Actor`, `ItemField`, the open things, and `PointerControl` take the place of a board from one function. The later steps give this function, and nothing of
it is thrown away.

- **Tests:** unit tests of the new function, with boards at depths that are not 0. All browser specs that move a thing, in three engines, without a change: `move`, `inputs`, `papers`, `crateUse`, `flights`, `collisions`, `positions`.
- **Catalog:** no change.

### Step 2: The wheel of the book room

The wheel, the crank, the pointer, the sign, the long pile, the far jump, the wider room, the lamp, the ways to and from the crate, the lift, and the shelves, a friend's visit, and calm motion. The cart goes away.

- **Unit tests, `wheelPlan.test.ts`:**
  - No two trays with their largest loads come nearer than 5 mm in a full turn, and no tray touches the wall, the rails, the floor, the sign, or the lamp.
  - No line from the eye reaches a load at the instant when it changes. The test uses each stop of the camera and windows from 390 × 844 to 3440 × 1440.
  - Each board of the pile is in front at its position, for 0, 1, 2, 3, 4, and 100 boards, in both directions, and after a turn that changes its direction in the middle.
  - `framing.test.ts` with the new width.
- **Browser, three engines:** `places`, `inputs`, `move`, `crateUse`, `crate`, `flights`, `visit`, `legible`, `lamp`, `spines`, `papers`, `objects`. A new spec `wheel`: 2 things, 500 things, a far jump, a finger that stops between two trays, a thing at
  the edge, and a refused thing.
- **Collisions:** a full turn with the largest books; a book on its way to a tray; the hand beside the wheel; the crate with books that go out to the front; the duster and the label ring behind it.
- **Budgets:** `places`, `budgets` with a turn and a far jump, and the lamp.
- **Catalog:** the elements of the cart and of its lever left the catalog on 28 December, and the wheel brings its own. `books-wheel` has the states "Empty", "With two books", "Full", and "With the largest books", and the motions "One tray further", "One tray back", "The crank is held", "A far jump",
  "A book waits at the edge", "A book gets another place", "A book goes to a shelf", and "A new book comes". `books-wheel-crank` is the crank. `books-cart-sign` gets its new form, and `books-lamp` new pictures.

### Step 3: The wheel of the film room

The same with 4 trays, the groove, the walnut, brass, and orange of the room, and folded cases. The trolley goes away, with the rest of the code in [What goes away](#what-goes-away).

- **Tests:** as in step 2, with cans and cases of 200. `filmRoom`, `films`, `series`, `openSeries`, `filmCard`, and `filmCatalog` in three engines. The room at rest has at most 160 draw calls.
- **Catalog:** `films-wheel`, `films-wheel-crank`, `films-wheel-sign`, and new pictures of `case-folded`.

Each step also updates the documents and the pages of the site, and the rows of `docs/visual-audit.md`.

## 7. Questions for the stakeholder

Answered on 2026-12-27 (P-234): questions 1, 2, 4 and 5 are A, and question 3 is A by the coordinator.

**1. How does a wheel with 3 or 4 trays hold a long pile?** The order of the pile, the pointer, and the counter stay as today in all options.

| Option | What it costs |
|---|---|
| A (recommended). A tray gets its next load behind the front trays, where nobody can see it. The left wheel then has thin wooden panels between its spokes, and each tray has a full back. | The wheel is less open than in the sketch. The trick is never seen, but it is a trick. |
| B. The same, with open spokes as in the sketch. | At the left edge, a part of the back tray is in the view. The reader can see books change there, at each step of a long pile. |
| C. Two endless chains in place of the wheels' rims: the trays go down behind through the floor and come up in front of it, and every tray of the pile is real. | Two smaller wheels at the top (radius about 115), two openings in the floor, and no casters. It is a different picture from the one you chose, so it needs a new sketch. It needs about 110 less depth. |

**2. The room gets about 82 mm wider. What happens in a window that is too small for it?**

| Option | What it costs |
|---|---|
| A (recommended). Everything is 5 % smaller in usual windows. The whole room needs a window of about 1,050 to 1,070 pixels. A smaller window shows one bay at a time, as a phone does today. | Windows between about 1,000 and 1,066 pixels change from the whole room to one bay. |
| B. The same, but the whole room stays down to today's window size. | The smallest text on a spine goes from 4.6 to 4.35 pixels. |
| C. The space between the bookcase and the wheel gets smaller. | The crate is 180 wide in a space of 200, so it would hold fewer things. This is against P-124. |

**3. The lamp of the book room hangs where the highest books pass.**

| Option | What it costs |
|---|---|
| A (recommended). It hangs 34 mm higher. | In a very wide window, the top of its fitting is above the edge of the picture. The light on the shelves changes a little. |
| B. It hangs over the space between the bookcase and the wheel, at today's height. | The light changes more: the wheel is no longer below the lamp. The duster and the bell are then behind the lamp. |
| C. The room gets 34 mm higher. | Everything is another 4 % smaller in a very wide window. |

**4. What does a far jump look like, for example to a new book at the end of 500?**

| Option | What it costs |
|---|---|
| A (recommended). At most two full turns. The pointer goes the whole way, and the last trays are the right ones. | The reader doesn't see each tray of the way. |
| B. Each tray comes by. | At 6 trays in a second, 80 trays need 13 seconds. |

**5. What stays from the approved cart and trolley?**

| Option | What it costs |
|---|---|
| A (recommended). The woods, the brass, the casters, the words on the signs, the orange grip, and the film room's own look stay. The small levers become cranks. The sign moves from the top to the axle. The texts say "wishlist wheel" in both rooms. | New texts in about 12 places, and in the site. |
| B. The same, but the texts keep "wishlist cart" and "wishlist trolley". | The words don't match the thing. |
| C. The levers stay, beside the wheels. | A lever doesn't explain a wheel, and P-229 names a crank. 4 more draw calls. |

## 8. Risks, and what this plan couldn't find out

| Point | What to do |
|---|---|
| The trays stand up to 319 in front of the bookcase, and all ways of things use fixed depths today | Step 1 alone, with all specs of motions, before anything is built on it |
| The hand must hold a thing in front of the wheel, so it looks up to 15 % larger there than over the shelves | This is perspective and not a change of size. Look at it in strips. |
| A way from the shelves to the wheel is longer and comes nearer to the reader | The ways that wait for each other (`lanes`) need new tests with several things. |
| The upper tray covers more of the wall, and the wheel's shadow falls on the wall and the crate | Look by day and at night. The label ring, the bell, and the phone must stay free from each stop of the camera. |
| The change of a load can show in its shadow, even when the load is hidden | The full back and ends of a tray must throw its whole shadow. Compare two pictures before and after a change. |
| No document has the triangles, the draw calls, and the bytes of the frames with motion today | Run `budgets.spec.ts` with `BUDGET_LOG=1` before step 2. |
| The trolley wasn't counted, because its builder needs the paints of the room | Count it in the same run. |
| No limit of the size of a wishlist was found | The plan works for any length. 500 things are the test. |
| The sizes here are from a calculation with boxes. Nobody has seen them in the room. | The visual check of P-181 after the first complete turn, before the film room starts |
| Wheels of this size on casters of 25 look top-heavy | Judge it near. A wider foot can only go to the back, because the floor ends at Z 243 in the view. |
| Option C of question 1 is only a calculation: two wheels of 115, 280 between two trays, and a highest load at about Y 717 | Draw a sketch before a decision for it. |
