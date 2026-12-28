# The porter's trolley for a list of new books

Status: a plan. Nothing of it is built. It follows P-239, P-240, and P-241: a list of new books comes into the room on a porter's trolley, and the reader gives each book its place. It
replaces the "delivery crate" of P-072 and P-095.

- Section 1 is for the stakeholder, with the [questions](#8-questions-for-the-stakeholder).
- Sections 2 to 7 are for the builders.
- Build [the lift](lift.md) and the [reading wheel](reading-wheels.md) of the book room first, see [section 7](#7-steps).

All sizes are millimeters of the room. X goes to the right, Y goes up, and Z comes to the reader. Z = 0 is the front of the bookcase. "Today" is commit `03df33a1`.

**Terms**

| Term | Meaning |
|---|---|
| List | The ISBNs that the reader writes on one index card |
| Delivery | What the server keeps of one list: its lines and what became of them |
| Waiting book | A book of a delivery that has no place in the room yet |
| Load, trip | Up to 14 books on the trolley. Each trip brings one load. |
| Delivery card | The small card "Delivery, 20 books" on the bookcase |
| Packing slip | The paper on the trolley with the counts, the lines without a book, and the words for the whole list |

**Sources:** "read" is read in the code. "Counted" is counted in Node with the functions of the code. "Sketch" is a size of the approved sketch B. Each other number is an estimate.

## 1. What the reader sees and does

The sketches are `B-books-rest.png`, `B-books-motion.png`, `B-loads.png`, and `B-films-rest.png`.

### From the list to the shelves

1. The reader writes the ISBNs on the index card "A list" and presses "Order them". The card asks for no place any more.
2. The card goes into its drawer, and the drawer shuts. The app looks for the books. This can take minutes, because the catalogs on the internet are slow. The reader can pull the
   card out again: it shows the count, and "Stop here".
3. When the search is complete, the index card comes out of its drawer, folds, and goes up to the bookcase. There it stands as the delivery card, "Delivery, 20 books", at the left of "Front desk".
4. Nothing more happens until the reader wants the books. The list waits for days or weeks, also after the app closes and on each device.
5. The reader presses the card. The porter's trolley rolls in from the left, in front of the bookcase. It carries up to 14 books in two bundles, and each bundle has a string with a bow.
6. The reader pulls a bow. The string opens and sinks to the deck.
7. The reader takes a book and puts it on a shelf, on the wishlist wheel, or into "Give away".
8. When the deck is empty, the trolley rolls out to the left and comes back with the next load.
9. After the last book, the card falls onto the deck and leaves with the trolley. The room has nothing of the delivery any more.

### The packing slip

A press on the printed label of the trolley ("20 books, 1 of 2") brings the slip up behind the books.

| On the slip | What it does |
|---|---|
| "20 books, 2 trips" and what is left | The counts: found, here already, twice on the list, not found |
| Each line without a book | The reader corrects the number and presses "Look again", writes the card by hand, or strikes the line out |
| "All to the wheel" | Sends the whole list to the wishlist |
| "All to one shelf" | Asks for the shelf, and sends the whole list there |
| "Later" | The trolley rolls out. The card stays. |
| "Send it back" | Gives up the rest of the list, in two presses |

**"All to the wheel" (P-240):** the books of the first one or two loads go over one by one, each faster than the one before. Then the trolley rolls out. The rest goes to the hidden trays out of the view,
while the counter on the slip runs down. "All to one shelf" is the same with a shelf.

### What the trolley covers

| | Book room | Film room |
|---|---|---|
| Covered | Drawers A–D, E–H, I–M, and N–Q, and most of the lower left bay | All eight drawers, and the lowest strip of the left bay |
| Free | Drawers R–U and V–Z, the lift, the upper left row, the right bay, the levers, "Give away", the wheel | The lift, both rows of the right bay, the upper left row, the levers, "Give away", the wheel |

- It covers them only while the reader unpacks. "Later" or the empty deck ends it.
- When the reader puts a book on the covered board, or wants a covered drawer with the keyboard, the trolley rolls out first, see [question 3](#8-questions-for-the-stakeholder).

### Special cases

| Case | What happens |
|---|---|
| 1 or 2 books | One bundle. The label says "2 books, all here". |
| 200 books | 15 trips, or "All to …" |
| The catalog found nothing | The card says "Delivery, nothing found". The trolley brings only the slip. |
| Several lists wait | One card with the sum. The oldest list comes first, see [question 2](#8-questions-for-the-stakeholder). |
| A book of the list got into the library in another way | It isn't on the trolley. The slip counts it as "here already". |
| The reader searches for a waiting book in the drawers | The card of the search says "It waits in your delivery". A place on this card takes it out of the delivery, and it comes with the lift. |
| The app closes in the middle of a trip | Each placed book stays in its place. The others wait. Next time, only the card is there. |
| Another device places a book of this load | The book goes from the deck to its place, as if a hand took it |
| A place fails, for example without a network | The book goes back to its space on the deck, and the slip of paper of today gives the reason |
| The reader goes to the next room, opens the desk, or visits a friend | The trolley rolls out first. The card stays. |
| A friend's visit to this library | Friends see neither the card nor a waiting book, not even a number |
| Night | The trolley has the light of the lamp and of the window. The label and the slip keep the contrast of the other papers. |
| Calm motion | The trolley, the books, and the slip are at their place at once |
| Narrow window | The trolley stands in the first stop, which it fills. "All to the wheel" doesn't need the wheel in the view. A dragged book moves the view at the edge, as today. |
| No WebGL | A button "Delivery, 20 books" opens the slip as a page: all waiting books, and the place for each |

## 2. The mechanism and its real sizes

### The trolley

| Part | Size | Source |
|---|---|---|
| Deck | 424 × 194, its top at Y 86, 32 thick | Sketch |
| Place in the book room | X 74 to 498, Z 26 to 220 | Sketch, moved 6 to the front |
| Place in the film room | X 58 to 482, Z 26 to 220 | The same |
| Handle at the left end | Up to Y 372 | Sketch |
| Dividers | 60 to 86 high, one in the middle, one at each end | Sketch |
| Four wheels | 26 in diameter | Sketch |
| Space for one bundle | 178 and 206 wide | Sketch |
| Delivery card | 100 × 46 in the book room, 124 × 46 in the film room, X from 168 | Sketch |

- **The deck stands 6 more to the front than in the sketch.** The reading chair beside the book room comes to Z 21 (counted). The sketch has the back of the deck at Z 20, so in a very wide window the trolley would go through the chair.
- **The largest book** is 262 high and 183 deep. It stands on the deck up to Y 348. The upper row of the book room begins at Y 377 (counted), so its books stay free.
- **A load** is two bundles. A bundle has at most 7 books and at most the width of its space. So thick books make more trips. `planTrips` computes this from the sizes, and the label and the slip use its result.
- In windows that are filled by their height, the floor below Z = 0 is the lower edge of the view (counted). Then the lower half of the wheels is out of the view. In 1440 × 900 they are visible.

### Where it comes from

The room has no door in the view. The trolley comes from beyond the left edge of the window, along the floor in front of the furniture, and leaves the same way. The handle at its left end shows that a porter pushes it. The hand isn't shown, as with the levers.

The edge isn't the same in each window. These values are counted with `frameRoom` for the room with the wheel (1,505 wide):

| Window | Left edge of the view at the back of the deck | Way of the trolley | What stands there |
|---|---|---|---|
| 390 × 844, 1440 × 900, 1920 × 1080 | X 0 to 5 | About 500 | Nothing |
| 2560 × 1100 | X −165 | About 670 | The end of the chair, when a room is at the left |
| 3440 × 1440 | X −189 | About 700 | The same |
| 5120 × 1440, no room at the left | X −649 | About 1,160 | Only wall |
| 5120 × 1440, a room at the left | X −505 | About 1,010 | The chair and the column |

- The way is always the left edge of the view, plus 10 for the shade on the floor. `trolleyPlan` computes it from the framing. So the trolley never appears inside the window.
- The column comes to Z −72 and the projector of the film room to Z −36 (counted). The deck passes in front of both.
- **The next load** comes the same way: the trolley rolls out until nothing of it is visible, gets the other books, and rolls in. When the window gets wider in this moment, the trolley first goes further out.
- **The strings** hold a bundle only on the way. Without them, the books lean to the end of their space and don't fall, because the dividers hold them.

### What must be free before it rolls in

| Thing | Rule |
|---|---|
| An open drawer (86 to the front) and its index card | They go back first |
| A door of the lower left bay | The doors are as wide as half a bay and hinged at Z = 0. They would hit the deck. A door that moves ends its way first. |
| A book in the hand, an open book, an open letter | It goes back first, as before a visit (`closeOwn`) |
| The lift | It can work beside the trolley: its counter begins at X 730, and in the film room at X 497, 15 beside the deck |

While the trolley stands, a change of the shelves can need a door of the left bay (`mustOpen`). Then the trolley rolls out, the door moves, and the trolley comes back.

### Unpacking

| From the deck to | Way |
|---|---|
| The upper left row, the right bay | Up over the handle or over the divider, to the front of the board, in. In front of the counter of the lift, the rule of `lift.md` holds. |
| The covered board | The trolley rolls out with its other books. The book waits in front of the bookcase and then goes in. The trolley comes back when the reader didn't send it away. |
| The wheel | In front of "Give away" to the front tray. A full tray follows P-235 and P-242. |
| "Give away" | Over the edge of the crate, as from a shelf. The crate has its own limit, and a full crate refuses. |
| Back to the trolley | Only a book from the hand that has no place yet. It goes to its own space in the bundle. |

A book with a place never goes to the trolley. This is the rule of `import-sync.md`: "The delivery crate takes no book of the room."

### The slip and the pace

- The slip stands in a pocket at the back of the deck, comes up behind the books by 160, and goes back.
- `speedFor` in `books/ItemField.ts` makes the same motion faster for many books (read). The trolley uses it for P-240.
- The list of "All to …" goes to the server in one call **before** the first book moves. After a failure, no book moved and none must go back.
- The rest after two loads goes to its places while the trolley is out of the view: the trays that nobody sees, or the boards that aren't in the view. **A visible board gets its books one by one**, because no book may appear. So "All to one shelf" shows
  more than two loads when the shelf is in the view. The pace makes this short.

## 3. The state "a book waits for a place"

### The decision

A waiting book is a **line of a delivery** in `library`. It isn't an item.

| Way | For | Against |
|---|---|---|
| **A. Own tables `delivery` and `delivery_line` in `library`** (this plan) | Friends, search, counts, statuses, stacks, and layout don't know a waiting book, so no rule can forget it. A line without a book has a place too. | Two new tables, and a call that makes an item from a line |
| B. A fourth place `waiting` of an item, as the crate (T-149) | The calls for items work at once | Each rule for items gets one more exception: `itemsForFriends`, the status, the cart, `ALREADY_IN_LIBRARY`. A line that wasn't found is no item. |
| C. Entries in the planned service `sync`, as `media-model.md` says for imports | The same place as imports | The service doesn't exist, and a list has no source to sync with |

`media-model.md` says that an imported book belongs to `sync` until it has a place. This plan keeps that: a later import can show its entries on the same trolley. For this, the gateway's type `Delivery` has a field `source`, which
is `LIST` now. The trolley and its view model read only this type.

### The tables, `V19__deliveries.sql`

| Table | Columns |
|---|---|
| `delivery` | `id`, `account_id`, `wing`, `key` (unique for the account), `created_at` |
| `delivery_line` | `id`, `delivery_id`, `position`, `text` (what the reader wrote, up to 40 characters), `kind`, `record_id` or NULL, `state` |

| State of a line | Meaning |
|---|---|
| `OPEN` | The catalog didn't answer yet |
| `FOUND` | It has a record and waits for a place |
| `NOT_FOUND`, `NOT_AVAILABLE` | No book, or the catalogs didn't answer |
| `TWICE` | An earlier line of a waiting delivery has the same book |

A line that gets a place, or that the reader strikes out, is deleted. A delivery without lines is deleted. "Here already" isn't stored: the gateway computes it from the library, so it is always right.

- A foreign key to `wing_state` deletes everything with the account.
- Limit: 2,000 lines for one wing, as `DELIVERY_MAX_LINES`. It only stops a wrong client.
- No migration of old lists is necessary, because a list lives only in the page today and nothing is shipped (T-148).

### The calls

| Call of `LibraryService` | Gateway | What it does |
|---|---|---|
| `CreateDelivery` | `POST /library/deliveries` | Keeps all lines at once, with a key of the client. The same key gives the same delivery. |
| `SettleDeliveryLines` | `PUT /library/deliveries/{id}/lines` | Writes the results of the catalog, or a corrected text. The gateway checks each record with the catalog, as `POST /library/items` does. |
| `TakeFromDelivery` | `POST /library/deliveries/{id}/take` | Makes items from 1 to all lines, on a shelf, on the cart, or in the crate. One transaction. |
| `DropDeliveryLines` | `POST /library/deliveries/{id}/drop` | Strikes out lines, or gives up the list. It has the IDs that the reader saw, as `EmptyCrate`. |

- `GetLibraryResponse` and `LibraryChange` get `deliveries`. So the revision of the wing also covers them, and another device sees them as it sees each other change.
- `TakeFromDelivery` follows the rules of `AddItem`: a shelf gives `NOT_STARTED`, and the cart gives no status. A line whose record is in the library already is skipped, and the answer names it.
- **Into "Give away":** the new item is `crated` with the status `NOT_STARTED` and without an old shelf. The code reads this as "the old place is gone, and the user chooses" (read in `AccountLibrary.oldPlace`). So it needs no new column.
- `AddItem` with the record of a waiting line deletes this line in the same transaction.
- Errors: 409 `DELIVERY_CHANGED` when a line isn't there any more, 409 `DELIVERY_FULL` for the limit, 404 for another account.

### Privacy

- `itemsForFriends` doesn't change. `CreateDelivery`, `SettleDeliveryLines`, and `DropDeliveryLines` run with `isOnlyForOwner`, so the sharing counter stays, and a friend can't learn that a list waits.
- A test asks as a friend before and after each of the four calls. Only `TakeFromDelivery` to a shelf or to the cart may change the answer.
- No change between instances.

### Who looks for the books

- The client, as today: `BatchJob` starts a job of up to 500 ISBNs in the catalog and asks for its results (read).
- **New:** the lines are on the server before the search starts. When the app closes, the lines stay `OPEN`, and the next page of any device goes on. Nothing is lost, but nobody searches while no page is open.
- Two devices can search at the same time. `SettleDeliveryLines` keeps the first result of a line.
- A worker on the server isn't in this plan. The catalog already keeps a job for 24 hours, so most results are there after a short absence.

### Export

Each room of the export gets `deliveries`: the lines with their text, state, and record. The export has everything that the reader entered. `ExportCompletenessTest` fails until this is done.

## 4. How a list leaves the drawer of today

The lift takes the single things. `lift.md` keeps the old way out of the drawer for lists only (P-233). **Step 2 of this plan removes it completely.**

| What | Where | Then |
|---|---|---|
| `DRAWER_SIZE`, `sizeIn`, `inDrawer`, `overDrawer`, `beforeDrawer`, `OUT_OF_DRAWER.rise`, `DrawerSpace`, `isInDrawer`, `isAtDrawer`, `drawerRegion` | `books/Actor.ts` | Removed |
| `uDrawer`, and the number `DRAWER` in `traits.w` | `materials/bookMaterial.ts`, `materials/itemMaterials.ts`, `books/ItemInstances.ts` | Removed. One cut less in a shader, and no new shader. |
| `spaceOf`, `isOut`, `restOf` for things | `objects/CatalogDrawers.ts` | Removed. The cards keep their own use. |
| `expectList`, `listDrawer`, `hasBooksInDrawer`, `hadBooksInDrawer`, `onDrawerFree` | `books/ItemField.ts`, `Engine.ts`, `World.tsx` | Removed |
| `speedFor`, `CALM_BOOKS`, `MOST_SPEED` | `books/ItemField.ts` | They stay, for the trolley |
| `listDrawer`, `isInUse`, `listTarget`, `startList(rowId)`, `Arrival.isList` | `useCatalog.ts` | Removed. `startList()` has no place. |
| The place of the card beside the target of a list | `listTarget` in `placeCard` | Removed |
| "On the wishlist cart" and "On a shelf" of `NewList`; `EndedList` | `papers/ListSide.tsx` | One word, "Order them". The lines without a book go to the slip. `RunningList` stays. |
| `IsbnList.place`, `addFound`, `addEdition`, `lookAgain`, `correctLine`, `forgetList` | `CardCatalogViewModel.kt` | The search stays here. The rest goes to the new view model. |
| `catalog.list.added.spoken`, `catalog.list.added.cart.spoken` | `shared/messages/en-US.json` | Removed |

This also closes the debts D-WP5B3-3 and D-WB7-1.

## 5. What changes in the product

### New

| File | Content |
|---|---|
| `shared/client/.../library/DeliveryViewModel.kt`, `DeliveryState.kt` | The waiting lists, the present load, the slip, "take", "all", "later", the correction of a line |
| `shared/client/.../library/Trips.kt` | `planTrips`: which books are on which trip, from their sizes. Tested in Kotlin. |
| `web/src/world/objects/TrolleyObject.ts`, `trolleyPlan.ts` | The trolley, its wheels, strings, and label; the places and ways, without three.js |
| `web/src/world/objects/DeliveryCard.ts` | The folded card, its way from the drawer and onto the deck |
| `web/src/world/papers/PackingSlip.tsx` | The slip, also as the page without WebGL |
| `web/src/world/useDelivery.ts` | What rolls when: the things that must be free first, the trips, the focus |

### Changed

| Part | Change |
|---|---|
| `library.proto`, `Libraries.kt`, `Tables.kt`, `LibraryLimits` | Section 3 |
| `shared/api/.../library`, `LibraryRoutes.kt`, `LibraryMapping.kt`, `ApiErrors.kt` | Types, routes, errors |
| The in-memory gateway and `LibraryApiSuite` | The same calls and the same tests |
| `ItemField`, `Actor` | The deck is one more kind of place, with the depth of `Boards` that the wheel brings |
| `roles.ts`, `bookRoom.ts` | The roles `trolley` and `delivery`, and both in `visit.hidden` |
| `useCatalog.ts`, `ListSide.tsx` | Section 4 |
| `Library.ownedBook` | A third answer: "It waits in your delivery" |

### Words, documents, site

- `docs/import-sync.md`, `docs/media-services.md`, `docs/media-model.md`: "delivery crate" becomes "porter's trolley", "packing list" becomes "packing slip", and the lid for unwanted books becomes "strike out". The dividers with names of shelves stay open for the
  import, because the trolley has only two bundles.
- The coordinator changes `docs/product.md` ("Add many books") and the row I0 of `docs/roadmap.md`.
- `site/content/use/add-books.md`, "Add many books", and `site/objects.json`.
- `docs/architecture.md`: the deliveries, the routes, and the trolley.

### Keyboard and screen reader

| Key | Action |
|---|---|
| Tab | The card is one button: "Delivery, 20 books. Unpack". With the trolley in the room, the deck is one group with its books, and the slip is a button. |
| Arrows, Home, End | From book to book on the deck |
| Enter on a book | The menu "Where does it go?": each shelf by name, "Wishlist wheel", "Give away" |
| Space on a book | Takes it into the hand, and the arrows move it, as on a shelf today |
| Escape | One step back: the hand, the slip, then "Later" |

- The keyboard needs no pull on a bow. Enter on a book in a bundle opens the string first.
- A screen reader hears "A delivery is ready" one time, without a number, after a list that this page started. On another device, nothing is announced, as with letters (P-048).
- With "All to …", one sentence at the end says the count and the place. No sentence for each book.
- Without WebGL, the page of the slip has each waiting book with the same menu. No trip exists there: all books are in one list.

### The catalog of elements

| Element | States | Motions |
|---|---|---|
| `books-delivery-card` | 1 book, 2,000 books | It comes from the drawer, it leaves with the trolley |
| `books-trolley` | Full, one bundle, the largest books, the thinnest books, open strings, empty, by day and at night | In, out, the next load |
| `books-trolley-string` | Tied, on the deck | A pull on the bow |
| `books-trolley-slip` | All found, three lines without a book, 40 lines without a book | Up, down, the counter |
| `books-trolley-unpack` | – | To a shelf, to the covered board, to the wheel, to "Give away", back, "All to the wheel" |

`docs/visual-audit.md` gets a row for each. The stakeholder reviews them.

## 6. Costs against the limits

### Draw calls

| Part | While a list waits | While the trolley stands | In each shadow picture |
|---|---|---|---|
| Delivery card | 1 | 1 | 1. Try 0: the card is small, and a shade on the wood can do it. |
| Trolley: deck, handle, dividers, in one painted material | – | 1 | 1, as plain boxes |
| Four wheels, instanced | – | 1 | 0, the deck covers them |
| Label, stencil, and slip in its pocket, one picture | – | 1 | 0 |
| Two strings, instanced | – | 1 | 0 |
| Books | – | 0. They use the instances of the books on the shelves. | 0 |
| **Sum** | **1** | **5** | **1 or 2** |

| Limit | Before | With the card | With the trolley |
|---|---|---|---|
| Book room at rest: below 150 | 148 with the lift, about 147 with the wheel | 149, or about 148 | About 152: **above the limit** |
| Book room in motion: 210 | Not found | +1 or 2 | +6 to 9 with two shadow pictures |
| Film room at rest: 160 | 159, with the lift and the wheel about 161 | **No space** | **No space** |
| Film room in motion: 215 | 214 | **No space** | **Needs 6 to 9 calls** |

The numbers 144, 148, 159, and 214 are from the coordinator and from `lift.md`.

**The trolley needs two answers from the builders of the budgets:**

1. A room with the trolley isn't "at rest" in the sense of the limit of 150. The reader called it, and it leaves. This plan counts it against the limit for motion, 210. The test `places` stays as it is, with and without the card.
2. The film room must first free 1 call for the card and 6 to 9 for the frame of the lamp. A swing of the lamp and a trolley are possible at the same time.

### Other limits

| Limit | Cost (estimate) |
|---|---|
| Triangles, book room: 860,000 | Trolley about 3,500, strings 1,200, 14 books as on a shelf. In the lamp's frame also the plain shadow, about 100. |
| Triangles, film room: 800,000 | About 789,000 today, so about 11,000 are free. The trolley with ten cans must fit in them. |
| Shaders: 40 of 40 | 0 new. The part `uDrawer` goes away from two of them. |
| Pictures of texts: 70 MB | 14 more backs and covers. They load while the trolley is out of the view, 8 in a frame at most, as behind the door (`COVERS_IN_A_FRAME`). |
| Upload in one frame: 750,000 bytes | The matrices of 14 books and 4 wheels: no change |
| Scripts | `World` 425.2 kB and `things` 305.1 kB (limits). About +10 kB in a late script for the trolley and the slip, and about −4 kB in `World`. The card alone is in the first script. |

### Times

| Motion | Time | Source |
|---|---|---|
| The trolley rolls in, 500 to 1,160 | 1,200 to 1,900 ms, with a soft start and end | Estimate. Look at it in strips. |
| It rolls out | 900 to 1,500 ms | Estimate |
| A bow opens, and the string sinks | `motion.ribbon-fall`, 1,100 ms | Token |
| A book from the deck to its place | `motion.travel` and `motion.shelf`, about 600 ms each | Tokens |
| One load with "All to …" | 4 to 6 s for 14 books: the first at the usual pace, the last at the pace of `MOST_SPEED` | Estimate |
| Two loads and the way between them | About 13 s | Estimate |

## 7. Steps

Order: both steps of the lift, then steps 1 and 2 of the reading wheels, then this plan. "All to the wheel" needs the wheel, and the deck uses the boards with a depth.

### Step 1: Deliveries on the server

Section 3 with the view model and `planTrips`. The app looks and works as before, because the card catalog doesn't use a delivery yet. Nothing of this step is thrown away.

- **Service tests:** each call with another account, another wing, a wrong ID, the same key, two devices at the same time, and the limit; a book into the crate and back to a shelf; `AddItem` with a waiting record; the deletion of an account.
- **Privacy tests:** the answers for a friend and the sharing counter before and after each call.
- **Suite of the gateway:** the same cases for the server and the in-memory gateway.
- **Client tests:** `planTrips` for 0, 1, 7, 14, 15, 200, and 2,000 books, with the thinnest and the thickest; a page that closes during the search; a corrected line.
- **Export:** `ExportApiSuite` and `ExportCompletenessTest`.

### Step 2: The trolley of the book room

The card, the trolley, the slip, one book, both words for the whole list, several lists, the keyboard, and the page without WebGL. Lists use it from this step, and [the old way](#4-how-a-list-leaves-the-drawer-of-today) goes away in the
same merge. The step can't be smaller: without "All to …", the reader of a list of 200 books would lose what the app does today.

- **Unit tests:** `trolleyPlan` (it is completely out of the view at its start for each window of `framing.test.ts`, with and without a room at the left; nothing touches the chair, the column, the lift, the crate, or the wheel; the largest books don't touch each other), the way over the handle.
- **Browser, three engines:** a new spec `delivery` for each row of "Special cases"; `catalog` and `flights` with lists that end at the card; `crateUse`, `visit`, `ways`, `inputs`, `papers`, `objects`.
- **Sizes and strips:** in each frame, a book has its full size, and the trolley moves without a jump. Its first visible frame is at the edge of the window.
- **Collisions:** in, out, both bundles, a book to each target, a door of the left bay, the lift beside it.
- **Budgets:** `places` with the card (below 150), `budgets` with the trolley and the lamp, and "All to the wheel" with 500 books.
- **Catalog:** all elements of section 5.

### Step 3: The trolley of the film room

With the first list or import of films, see [question 5](#8-questions-for-the-stakeholder). The object is the same with other paint, canvas straps with buckles, 5 cans in a bundle, and a series case beside them. The room must free its calls first.

- **Unit tests:** the plan with ten cans, and with the longest case beside one bundle.
- **Browser, three engines:** `delivery` in the film room, `filmCatalog`, `films`, `series`.
- **Budgets:** `filmRoom` with the card, and the frame of the lamp with the trolley.
- **Catalog:** `films-delivery-trolley`, `films-delivery-trolley-strap`. `films-trolley` was the trolley of the wishlist, which left the catalog on 28 December, and a new element needs a new ID.

Each step also updates the texts, the documents, the site, and `docs/visual-audit.md`.

## 8. Questions for the stakeholder

**1. How does the delivery card stand on the bookcase?** The sketch has a small brass stand. P-239 says that nothing of the delivery is in the room at rest, so the stand would have to come and go too.

| Option | What it costs |
|---|---|
| A (recommended). A folded card without a stand. It is the index card of the list: it comes from the drawer, folds, and goes up. | Nothing more. For a list from another device, the card comes from the front, as other things do today. |
| B. The brass stand comes with the card and leaves with it. | 1 more draw call while a list waits. The book room then has exactly none left, and the film room has none for it. |
| C. The empty brass stand is always there. | The same draw call, always. It changes P-239. |

**2. How do several waiting lists look?**

| Option | What it costs |
|---|---|
| A (recommended). One card with the sum. The oldest list comes first, and each list has its own trips and its own slip. | The reader can't choose the list. "Later" puts the present list behind the others. |
| B. One card for each list, side by side. | 1 more draw call for each card, and space on the bookcase for about two |
| C. One card, and all lists as one large list. | One slip for all. "All to one shelf" then means all lists. |

**3. What happens when the reader wants something behind the trolley?** For example, a book goes to a shelf that the trolley covers.

| Option | What it costs |
|---|---|
| A (recommended). The trolley rolls out by itself, the book goes in, and the trolley comes back. For a covered drawer, it rolls out and waits for a press on the card. | About 3 seconds for each book on that board |
| B. The reader must press "Later" first. A covered shelf takes no book. | One rule less, but the shelf refuses, and the reader must learn why |

**4. Can "All to the wheel" and "All to one shelf" be taken back?**

| Option | What it costs |
|---|---|
| A (recommended). Yes, with "Bring them back" on the slip, until the trolley leaves the room for good. A book that the reader changed since then stays. | One more call of the server, and the way back as a motion of one or two loads |
| B. No. The two words ask for a second press, with the count and the place. | A wrong shelf means many single moves |

**5. When does the film room get its trolley?** Films have no list today, so nothing can arrive on it.

| Option | What it costs |
|---|---|
| A (recommended). With the first import of films. | Until then, the film room has no trolley. The plan and the server are ready for it. |
| B. Now, with a new card "A list" for films. | A list of titles needs its own design: a film has no number like an ISBN, and a title finds several films. |

**6. When does the card come?** A search of 200 books can take minutes.

| Option | What it costs |
|---|---|
| A (recommended). When the search is complete. The count on the card is then right, and the slip has all lines. | The reader waits for the slowest book. "Stop here" ends the search, and the found books come. |
| B. With the first 14 books. | The count on the card and on the slip changes while the reader unpacks |

## 9. Risks, and what this plan couldn't find out

| Point | What to do |
|---|---|
| The room with the trolley is above 150 draw calls | Agree on the rule in section 6 before step 2, or merge more parts |
| The film room has no free call for the card | Free it in the film room before step 3. The set of `film-friends-set.md` gives back at most 1. |
| Nobody has the draw calls of the book room in the frame of the lamp | Run `budgets.spec.ts` with `BUDGET_LOG=1` before step 2 |
| The way of a book over the handle, which is 372 high | Look at it in strips. The reader takes books from the front, so the handle can also be lower. |
| The books of a bundle without a string lean | The rule for books that lean on a shelf exists. Check it with a gap in the middle of a bundle. |
| The import wants dividers with the names of the shelves (P-072 and `import-sync.md`) | Design them with the import. A bundle for each shelf is one way. |
| A page that nobody opens doesn't search | It is the price of a client that searches. A worker can come with the import, which needs one. |
| The sketches show the trolley for a room without the wheel's final place and without a room at the left | The plan calculated the ways, but nobody saw them in the room |
| No browser and no service ran for this plan | Only the places and the windows were counted in Node |
