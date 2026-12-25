# Ways back without a time limit

Status: all steps of [section 6](#6-build-steps) are built. The bag of the friends isn't built, so a copy is a new book on the cart. The document follows P-116 and P-117: the room has no undo with a
time limit, and each action has its own way back in the world.

- Sections 1 and 2 are for the stakeholder.
- Sections 3 to 7 are for the builders.

## 1. The idea

Before this design, a paper slip lay in the room for 8 seconds after some actions. Three rules replaced it:

1. **Nothing is destroyed by one gesture.** A thing that the user removes first goes to a place where it waits, visible and without a time limit.
2. **The final step is explicit.** It takes two deliberate motions: the first shows what will be lost, the second does it.
3. **A move needs no undo.** The user moves the thing back.

Three small losses have no waiting place: the name of a shelf, a text that the user edits, and the status of a book that goes to the cart.

### Actions that remove something

"Before" is the state before this design.

| Action | Before | Way back | Alternative, and the reason against it |
|---|---|---|---|
| Remove a book from a shelf or the cart | Slip | It waits in the crate. The trapdoor makes it final. | Decided (P-116) |
| Cross out a line of the card: a read, or "Not finished" | Slip | The line stays on the card, crossed out. "Write it again" brings it back. "Rub it out", two times, is final. | A separate sheet in the pocket: the user must look for it |
| Cross out the private note | Slip | The same, on the note | The note forgets the text: one press destroys a long text |
| Save a text over a newer text from another device | Slip | The other text stays, crossed out, below the new one | Ask before the save: it interrupts the writing |
| Change a date, a rating, or a review | None | None. The user sees the old text in the form, and "Leave it" keeps it. | Keep each old version: each corrected letter adds a line |
| Remove a shelf with books | Slip | The books go to a shelf that the user chooses, as today. The old label hangs on a ring on the wall. Hang it up again, and the shelf and its books return. | Only an empty shelf can go: the user must move 40 books by hand |
| Remove an empty shelf, or change the name of a shelf | Slip, none | Make the shelf again, or write the old name | Old labels for these too: the ring fills with labels that nobody needs |
| Remove an own status | Slip | The cut ribbon stays on the ribbon card. "Sew it on again" gives it back to its books. | Only a status without books can go: the user must change each book |
| Tidy up a shelf: the order by hand is lost | None | The duster gets one more tag for this shelf: "As it was" | None, as today: one wrong tag destroys hours of work |
| Move a book to the cart: its status is lost | None | Drag it back, and set the status again | Remember the status: more to build for one press |

### Actions that the user reverses by the opposite action

These need no special way back.

| Action | Before | Way back | Alternative, and the reason against it |
|---|---|---|---|
| Move a book to another shelf or place | None | Drag it back | A mark at the old place: the row closes there, so it has no space |
| Move a shelf | Slip | Drag its label back, or "Earlier" and "Later" | A mark on the old holder: noise for a rare mistake |
| Make a new shelf | None | "Take the shelf away" | – |
| Add a book: by ISBN, by title, or by hand | Slip | Drag it to the right place, or into the crate. The announcement names its shelf. | Push it back into the drawer: two places for unwanted books |
| Add a list of ISBNs | One slip for all | "Stop here" ends a list that runs. Each unwanted book goes into the crate, one by one. Later, in the delivery crate (P-095), it goes on the lid and stays on the packing list. | The whole list into the crate: a list is larger than the crate |
| Change the status, or change the format | None | Do the opposite on the ribbon or the stamp | – |
| Hide a film from friends | None | Turn the label on the card of the open can over again. The label has no time limit. | A slip: the label itself shows the state |
| Hide a book from friends | None | Turn the bookplate over again, or press "Show again" on the page "Only for you" of the address book. The plate has no time limit. | A slip: the plate itself shows the state |
| Copy a book of a friend | Slip (planned) | Until the bag is built: into the crate, as each new book. With the bag: take the copy out of it. The book is still at the friend. | The crate: it fills with books that were never at home |
| Reader's card: name and password. Desk: sounds and motion. Card in the address book: what friends see. | None | Change it again | – |

### Actions that are final already

| Action | Rule |
|---|---|
| Remove a friend | Two pulls (P-109) |
| Revoke an invite link, or decline a letter | At once (P-057, P-059). The user makes a new link, or types the address again. |
| "Leave it" on the card and on the note, "Tear it up" on a card by hand and on a list | At once. It drops only a text that was never saved. |

### What else changes

- The paper slip shows only problems, for example "The server doesn't answer". It has no time limit. "Put away" removes it. "Try again" does the action again when the reason can pass.
- Control Z does nothing in the room. In a text field, it works as in each text field.

## 2. Decisions for the stakeholder

The stakeholder answered these questions. Where the text below differs, the decision is right:

- **The tag** keeps the words "Give away" (P-124). Read "Discarded" in section 3 as "Give away".
- **A book in the crate** opens, and the user can only read it (P-124). So question 9 has the answer "Yes".
- **A moved book or shelf** has no special way back (P-127).
- **An edition by hand and its cover** stay in the catalog when the book falls (P-128). So question 10 has the answer "No", and step 8 goes away.

| | Question | Recommended default | What the alternative costs |
|---|---|---|---|
| 1 | How large is the crate? The crate of today has space for about 4 books. | **Wider:** the space between the bookcase and the cart grows by 54 mm, and the crate holds about 7 books. The room gets 4% wider, so in some windows everything is a little smaller. | Same space: about 5 books. Two rows: about 9, but the rear books are hidden and hard to take out. |
| 2 | "Give away" doesn't fit a trash bin. What does the tag say? | **"Discarded"**, the word of libraries for such books | "Give away" is friendlier but not true. "Trash" is not a word of a library. |
| 3 | Do crossed-out lines stay on the library card? | **Yes**, faded, on one line each. They don't count for the rating, and friends don't see them. | The card stays clean, but one press destroys a review. |
| 4 | Does the card keep the old text when the user edits a line? | **No.** Only a text from another device that the user never saw stays, crossed out. | Each edit leaves an old line. The card gets long. |
| 5 | Does a removed shelf keep its label on a ring on the wall? | **Yes**, for a shelf that had books. The ring holds 10 labels. | No ring: less to build, but the user must sort the books out by hand after a mistake. |
| 6 | Does a cut ribbon (an own status) stay on the ribbon card? | **Yes**, until the user throws it away | The user must set the status of each book again after a mistake. |
| 7 | Does the duster get the tag "As it was"? | **Yes.** It brings back the last order that the user made by hand. | No tag: less to build. A wrong tidy-up stays final. |
| 8 | Is "drag it back" enough for a book or a shelf at a wrong place? | **Yes.** No mark on the old place, and no Control Z. | A mark needs its own object, and it stays in the room after each move. |
| 9 | Does the user open a book in the crate and read its card? | **No.** A paper strip in the book says what it has: "3 reads, a private note". The user first takes the book back. | A second way to open a book, which can't change anything |
| 10 | When a book that the user wrote by hand falls, do its details and its cover picture go too? | **Yes**, unless another reader of the library uses them. Today they stay on the server for good. | "Final" isn't completely true: the own picture stays on the server. |

## 3. The crate

Steps 2 and 3 differ from the design in these points. The tables below still have the numbers and the words of the design.

| Design | Built | Reason |
|---|---|---|
| "Discarded" on the tag | "Give away" | P-124 |
| The back of the crate at z = -240 | It stays at -122 | The room draws no book deeper than a board of the bookcase, so also a book of 300 mm width fits between the posts |
| The ring below the tag, at the lowest slat | Beside the tag, on a wire of brass | The way of 20 mm has no space below the tag |
| The boards swing for the gap | They go down level by 25 mm, and they swing only for the fall | A board with a hinge at its rear would lower a wide book only at its front |
| Only the tag says what falls | A strip on the crate says it too, with "Let them fall" and "Close the floor" | The words on the tag are small, and a finger needs a larger target |
| The holder of the spare label stays | It hangs 173 mm higher, above the rail of the wall | The books in the crate would cover it |
| The ring says "Let 4 books fall for good" | "Pull again to let 4 books fall. They are gone for good." | The name says what the hand does |
| Fades for reduced motion | The books and the boards go to their places at once | All other motions of the room do the same |
| The strip has "Put it back" and "Let it fall" | It has "Open it" too | P-124: the user can read a book before they let it go |
| Nothing says how a crated book looks when it is open | A slip with "Give away" stands in the pocket of the card. The book has no fields, no stamp, and no word that changes it. | The slip has the words of the crate, and it is a paper in the book |
| "Its shelf is gone. Carry it to a shelf." | A word on the strip: "Carry it to a shelf". The book then waits over the crate, and a press on a shelf or the arrow keys give it its place. | The user needs something to press, also without a mouse |
| A problem paper has the reason of a failure | The note on the wall | It has the other messages of the shelves too |
| Nothing says how the user learns of a change on another device | The floor closes, and the strip on the crate says it, with "Put away" | The strip is at the place where the user looks |

### Size and capacity

The numbers come from `room.ts`, `CrateObject.ts`, and `warm-study.design.json`. The capacity is a simulation with `TYPICAL_THICKNESS_MM` (14 to
30 mm) and `TYPICAL_HEIGHT_MM`. A real library differs.

| | Today | Same aisle | Recommended | Two rows |
|---|---|---|---|---|
| `size.aisle` | 146 mm | 146 mm | 200 mm, the limit of the schema | 146 mm |
| `size.crate-width` | 114 mm | 130 mm, the limit of the schema | 168 mm, so the limit must grow | 130 mm |
| Space for the books, side by side | 99 mm | 115 mm | 153 mm with the walls of today. Step 1 uses this number. | About 2 × 115 mm |
| Typical books | 3 to 5 | 4 to 5 | 6 to 8 | About 9 |
| Width of the room | 1,369 mm | 1,369 mm | 1,423 mm | 1,369 mm |

- Books can't lie flat. A typical book is 205 × 134 mm, and the crate is 104 mm wide inside. So they stand, as today, with the spines to the reader.
- Two rows need a raised step for the rear one, and the rear books must go out over the heads of the front ones. There they meet the bell and the
  duster on the wall. This was judged by the numbers and not tried.
- **Very tall books:** from about 243 mm, a book meets the lever of the bookcase on its way in, so it can't stand at the left end. This takes 30 to
  40 mm of the space for such a book, in the crate of today and in the wide one.
- **Very wide books:** `BookLook.WIDTH_MM` goes to 300 mm, and the crate is 188 mm deep inside. Make the crate deeper to the rear: its back at z = -240 instead
  of -122. The wall is at -262. Then 300 mm fit, and the front stays at its place.
- The size is a part of the world and not of the design. A new `CrateShape` in `shared/client`, next to `BookcaseShape`, has the inner width. `CrateLayout`
  computes the places, so each device has the same answer to "does it fit?". The two tokens leave the design schema, or they change only the look.
- **Built in step 3:** `CrateShape` has the measures of the object: 170 mm between the walls, the lean of the books, the posts, and the place that a tall
  book needs beside the lever. A book that is wider than 168 mm doesn't fit between the posts, so it stands beside them. `headless/crateLayout.test.ts`
  compares `CrateShape` with the object.

### How it fills

- The order is the order of removal. The oldest book is at the right side. A new book joins at the left end.
- When a book leaves, the others slide together, as on a board. So the free space is always in one piece at the left.
- The books lean a little to the right, as today. A high book looks out of the crate, so its title stays readable.
- A book stays there after a reload, after a sign-out, and on each device.

| State | Tag | Label in the DOM mirror |
|---|---|---|
| Empty | "Discarded" | "Crate for discarded books, empty" |
| With books | "Discarded" | "Crate for discarded books, 4 books" |
| Full: less than 6 mm free, the thinnest book | It turns over: "Full" | "Crate for discarded books, full, 7 books" |
| A book doesn't fit, but a thinner one does | It turns for the refusal: "No space for this book". It turns back when the hand is empty. | An announcement |
| The floor is open a little | "4 books will fall" | "4 books will fall. Their cards fall too." |

**A refusal:** the hand holds a book that doesn't fit over the crate. The crate doesn't move to meet it, and the tag turns. When the user lets go, the book flies back
to its place. Nothing is sent. This is the same behavior as the sign of the cart. For the Delete key, the room says: "The crate is full.
Empty it, or take a book out."

**Removal of many books:** the app has no such action. The tidy-up only sorts. If a later action removes many books, it sends only the first
books that fit. The others stay at their places, and the tag says "Full".

No reminder asks the user to empty the crate. The books in it are the reminder.

### Take one book back

| Input | Result |
|---|---|
| Drag the book out of the crate | It is in the hand, as from a shelf. The user puts it on any shelf. On the cart, the usual rule holds: no book with a read or a line "Not finished". |
| Press the book | It rises by 60 mm. A paper strip looks out of its head, as a bookmark: the title, "3 reads, a private note", "Put it back on Poetry", and "Let it fall". |
| "Put it back on Poetry" | The shelves travel to the shelf (P-118), and the book flies to its old position |
| Escape, or a press beside it | The strip goes down, and the book sinks to its place |

The strip always names the place before the press.

| The old place | Where the book goes |
|---|---|
| The shelf is there | The same position, or the end when the shelf has fewer books now. A shelf is never full (P-025). |
| The shelf is gone, and its books went to another shelf | The end of that shelf |
| The shelf is gone, and it was empty | The strip has no "Put it back". It says "Its shelf is gone. Carry it to a shelf." (P-037) |
| The cart | The same position on the cart |

The book has its status, format, reads, "Not finished", private note, and "hidden" again. The server never lost them.

### The trapdoor

**The object:**

- The bottom of the crate is a row of narrow boards with hinges at the rear. Under them, the floor of the room has an opening with a dark shaft. The opening is a real hole in the
  floor, so no book passes through a solid (P-089).
- The camera looks at the front, so the bottom is never visible. The effect must come from the books, the slats, the tag, and the sound.
- A brass ring of 34 mm hangs on a short cord at the lowest slat, below the tag. It has the material of the other fittings and small marks of
  use. Its hit area is at least 44 px. In an empty crate, the ring is there and moves, but nothing opens.

| Step | Picture | Sound | Server |
|---|---|---|---|
| At rest | The ring hangs still | | |
| First pull: drag the ring 20 mm down, or press it | The boards open a gap. All books sink by 25 mm and lean on each other. The gaps between the slats get dark. The tag turns: "4 books will fall". The ring stays down. | Wood, a creak, a draft from below | None |
| Leave: Escape, a press beside the crate, another action, or the desk | The boards close, and the books rise. The tag turns back. | Wood | None |
| Second pull | The ring goes to its end and stays there until the server answers. Then the boards swing down. The books fall one after the other, from the left, with 60 ms between them. | A clack, then a dull thud from far below for each book | `EmptyCrate` with the IDs of the books that the first pull showed |
| After it | A counterweight pulls the boards up. The ring swings and rests. The tag says "Discarded". The floor looks as before. | A soft click | |

- The gap has no time limit. It stays open while the user thinks.
- The animation starts after the answer, so no book falls that the server still has. After a failure, the boards close, the books rise, and a problem paper has the reason.
- The two pulls are two gestures. A double click counts as the first pull only: the second one works after the books are at rest in the gap.
- A new book from another tab that comes during the gap isn't in the count. It doesn't fall. The tag turns, and the first pull starts again.

**One book alone:** "Let it fall" on the strip opens only the boards under this book. It sinks by 25 mm, and the words change to "Let it fall for good" and "Close the floor".
The second press drops it. The other books stay, then slide together.

### Keyboard and DOM mirror

| Element | Keys |
|---|---|
| The crate is a group with a list. Each book is a button: "Emma, Jane Austen. 3 reads, a private note. From the shelf Poetry." | Tab reaches the crate, and the arrow keys go through the books |
| A book | Enter opens its strip. Space takes it into the hand, as on a shelf. Delete does nothing: a key must not start a final step by accident. |
| The strip | A group with two buttons. The focus goes to "Put it back". Escape closes it. |
| The ring: "Empty the crate" | Enter is the first pull. The name changes to "Let 4 books fall for good", and the focus stays. Enter again is the second pull. A held key counts one time. Escape closes the floor. |
| After the second pull | The focus stays on the ring: "Empty the crate. The crate is empty." |
| A book on a shelf | Delete puts it into the crate, as today. The focus goes to the next book. |

Reduced motion: the gap and the fall are short fades at the same places, with the same two steps. Night: the tag follows P-105 and has no contrast
rule of its own, because it is a label of the room. The strip is a paper in front of the reader, so it keeps a contrast of 4.5. The shaft is never
completely black under the lamp, and dark at night.

### What becomes of "Give away"

P-063 chose a crate for books to give away. In the code, "give away" was only the name for a removal: the app never stored who got a book.

| | |
|---|---|
| Kept | The wooden crate, its place, the drag, the Delete key, the books that stand in it |
| Lost | The friendly meaning. A user who gives a book to a person now "discards" it. |
| Possible later | A record "given to Kim, May 2026" is a status or a line of the card and not a crate |

### The server state

**Today:** the client hides the book and holds the call for the time of the slip. Then `RemoveItem` deletes the row of `item` at once, with its reads and its private note
(`ON DELETE CASCADE`). Until then, friends still see the book. The undo calls nothing. When the page closes in that time, the book stays in the library. The edition and the
cover file in `catalog` always stay, also for a book by hand with an own picture.

**New:** the row of `item` stays, with a third place. So the reads, the opinion, the note, and the ID stay without a copy.

`V10__crate.sql` has this and one more rule: an item from a shelf has a status. So the status tells the two reasons for a missing old shelf apart.

```sql
ALTER TABLE item
    -- True: the item is in the crate. Then shelf_id is NULL, and position is the place in the crate.
    ADD COLUMN crated boolean NOT NULL DEFAULT false,
    -- Where the item was. NULL: it was on the cart, or its shelf is gone. An item from the cart has no status.
    ADD COLUMN crated_from_shelf_id uuid,
    ADD COLUMN crated_from_position integer CHECK (crated_from_position >= 0),
    ADD CONSTRAINT item_crated_has_no_shelf CHECK (NOT crated OR shelf_id IS NULL),
    ADD CONSTRAINT item_crated_from CHECK (crated = (crated_from_position IS NOT NULL) AND (crated OR crated_from_shelf_id IS NULL)),
    ADD FOREIGN KEY (account_id, crated_from_shelf_id) REFERENCES shelf (account_id, id) ON DELETE SET NULL (crated_from_shelf_id);
```

Three existing constraints change in the same migration:

| Constraint | Change |
|---|---|
| `UNIQUE NULLS NOT DISTINCT (account_id, shelf_id, position)` | Add `crated`. Without it, the crate and the cart share their positions. |
| `item_status_on_shelf_only` | A crated item can have a status or none |
| `item_opinion_on_shelf_only` | A crated item can have an opinion |

`UNIQUE (account_id, edition_id)` stays. An edition in the crate can't be added a second time.

**The calls:**

| gRPC in `library` | Route of the gateway | Rules |
|---|---|---|
| `PutInCrate(item_id, expected_crate_ids)` | `POST /api/v1/library/crate/items` | `FAILED_PRECONDITION` when the crate has other books than the client knows. Then the capacity of the client is right. The gateway answers 409 with the new code `CRATE_CHANGED`. |
| `MoveItem`, as today | `PUT /api/v1/library/items/{id}/place` | It accepts an item in the crate. A book with a status keeps it. A book without one gets "Unread" on a shelf. The rule for the cart stays. |
| `EmptyCrate(item_ids)` | `POST /api/v1/library/crate/empty` | It deletes exactly these items. One of them isn't in the crate: `FAILED_PRECONDITION`, and nothing is deleted. One book alone is a list with one ID. |
| `RemoveItem` | `DELETE /api/v1/library/items/{id}` | It accepts only an untouched item on the cart, for the bag of the friends: no read, opinion, private note, crossed-out line, or progress, also in the seasons of a series. A format, a copy, a crop, or "hidden from friends" doesn't count. The rule is the same in each wing. Another item: `FAILED_PRECONDITION`, and `ITEM_NOT_NEW` at the gateway. |

- All other calls for a crated item fail with `FAILED_PRECONDITION`: status, format, opinion, note, hidden, and reads.
- `DeleteShelf` with a target also changes `crated_from_shelf_id` to the target.
- `DeleteCustomStatus` changes the crated books too. `itemsWithStatus` does this already.
- The server doesn't know the thickness of a book: the size is in `catalog`. So the client checks the capacity. The server has only a safety limit of 64 books (`CRATE_MAX_BOOKS`), with the error `CRATE_FULL`.
- `PutInCrate` and `MoveItem` increase the sharing counter. `EmptyCrate` doesn't (`isOnlyForOwner`), because a friend sees no difference.

**The JSON of the library:**

- `Library.crate: List<CratedBook>` with the item and `from`. `from` is the target for the move back, or `null` when the shelf is gone. `LibraryChange.crate` is the complete list, or `null` without a change.
- Crated books are **not** in `Library.items`. So each count, search, and layout of today stays right. An old tab ignores the unknown field (`ignoreUnknownKeys`)
  and sees a library without these books.
- `Library.with` must keep the editions of the crated books. Today it drops each edition without an item.

**Who sees what:**

| Reader | With a book in the crate |
|---|---|
| A friend's visit | The book isn't there: no gap and no number, as for a hidden book. `VisibleItems.isVisible` gets `crated = false`. Without it, a crated book counts as a book on the cart. |
| A friend who has the book open | It goes away at the next refresh of the visit, as after a removal today |
| A friend's copy in progress | `GetSharedItem` answers `NOT_FOUND`, "This library doesn't show this book." This is the same answer for a hidden, a crated, a deleted, and an unknown book (P-046). The copy goes on without the cover (`CopyKind.ADDED_WITHOUT_COVER`). |
| The numbers of the owner | Without the crate, also `reviewCount` in `Sharing.kt` |
| The card catalog | "This book is in the crate", with "Take it out" beside the choice of the place. It moves the old book with its card. The app never does this without the press. |
| A list of ISBNs | The line ends as "In the crate". Nothing moves. |
| The own copy of a friend's book | "You have this book. It is in the crate." |
| The import | A crated book still counts as placed. It is "Removed here" after it fell. |
| The deletion of an account | `FindUsedRecords` counts crated books, because it reads all rows |

**Deleting for good:** `EmptyCrate` deletes the item with its reads, notes, and crossed-out lines. The edition stays in `catalog`, also one by hand with its cover (P-128).

## 4. The other ways back

### Crossed-out lines of the card and of the note

**Look:** a line that is crossed out stays at its place in the order of the card. The ink is faded, with one stroke through it. It is always one line high: the date and the start of the review. The
circle of the rating is faded too, and the other numbers aren't there. The contrast of the faded ink is at least 3. The line has no effect on the sticker, on the sorting, or on the latest read.

| Step | What happens | Call |
|---|---|---|
| "Cross out" in the form of a line, as today | The stroke of today. The line gets faded and closes to one line. | `POST /reads/{id}/cross-out` |
| Press the crossed-out line | It opens to its full text, with "Write it again" and "Rub it out" | None |
| "Write it again" | The stroke goes away, and the ink gets dark | `POST /crossed-out/{id}/restore` |
| "Rub it out", first press | A rubber comes from below the window, rubs the date once in each direction, and waits on the pocket. The words change to "Rub all of it out" and "Leave it". | None |
| Second press | The rubber goes over the text, row by row, in at most 4 strokes. Its crumbs fall, and a smear stays. After the rubber is away, the lines below move up. | `DELETE /crossed-out/{id}` |
| "Leave it", Escape, or each other action after the first press | The date gets its ink back, and the rubber goes away | None |

- **"Not finished":** the same. The card has space for one such line that isn't crossed out. When a new one exists, "Write it again" exchanges the two.
- **The private note:** "Cross out" strikes the text on the open note. The note in the pocket has its title in pencil, as a blank one. The note stays open, and the next text starts above the old
  one. "Write it again" exchanges the two texts. The two steps of the rubber are the same.
- **On the cart:** a book with only crossed-out lines can go to the cart. "Write it again" then says "Put the book on a shelf first."
- **The status:** crossing out a read doesn't change it, as today.
- **A long card:** when more than two crossed-out lines are above the newest read, the card shows one row for them when the book opens: "4 crossed-out lines". A press
  shows them until the book closes. So the free line and the newest read are visible without a scroll (P-097).
- **A full card:** a book keeps at most 50 crossed-out lines (`CARD_MAX_CROSSED_OUT_LINES`). Then the app says: "This card has 50 crossed-out lines. Rub one of them out first."
- **Keyboard:** each crossed-out line is a button: "Crossed out: read of May 2024, rating 9. Better the second time. Write it again, or rub it out." After "Rub all of it out", the focus goes to the next line.

**A text from another device:** `UpdateRead`, `SetOpinion`, and `SetPrivateNotes` have the field `shown` with the values that the form showed at its start. When the stored values are different from them and from the
new ones, the server keeps them as a crossed-out line in the same transaction.

```sql
-- Only the owner reads them. The filter for friends must not use this table.
CREATE TABLE crossed_out_line (
    id             uuid PRIMARY KEY,
    item_id        uuid     NOT NULL REFERENCES item ON DELETE CASCADE,
    kind           text     NOT NULL CHECK (kind IN ('READ', 'OPINION', 'NOTES')),
    date           text COLLATE "C",
    rating_quarters smallint CHECK (rating_quarters BETWEEN 4 AND 40),
    text           text CHECK (text <> ''),
    -- The order of the read before. A restored read gets it again.
    read_sequence  bigint,
    sequence       bigint   NOT NULL GENERATED ALWAYS AS IDENTITY
);
```

- An own table is safer than a mark on `read`. The filter, the hash, and the count for friends stay unchanged, and a forgotten condition can't show a
  crossed-out review to a friend. `private_notes` has the same reason.
- The API has `LibraryItem.crossedOut`. The types for friends have no place for it.
- A row never changes, and each crossing makes a new ID. So the ID is the check of what the user saw, and the delete needs no expected values.
- A change of `NOTES` lines doesn't increase the sharing counter, as for the notes. "Rub it out" doesn't increase it for any line, as for emptying the crate.

### Old labels

**Look:** a brass ring with a loop of twine on the wall, beside "New shelf": above it where the bell leaves space, and below it otherwise (`ringPlace.ts`). It holds the paper labels of removed shelves, at most 10. The newest one is in front. Without a label, the ring isn't there. It
comes with the first label (P-038).

| Step | What happens |
|---|---|
| "Take the shelf away", then a shelf for its books, as today | The books fly to the end of that shelf. The label goes to the ring. |
| Press the ring | The labels fan out: "Poetry, 12 books". Each has "Hang it up again" and "Throw it away". |
| "Hang it up again" | The shelf returns to its old position in the bookcase. The books that the user didn't move since then fly back, in their old order. |
| "Throw it away", two presses | The first press bends the label. The second one tears it, as the card of a friend (P-109). No book is lost. |
| The ring has 10 labels | The app refuses the next removal of a shelf with books: "The ring is full. Throw an old label away first." |

- **Which books come back:** a book that still stands where the removal put it. A move by hand, the crate, and a removal end this. A tidy-up, a new status, and a removal of the shelf that got
  the books don't. A book that was in the crate already stays there, and its old place is the shelf again.
- **An empty shelf** leaves no label and needs no space on the ring.
- **By hand:** the user can drag the newest label from the ring to a place in the bookcase. The shelf comes back there.
- **Database:** the tables `old_shelf` and `old_shelf_item`. The first draft had columns in `item`. Own tables are safer: no query for friends reads them, and a forgotten condition can't show
  them.
- **API:** `Library.oldShelves` with the IDs of the books, `RestoreShelf`, and `DeleteOldShelf`. `DeleteShelf` stores the old shelf when it had books. Each call has the IDs of the labels that
  the client knows. With other ones, nothing changes (`OLD_SHELVES_CHANGED`).
- **IDs:** a label has a new random ID, and the shelf gets it when it comes back.
- **Friends:** they see only the shelves and the books at their places. An old label isn't a part of the filter.
- **Keyboard:** the ring is a button that opens a list. The label editor gets no new control.

### Cut ribbons

- The ribbon card already asks which status the books get. After it, the cut ribbon lies at the foot of the ribbon card, with its name and the number of its books.
- "Sew it on again" gives the status back to the books whose status nobody set since, also when the user set the same one again. "Throw it away" needs two presses.
- **Database:** the tables `cut_status` and `cut_status_item`, for the same reason as `old_shelf`. The books get the replacement in the usual columns, so the filter for friends doesn't change.
- A cut status stays also without books. It doesn't count for the limit of own statuses. At the limit, "Sew it on again" shows the reason of today. An account has at most 20 cut statuses.
- **API:** `DeleteCustomStatus` cuts, `RestoreCustomStatus` and `DeleteCutStatus` are new. `Library.cutStatuses` has the list.

### "As it was" on the duster

- After a tidy-up, the duster has a sixth tag over this shelf: "As it was". It brings back the last order that the user made by hand.
- Two tidy-ups in a row keep the order from before the first one.
- The rule in one sentence: the duster remembers the order that you made by hand until you change the shelf by hand again. So a book that moves, comes, or leaves ends it. The tag goes away.
- A tidy-up that gives the order by hand again stores nothing.
- **Database:** `item.hand_position`. `ReorderShelf` sets it when the shelf has none. A move, an addition, and a removal on the shelf clear it for the shelf. No query for friends reads it.
- **API:** `Shelf.handOrder`, the order itself, and `RestoreShelfOrder(shelf_id)`. A friend gets only the present order.
- **Keyboard:** the tag is one more button in the group of the tags.

### New books, moved shelves, and copies

- **New book:** the shelves travel to its place (P-118), and the room announces "On the shelf Poetry: Emma" when the library has the book. There is no paper.
- **List:** the room announces "On the shelf Poetry: 24 new books." when the last book left the drawer. The card says how many books are in, and it keeps the lines without a book. It doesn't show the place of each book (`D-WB7-1`). Nothing blocks the next book.
- **Moved shelf:** the announcement names the shelf before the old place: "Poetry is now after Travel. It was after History." The first place has its own words: "It was the first shelf." The words are the same for a drag and for "Earlier" and "Later".
- **Moved book:** the announcement names the old place: "Emma is on Poetry, position 2 of 9. It was on Travel, position 4 of 7." This replaces a mark for a keyboard user.
- **Copy from a friend:** a press on a copy in the bag will take it out and call `RemoveItem`. `CopyViewModel.takeBack` is ready for it. The server refuses the call for a book with a read, an opinion, a note, a crossed-out line, or a place on a shelf.

### Problems

`ProblemSlip` is the paper of the old slip, with the reason, "Try again", and "Put away". `useProblem` chooses which problem it shows: first the one of what friends see, then the one of the book, then the one of a shelf, then the one of the ring of old labels.

- **No time limit.** The slip stays until the user answers it, or until the same action works. While the user is at the desk, reads the letters, or visits a friend, it waits below the window. Only a refused tick for what friends see comes in front of a letter too.
- **"Try again"** is there when the reason can pass: no connection, no answer, a busy server, or an unknown result. The view model loads the library first and doesn't send a change that the server saved already. A refusal has only "Put away", because it would fail again.
- **A torn label or ribbon** has no "Try again". Nothing brings it back, so each try needs its two steps.
- **The other places for a problem** stay: the pinned note for a moved book, a tidy-up, and the crate; the card of the catalog; the label that the user types on; and the slip at the address book.

## 5. What gets removed

| Area | Removed |
|---|---|
| `shared/client` | `UndoStore` with `takeBack`, `UndoState`, `UndoViewModel`, `JsUndoViewModel` |
| `web/src/world` | `slipTime.ts`; `UndoSlip.tsx` with its line of ink; `useSlip.ts`; `lastMove` in `useLabels.ts`; `added` and `takeBack` in `useCatalog.ts`; the motion of a book back into its drawer in `Engine`, `ItemField`, and `Actor` |
| Tests | `UndoViewModelTest`; the 8 seconds in `slips.spec.ts`, which now tests the slip about a problem; the undo cases of the other tests |
| Decisions and debt | T-134 is out of date, the 8 seconds of P-063 and P-064 too, and the part of T-122 about the own 8 seconds. `D-B3-4` is done. The coordinator changes these rows. |
| Other designs | `friends-room.md`: the slip beside the bag. `library-model-2.md`: "the undo slip brings it back". `import-sync.md`: "Undo" after a bulk action stays, on the packing list and without a time limit. |

**What a user loses:**

| Loss | Is the new way enough? |
|---|---|
| One press for a wrong move of a shelf | Yes: Escape cancels a drag that isn't finished, and the announcement has the old place. |
| One press for a whole wrong list | No, until the delivery crate exists. The user carries the books into the crate, about 7 at a time. A list on a new, empty shelf makes this easier. |
| A quick "oops" beside the hand | The way back is now at the object. It takes a little longer, but it never goes away. |
| A card without old lines | The user rubs lines out by hand |

## 6. Build steps

Each step is for one agent. "Size" compares the steps with each other: S, M, or L.

| Step | Content | API and database | Tests | After | Size |
|---|---|---|---|---|---|
| 1. Crate on the server. **Done.** | The third place, the calls, the filter for friends, `CrateShape` and `CrateLayout`, the in-memory gateway. The app doesn't change. | Migration for `crated`, `PutInCrate`, `EmptyCrate`, `MoveItem` from the crate, `CRATE_CHANGED` | Migration with data. Each call on a crated item. `RandomOwner` puts books into the crate, so the property tests prove that friends see no difference to a deleted book. The conformance test of the two gateways. | – | M |
| 2. Crate object. **Done.** | The wide aisle, the deep crate, the ring, the boards, the hole in the floor, the tag with its sides, the strip, the sounds. Shown only through the test hook. | None | Collisions for a full crate, the fall, a book of 262 mm height, and a book of 300 mm width. Both lamp states. Zero frames at rest. | – (parallel with 1) | L |
| 3. Crate in use. **Done.** | A removed book goes into the crate for good. Refusal, take back, both pulls, one book alone, keyboard, mirror, the card catalog and the copy with a crated book. The slip for books ends here. | None | View models: full, changed on another device, an unknown result of the second pull. Browser: remove, reload, take back, empty. | 1, 2 | L |
| 4. Crossed-out lines. **Done.** | Card and note, the rubber, the text from another device. The slip for lines and notes ends here. | Migration for `crossed_out_line`, cross out, restore, delete, the field with the expected values | A friend never gets a crossed-out line. Two devices write one line. The order after a restore. | 1 | L |
| 5. Old labels and cut ribbons. **Done.** | The ring, the foot of the ribbon card. The slip for shelves and statuses ends here. | Migration for `old_shelf`, the cut status, their calls | A book that the user moved stays. The full ring. The limit of the statuses. | 1. Parallel with 4 when the migrations have fixed numbers. | M |
| 6. "As it was". **Done.** | The sixth tag of the duster | Migration for `hand_position`, `RestoreShelfOrder` | Two tidy-ups in a row. A move between them. | 1. Parallel with 4 and 5. | S |
| 7. The slip goes away. **Done.** | New books, moved shelves, and copies without a slip. `ProblemSlip`. Section 5. The docs. | `RemoveItem` only for an untouched book on the cart | No timer in the room code. Each problem still has its paper. | 3, 4, 5, and the bag of the friends | M |

Step 8, the clean-up of the catalog after a fall, went away with P-128.

- Steps 4 to 6 change `Libraries.kt`, `library.proto`, and `LibraryApi`. Give each one its migration number before the start, and merge them one after the other.
- Without questions 5, 6, or 7, the step or a part of it falls away. Then the action has no way back, and the slip still goes.

## 7. Risks

| Risk | What the design does |
|---|---|
| **The second pull hits a book that the user didn't see** | `EmptyCrate` has the list of the first pull. A book from another tab stays. |
| **Two devices:** one takes a book back, and the other one empties the crate | The call fails completely, the library loads again, and the tag shows the new number |
| **Two devices fill the crate at the same time** | `expected_crate_ids` stops the second one. Its book goes back to its place. |
| **An open book goes into the crate, or falls, on another device** | The room sees it at the next load or at the next save. The book closes, and the slip says why. The can of a film does the same. A text that the reader didn't save is on the card again when the book comes back from the crate. |
| **The books in the crate change on another device** | The room sees it at the next load (`catchUp`). Books that fell sink, and books that returned fly to their places. |
| **An unknown result of the second pull** | The library loads again. The app never sends the call a second time by itself. |
| **The size of a book grows in the crate**, for example after a new lookup | The books can need more space than the crate has. The crate is then "Full", and the last book lies across the heads of the others until one leaves. |
| **An import** | It never puts a book into this crate. It has its own delivery crate (P-072). |
| **The session ends with a full crate** | Nothing happens. The books are on the server. The next sign-in shows them. |
| **A shared computer** | The next reader doesn't see the crate. The room clears it with the library. |
| **The page closes** | A removal is sent at once, so the 8 seconds in which a removal could get lost are gone |
| **A friend sees a crated book** | One predicate in `VisibleItems` and one in `Sharing.kt` decide it. The property test of step 1 must fail without each of them. |
| **A backup** | A book that fell is still in the older backups. The docs of the backup must say it. |
| **A small crate annoys the user** | With about 7 books, a user who removes 50 books empties it 7 times. Show the crate at a demo before step 3 ends. |
| **The wide aisle moves the cart, the lamp, and the camera** | All places come from `room.ts`. The pictures of the browser tests and the framing at narrow windows need a new check. |
| **Old lines make a card long** | Each one takes one line, and the card already slides |
