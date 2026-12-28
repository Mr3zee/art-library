# The lift for new things

Status: all three steps are built. The plan follows P-221 and P-228: a new book, can, or case comes into the room at its full size, through a lift in a low
counter of the card catalog.

- Sections 1 and 2 are for the stakeholder, with the [questions](#7-questions-for-the-stakeholder).
- Sections 3 to 6 are for the builders.
- The plan for the wishlist is [Reading wheels](reading-wheels.md). Build the lift first, see [section 6](#6-steps).

All sizes are millimeters of the room. X goes to the right, Y goes up, and Z comes to the reader. Z = 0 is the front of the bookcase. "Today" is commit `cc624cb2`.

## 1. What the reader sees and does

### One new thing

1. The reader fills the index card and presses "On the wishlist wheel", "On the wishlist trolley", or the name of a shelf, as today.
2. The card goes down into its drawer, and the drawer slides shut. Today the drawer stays open, because the thing comes out of it.
3. In a narrow window, the view moves to the lift. In a wide window, the lift is always in the view.
4. The crank on the front of the counter turns. The two flaps in the top swing up, one to the left and one to the right.
5. The thing comes up out of the opening on a felt platform, at its full size. It stops when the felt is level with the top of the counter.
6. The thing goes up over the flaps, to the front, across the room, and into its place. This part is the way of today.
7. When the thing is clear of the flaps, the empty platform goes down, the crank turns back, and the flaps close.

### Each case

| Case | Book room | Film room |
|---|---|---|
| One thing | As above. The book stands with its cover to the reader. | As above. A can or a case stands as on a shelf, with its rim or its spine to the reader. |
| Several in a row | The flaps stay open. The platform goes down and up for each book. The next book comes up when the one before it is clear. | The same. Films have no list, but a second card can be ready before the first film is at its place. |
| To the wishlist | The book passes in front of the crate to the wheel. | The same, to the trolley or the wheel. |
| To a shelf | The boards travel to the place first, as today. The book waits on the platform or in front of the shelves. | The same. |
| To the crate | This way doesn't exist. The card offers only the wishlist and the shelves. A thing comes to the crate from the hand. | The same. |
| A correction of a record | The lift doesn't move. The open book goes back to its place, its card comes out of a drawer, and after "Write it down" the room shows the book (P-188). | The same, with the card in the orange drawer. |
| A series with a long case | Not in this room. | The case comes up in the form that its place needs: folded to 109 wide for the wishlist (P-206), at its full width for a shelf. It doesn't fold or unfold on the way. |
| A series with more than 20 seasons | Not in this room. | It has two cases for a shelf. They come up one after the other, in their order. |
| The first thing of an empty library | It comes up with the lift, as each later one. | The same. |
| A series with more than 20 seasons, to a shelf | Not in this room. | A case holds at most 20 cans (`SeriesCase.MAX_CANS`). Each case comes up alone, one after the other, as in a list. |
| The server is slow | The card waits in the shut drawer, and the flaps stay shut until the thing is there. After a failure, the drawer opens again and the card comes back, as today. | The same, with the slip of paper. |
| The reader looks at other shelves during a list | The lift goes on. A thing for a board that isn't in the view goes there as today. | No list. |
| A friend's room | The counter is there, shut. Its crank doesn't move. The drawers have no letters. | The same. |
| Calm motion | The thing is at its place at once. The flaps stay shut. | The same. |
| A browser without WebGL | No lift. The drawers are buttons, as today. | The same. |
| Night | The opening is dark. The brass edges and the crank catch the pale light. No new light. | The same. |

### What the reader can press

- Nothing new, with the recommended answer to [question 3](#7-questions-for-the-stakeholder). The crank turns by itself, as the arm of a lever tilts when the mouse
  wheel moves the shelves.
- The counter covers no text and no control. Two drawers of the book room are gone, and the other six do what all eight do today (P-096).

## 2. The mechanism and its real sizes

### What moves, and what a reader believes

| Part | Motion | What drives it | Seen from the fixed view |
|---|---|---|---|
| Crank with a wooden grip | Turns to open, turns back to shut, and turns with the platform | The reader's order. The hand isn't shown, as with the levers. | Always |
| Two oak flaps with brass on their free edge | Swing up from flat until they lean 12 degrees to the outside, on hinges at the left and the right end of the opening | A cord from the winch | Always |
| Oak platform with a dark felt, a brass edge, and a low oak rail at its back | Up and down | Two cords over the winch | Only near the top |
| Two cords at the back wall of the shaft | Run with the platform | The winch | The first 10 mm |
| Counterweight | Down when the platform goes up | Gravity | Never, see below |

The eye is almost level with the counter: it is at Y = 397, and 2,836 in front of the bookcase. So it looks only 10 mm (books) and 12 mm (films) into the
opening. Three results:

- The thing really is hidden by the front of the counter and by the floor. No shader has to cut it.
- The walls of the shaft need only a dark lining.
- **Nobody can see the counterweight or most of the cords.** The sketch shows them only as an X-ray picture. [Question 4](#7-questions-for-the-stakeholder) asks about this.

A thing that stands alone must not look as if it could fall:

- A book of 6 mm can't stand on its edge. So the platform has an oak rail with a felt face, 18 high, and the foot of the book stands against it. A higher rest would pull the eye from the book. The opening is 88 deep and the thickest
  book is 80, so 8 mm are left for the rail and the air.
- A can would roll. So the platform of the film room has the groove of the shelf boards (`GROOVE` in `rooms/films/furniture.ts`).

### The book room

| Size | Today, in the code | With the lift |
|---|---|---|
| Base of the bookcase | Y 34 to 88 (`size.floor` 34, `size.base` 54), X 18 to 967 | The same |
| Drawers | 8, each 107 × 29, at Y 49; X 41, 152, 263, 374, 504, 615, 726, 837 | The first 6 |
| Way of a drawer | 86 to the front (`OPEN_MM`) | The same |
| Counter | None | X 730 to 954, Z 0 to 121, Y 34 to 85.6. The pins of its hinges end at Y 88, because books and labels on their way to a lower board pass above that. |
| Top board of the counter | None | X 727 to 957, Z 0 to 124 |
| Opening | None | 204 × 88: X 738 to 942, Z 22 to 110. It starts in front of the knobs of the doors, which reach Z 20.4. |
| Each flap | None | 102 × 88. Open, it ends at Y 195. |
| Largest book | 262 high (`tallestBookMm`), 183 deep (`DEEPEST_BOOK_MM`), 80 thick (`THICKNESS_MM`) | It fits with its cover to the reader: 183 in 204, and 80 in 88. |
| Way of the platform | None | 282: from Y −196.4 to Y 85.6. The shaft ends about 230 below the floor. |
| Crank | None | On the front, at the right end, with a radius of 13 |

**The sketch needs one correction.** It has the counter at X 717. The sixth drawer ends at X 722, so it would slide out into the counter. The table moves the
counter 13 to the right. Then 5 mm are free beside the drawer and 21 mm beside the crate, which starts at X 978.

The letters come from `rangeOf` in `drawerLetters.ts`. With 6 drawers it gives **A–D, E–H, I–M, N–Q, R–U, V–Z** without a change.

A book rides exactly square to the reader. Today a book in the hand of the catalog is turned by 80 degrees (`CARRY_YAW`). With this turn, the thickest book needs
111 mm of depth, and the opening has 88. So it turns the last 10 degrees over the flaps, not in the opening.

### The film room

| Size | Today, in the code | With the lift |
|---|---|---|
| Cabinet's base | Y 88 to 214, on legs of 54 (`LEG_MM`) | The left half stays |
| Drawers | 8 in two rows below the left bay, each 107 × 46, up to X 481 | The same. The last one stays orange. |
| Right half of the base | A front of slats, X 504 to 944. It is only decoration and doesn't open. | The same slats, on the front of the counter |
| Counter | None | X 497 to 951, Z 0 to 212 with the edge of its top, Y 34 to 211.6, on the floor without legs |
| Opening | None | 412 × 192: X 505 to 917, Z 10 to 202. The flat pulls of the doors reach Z 9.93. |
| Each flap | None | 206 × 192. Open, it leans 4 degrees to the outside, because the lever of the shelves is near. |
| Can | 184 in diameter, 30 to 40 thick | It fits: 184 in 192 |
| Travel case | 200 high, 186 deep, 12 + 19.4 for each can: 109 with 5 cans, 400 with 20 | It fits: 400 in 412 |
| Way of the platform | None | 220: up to Y 211.6 |
| Crank | None | At X 934, Y 160, with a radius of 19. It reaches 17.7 to the front. |

- The counter is 16 beside the last drawer, so an open drawer is free.
- The right leg of the cabinet is behind the counter. It stays, because a narrow window can look at the counter from the right.
- An upright flap stands in front of the lower row of cans. From the middle of the room, it covers about 16 mm at each end of the opening, for the time of the motion.

**The floor in front of the counter.** In a window whose size comes from its height, the floor ends at Z = 243 at the lower edge. The visible strip in front of a
thing is:

| Depth of the counter | Visible floor |
|---|---|
| 0 (the bookcase) | 34 mm |
| 124 (book room) | 17 mm |
| 133 (option B of question 2) | 16 mm |
| 215 (film room) | 4 mm |

In a window of 1150 × 650, the width decides, and 9 mm more of the floor are in the view: about 13 mm in front of the film counter. With the wider room of the reading wheels it is about 29 mm.

### What the new counter is in the way of

P-089 says that no solid thing passes through another one. These ways cross the space of the counter today:

| Way | Problem | Answer |
|---|---|---|
| A thing in the hand | `carry` in `ItemField.ts` lets it go down to 8 mm above the floor, right in front of the base. In the film room, the counter is there up to Y 214 and Z 212. | A thing in the hand comes out in front of the counter. While its back is still behind the front of the counter, the hand doesn't go down onto the counter or into its side. The thing passes in front of the counter, not over it. |
| From the crate to a shelf, and back, in the film room | The rim of the crate is at Y 126 and the counter's top is at Y 214. A straight way cuts the corner of the counter. | The thing goes straight up over the crate to the height of the shelf first, and then to the left. In the book room, the rim is higher than the counter, so the way stays. |
| From the crate to the reader, and back, in the film room | The same corner. | The thing comes straight up out of the crate to 3 mm above the counter, and then goes to the reader. It waits while the flaps are open. |
| From the lowest board of the trolley to the reader, and back | The board is lower than the counter's top. A straight way cuts the corner of the counter by up to 23 mm. | The can or the case goes up first, and to the left when it is 3 mm above the counter (`asideAt` in `ItemField.ts`). In the book room, a book from the lowest tray of the wheel comes out in front of the counter, so its straight way is free. |
| The open case of a long series | Its lid hangs in front of the counter, and the grip of the crank was 8 to 12 mm in it. | The lid is flatter there. Its front and the strip keep their places, so the reader sees no difference. |
| Any thing that passes the lift while it works | The flaps and a thing on the platform are up to Z 110 or Z 202. | The lift has a region, as a drawer has today (`drawerRegion`). The flaps open only when the region is free, and other ways wait. For the hand, the counter is as high as its open flaps. |
| Doors in front of free space of a bay | They turn on hinges at the front of the bay, over the counter. | The flaps wait for `areDoorsStill`, and a door waits for shut flaps. |
| The duster, and the label of a shelf in the hand | They move in front of the lower row. | They wait for shut flaps, and the lift waits for them. |
| An open drawer | It is beside the counter in both rooms. | Free, see the sizes. |
| The index card near the reader | It can cover the lift. | It goes into its drawer first (`isCardThere`), as today. |

## 3. What changes in the product

### New modules in `web/src/world`

| Module | Content |
|---|---|
| `objects/liftPlan.ts` | The places of the counter, the opening, the flaps, the platform, and the shaft from a `Room`. The order of the motion as a pure function of time. |
| `objects/liftForm.ts` | The geometries: flaps, crank, platform. Each room gives its materials and its profile. |
| `objects/LiftObject.ts` | The body: flaps, crank, platform, cords, and the sounds. A role `lift` in `objects/roles.ts`. |

### Changed modules

| File | Change |
|---|---|
| `room.ts`, `objects/plans.ts` | `Room` gets `lift`. `drawersOf` leaves out the drawers where the counter stands. |
| `rooms/films/layout.ts` | The place of the film room's counter |
| `objects/furniture.ts` | `buildCase` gets the counter and no holes for two drawers. `buildRoom` cuts one more hole into the floor with `layBoard`, and `buildFootShades` gets the counter's shadow. |
| `rooms/films/furniture.ts` | `buildCabinet`: the slats and the handle move to the front of the counter. |
| `rooms/books/bookRoom.ts`, `rooms/films/filmRoom.ts`, `rooms/films/things.ts` | The object `lift`, its fixing (`cabinet`), and its form |
| `books/Actor.ts` | The way out of the lift, see below |
| `books/ItemField.ts` | `takeOut`, `release`, `isDrawerOpen`, `leaveDrawer`, `hasBooksInDrawer`, `expectList`, and `expectBook` ask the lift. `carry` keeps the hand above the counter. |
| `Engine.ts` | `expectBook` and `expectList` lose the drawer. `revealDrawer` stays for the card, and the lift gets its own move of the camera. |
| `useCatalog.ts` | The drawer shuts after the card. `isInUse`, `listDrawer`, and `openDrawers` no longer hold a drawer open for a thing. |
| `papers/standIn.ts` | The stand-in card no longer waits for a book in the drawer |
| `collisions.ts`, `testHook.ts`, `StandingRoom.ts` | The counter, the flaps, and the platform are solid things with names. |
| `design/schema.ts`, `design/warm-study.design.json` | The time of the flaps and of the platform |
| `sound/recipes.ts` | A ratchet for the crank and a soft stop on felt. Try the sounds `ratchet` and `stop` of the shelves first. |

### What goes away

| Name | Where |
|---|---|
| `DRAWER_SIZE`, `sizeIn`, `inDrawer`, `overDrawer`, `beforeDrawer`, `OUT_OF_DRAWER.rise`, `DrawerSpace`, `isInDrawer`, `drawerRegion` | `books/Actor.ts`. The legs `forth`, `across`, and `in` stay and start over the lift. |
| `uDrawer` and the number `DRAWER` in `traits.w` | `materials/bookMaterial.ts`, `materials/itemMaterials.ts`, `books/ItemInstances.ts`. The counter hides the thing, so nothing is cut. This changes a shader and adds none. |
| `spaceOf`, `isOut`, `restOf` for new things | `objects/CatalogDrawers.ts`. The cards still use the place and the opening of a drawer. |
| Two drawers | The book room |

`Actor.pose.size` loses its only use for new things. Check whether another motion still uses it, and remove it if not.

### Data and texts

- **Kotlin:** no change. The catalog's view models say when a thing is placed, and the way of the thing is the room's.
- **`shared/messages/en-US.json`:** no new text is necessary. `catalog.drawer.spoken` counts the drawers by their number and stays right.
- **Documents:** `docs/architecture.md` (the drawers, the ways of a book, the shader), `docs/media-rooms.md` (the base of the film cabinet). For the coordinator:
  "Add a book" in `docs/product.md` says that the book comes out of the drawer.
- **Site:** `site/content/use/add-books.md` ("The book comes out of the drawer and goes to its place") and `site/content/use/room.md` ("The eight small drawers"), with
  new pictures `card-catalog.webp` and `room.webp`. The lift needs a section with the mark `{objects: ...}`.

## 4. Times

The way of today is `motion.emerge`, 2,100 ms: 20 % up, 18 % to the front, 38 % across, 24 % in. The proposal starts with tokens that exist. Judge the
result by strips of pictures.

| Part | Proposal | From |
|---|---|---|
| Flaps open, flaps shut | 500 ms each | `motion.door-fast` |
| Platform up, platform down | 600 ms each | `motion.travel` |
| To the front, across, and in | 1,680 ms | `motion.emerge` without its first part |

- One thing needs about 2.8 s in place of 2.1 s. The flaps shut while the thing is on its way across, so nothing waits for them.
- In a list, the platform goes down while the last book crosses the room. So the next book comes after about 1.6 s, which is inside the 2.1 s for each book that
  `flights.spec.ts` and `catalog.spec.ts` allow.
- `speedFor` plays the same motions faster when many books wait (P-103). It applies to the platform too.

## 5. Costs against the limits

Counted with the builders of the code, in Node: a drawer of the book room has 1,692 triangles (wood 224, brass 968, paper 500), and its base and frame have 4,984.
Both rooms are measured with `pnpm test:budgets` in WebKit, with 2,000 books or films. `lift.spec.ts` measures the frames in which the lift itself moves.

| Limit | Before the lift | The lift | Measured with the lift |
|---|---|---|---|
| Book room at rest: below 150 draw calls | 145 | +3: the wood and the brass of the shut lift, and the shadow of the crank. The column is joined with the bookcase. | 145 |
| Film room at rest: at most 160 draw calls | 156 | +3. The joins below give back more. | 154 |
| Draw calls in a motion: 210 and 215 | Books 202, films 210. All when the lamp goes on or off. | +5 in each room | Books 199, films 208 |
| Triangles, book room: 860,000 | 795,361 when the lamp goes on or off | The lift and its counter are there, and two drawers are gone | 788,281 |
| Triangles, film room: 800,000 | 786,371 when the lamp goes on or off | The counter and the moving parts. The moving parts and the joined brass have plain shadows. | 779,895 |
| Shaders: 40 of 40 | 40 | 0. Use wood, brass, and felt materials that the room has, in the same form (plain or instanced). | 40 |
| Buffers in one frame: 750,000 bytes | 728,976 (a label in the hand) | Matrices of the flaps, the crank, and the platform: below 1,000 bytes | With a new thing on its way: books 148,676, films 288,664. One more board on the trolley needs 2.3 MB, see D-LIFT-1 in [Technical debt](tech-debt.md). |
| Scripts | The limits before the lift: `things` 305.1 kB, `parts` 180.6 kB, `bookRoom` 51 kB | Measured with the lift of the book room: `things` 308.0 kB, `parts` 181.0 kB, `bookRoom` 52.9 kB. With the one of the film room: `filmRoom` 142.2 kB, before 141 at most | The limits are 2 % above the measured sizes: 338.1, 194.8, 54.7, and 145 kB. The first three also have the reading wheel of the book room |

How to stay in the limits:

- The counter is a part of the geometry of the cabinet, so it costs no draw call.
- In the film room, the wood of the cabinet, of the half column, and of the projector is one piece. The brass of the cabinet and of the projector is another one.
- The film of a lever and the pictures on it are one piece, which gives back two draw calls. Only the film throws a shadow (`castFrom`).
- While the lift is shut, its flaps and its crank are one piece for each material. While it moves, each flap has its own two meshes, because the film room has no instanced wood.
- The platform, its cords, and the dark opening are drawn only while the flaps are open.
- The reading wheels give back more calls than the lift needs, see [their costs](reading-wheels.md#5-costs-against-the-limits).

## 6. Steps

Build the lift before the wheels. It is smaller, it doesn't change the width of the room, and the wheels then use its rule for things that stand far in front of the
furniture.

### Step 1: The lift of the book room

Everything of sections 1 to 4 for books: the counter, six drawers, the flaps, the crank, the platform, the shaft, one book, a list, the hand over the counter, a friend's
room, calm motion, and the narrow window. The film room keeps its way until step 2, with no change. No new code is thrown away: `LiftObject` and the plan take their
sizes from the room.

- **Unit tests:** `liftPlan.test.ts` (the opening holds the largest book with its back rest; nothing touches an open drawer or the crate; the flaps are upright before the
  thing passes), `drawerLetters.test.ts` with 6 drawers.
- **Browser, three engines:** `flights`, `catalog`, `crateUse`, `visit`, and `objects`. A new spec `lift` for one book, a list, calm motion, and a narrow window. In each
  frame, the size of the book is 1 and no part of it is cut.
- **Collisions:** `collisions` with the lift, and new cases: a book in the hand over the counter; a sixth drawer that opens beside it; a door of a bay during a rise.
- **Budgets:** `places` (below 150 at rest) and `budgets` with the motions "a new book" and "the lamp".
- **Catalog:** an element `books-lift` with the states "Shut", "Open and empty", "With the largest book", and "With the thinnest book", and the motions "A new book comes up", "Three
  books come up", and "It shuts". All start with the pointer. `books-drawers` and `books-wheel` have a motion with a drawer that changes: "A new book comes from the
  drawer".

### Step 2: The lift of the film room

The counter with the slats, the flaps, cans, cases, and folded cases, and the way over the counter from and to the crate. The parts in
[What goes away](#what-goes-away) stay for the lists of the book room, until the porter's trolley of P-239 is built.

- **Unit tests:** the plan with the longest case of 20 cans and a can of 30.
- **Browser, three engines:** `filmCatalog`, `series`, `films`, `crateUse` in the film room, `lift` for films.
- **Collisions:** a can and a long case from the crate to the lowest shelf and back; a thing in the hand in front of the counter; the orange drawer beside it.
- **Budgets:** `filmRoom` (at most 160 at rest) and the frames of the lamp.
- **Catalog:** an element `films-lift` with a can, a case of one season, the longest case, and a folded case. New pictures of `films-cabinet`.

### Step 3: Things that another device added

These things come through the lift in both rooms (option A of [question 5](#7-questions-for-the-stakeholder)).

| What the room finds in its library | How it comes |
|---|---|
| Up to 3 new things in one change (`MOST_WITH_LIFT` in `ItemField.ts`) | With the lift, one after the other. The shelves go to the place of each one. |
| More than 3 new things in one change | From the front into their places, all together |
| The first load of a library, and the room of a friend | They stand at their places |

The lift waits while a thing is open, while a card is out, and while something moves in front of the shelves. The room learns of the change as before, see "The room and the gateway" in `docs/architecture.md`.

- **Tests:** a thing from another device while the reader does nothing, while a book is open, and while a card is out.
- **Catalog:** one more motion of each lift.

Each step also updates the documents and the pages of the site, and the rows of `docs/visual-audit.md`.

## 7. Questions for the stakeholder

Answered on 2026-12-27 (P-233): question 1 is B, questions 2, 3 and 5 are A, and question 4 is A by the coordinator. With B for question 1, a list of new books doesn't use the lift. Since P-239, the delivery of a list is a porter's trolley. Until it is built, the books of a list come out of the drawer.

**1. How does a list of several new books look?** A list can have 40 books and more.

| Option | What it costs |
|---|---|
| A (recommended). One after the other: the flaps stay open, and the platform goes down and up for each book. With many books, the same motion is faster. | Nothing more. The delivery crate of P-095 can still come later. |
| B. The list waits for the delivery crate of P-095, and only single things use the lift. | The delivery crate must be built before lists work the new way. Its place in the room isn't designed. |
| C. The platform brings up to four books at once, one behind the other. | The opening of the book room must be about 110 deeper, so almost no floor is left in front of it. |

**2. How deep is the counter of the film room?** The sketch has 212. Then only 4 mm of floor are visible in front of it in a very wide window, and 13 mm in a window of 1150 × 650.

| Option | What it costs |
|---|---|
| A (recommended). 212, as in the sketch you chose. Cans and cases come up as they stand on a shelf. | Little floor. The wider room of the reading wheels makes it about 29 mm in a window of 1150 × 650, but not in a very wide window. |
| B. About 130. A can comes up with its lid to the reader, and a case with its side. A long case comes up folded and unfolds in the air. | 16 mm of floor. A long case changes its form in the air, which it does today only for the wishlist and the crate. |

**3. Who turns the crank?**

| Option | What it costs |
|---|---|
| A (recommended). It turns by itself, as the levers do when the mouse wheel moves the shelves. | Nothing. |
| B. The reader turns it: the filled card goes into its drawer, and the thing comes when the reader presses the crank. | One more press for each thing, a waiting thing that nobody sees, and 40 presses or a second rule for a list. |

**4. The counterweight can't be seen from the fixed view. Should it be?**

| Option | What it costs |
|---|---|
| A (recommended). It isn't built. The crank, the flaps, the felt, and the ends of the cords explain the lift. | The room doesn't show a part that P-228 names. |
| B. A narrow slot with a brass weight in the front of the counter. The weight goes down while the platform goes up. | One draw call at rest, so 148 and 159. The slot of the book room is only about 30 high, so the weight needs a pulley that makes its way 9 times shorter. |

**5. Does a thing that you added on another device come through the lift too?** Today it comes from the front into its place.

| Option | What it costs |
|---|---|
| A (recommended). Yes, when it is one thing or a few. The first load of the library stays as it is. | Step 3. The lift can start while you do something else. It then waits until nothing is in its way. |
| B. No, only things from the card catalog. | P-221 doesn't hold for these things. |

The six drawers and their letters (A–D, E–H, I–M, N–Q, R–U, V–Z) are decided in P-228 and need no answer. All drawers of the book room do the same thing, so nobody loses a
function.

P-250 answers the knobs of the film cabinet: its doors have flat brass pulls, so the counter keeps its 212.

## 8. Risks, and what this plan couldn't find out

| Point | What to do |
|---|---|
| The film room has little left: 154 of 160 draw calls at rest, and 208 of 215 with the lamp | The joins in section 5 made this room. The signs of the way can't be joined: the film room has only one way, its sign on the wall turns, and its sign on the column is outside of the view at rest. Each new thing in the film room needs its own savings first. |
| The turn of the doors of a bay over the counter | `solids` and `collisions` in step 1. The doors are hinged at Z = 0 and as wide as half a bay. |
| A thing in the hand rises over the counter | It is a new motion that the reader didn't ask for. Look at it in strips before the review. |
| The way from the crate to a shelf becomes longer in the film room | `crateUse` and the budget of its motion |
| A record that changes the thickness of a thing on its board: `size` in `Actor.ts` jumps to the new thickness | It isn't a part of the lift, but it breaks "a thing never changes its size". It needs its own row. |
| The sketches don't show an open drawer, a full crate, or a thing in motion | This plan checked them as boxes by calculation, not in the room. |
| Nobody looked at the counter near | The visual check of P-181, by day and at night, before the review |
