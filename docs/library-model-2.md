# Library model 2

Status: proposal for the packages L1 (model) and L2 (room). The open product choices are in
[Questions for the stakeholder](#questions-for-the-stakeholder). This document uses the first option of each question.

The IDs in parentheses point to the [decision log](DECISIONS.md).

## Overview

| Decision | Change in the model |
|---|---|
| P-067 | A rating is a number from 1 to 10 in steps of 0.25. All layers carry it as a number of quarters, from 4 to 40. |
| P-069 | The date of a read is optional. A read without a date is older than all reads with a date. |
| P-076 | A library item can have an **opinion**: a rating and a review without a read. |
| P-075 | An item can have **private notes**. No friend path has a field for them. |
| P-064 | A new read starts with the date of today. A date such as `3/4/2015` has the order of the browser's locale. |

Terms:

| Term | Meaning |
|---|---|
| Read | One time that the user finished the book (P-018). A date, a rating, and a review, all optional. |
| Opinion | The rating and the review of a book that the user didn't finish. At most one for each item. |
| Private notes | One text for each item that only the owner reads |
| Crossed-out line | A read, an opinion, or a private note that the user crossed out (P-125). It isn't one of them any more, so no rule of this document counts it. |
| Shelf rating | The one rating that the sticker shows and the tidy-up action uses |

## Model

### Rating

A rating is an integer count of quarters. 8.75 is 35. The valid values are 4 to 40.

| Layer | Form |
|---|---|
| `shared/domain` | `Rating`, a value class over `quarters: Int` |
| Contracts | `optional int32 rating_quarters` |
| Database | `rating_quarters smallint`, with a check for 4 to 40 |
| JSON | `"ratingQuarters": 35` |
| View models for the web app | `RatingView` with `quarters` and `text` |

Reasons for the integer:

- Each value from 4 to 40 is a valid rating, so one range check is complete. A decimal type needs a second check for the
  step, in each layer and in the check of another instance.
- Equality, order, and the hash of the visible library are exact without a rule for `8.5` and `8.50`.
- The form is the same in all layers, so no layer converts it.

The name has the unit. A reader of `rating = 35` can take it for a wrong rating, and a reader of `rating_quarters = 35`
can't.

| Rejected | Reason |
|---|---|
| `double` with the value 8.75 | It is exact for quarters, but the type also permits 8.3. |
| `numeric(4,2)` in the database | Protobuf has no such type, so the mapping needs a conversion. |
| Hundredths: 875 | Most values in the range are invalid. |

`Rating` makes the text for the user in one place, so the sticker, the card, and the screen reader show the same text:
`8`, `8.25`, `8.5`, `8.75`. The text has no zeros at the end and always has a point.

```kotlin
/** A number from 1 to 10 in steps of 0.25. */
@JvmInline
value class Rating private constructor(val quarters: Int) : Comparable<Rating> {
    companion object {
        const val MIN_QUARTERS = 4
        const val MAX_QUARTERS = 40
        fun ofQuarters(quarters: Int): Validation<Rating>
    }
}
```

**Existing ratings.** The migration multiplies each stored rating by 4. No instance is deployed, so the contracts and the
JSON types replace the old field and have no second one.

**Between instances.** `SharedRead.rating` in `artlibrary.federation.v1` becomes `rating_quarters` with the same field
number. The contract isn't frozen before the first release with federation. The reader handles a value outside 4 to 40 as
"no rating", as it does for each wrong single value. The table in `v1.txt` and the limits in `FederationContractTest`
change, so the change needs a row in the decision log.

### Reads without a date

- `date` is absent when the user doesn't know the date. A year is still a date (P-024).
- A read can have no value at all: the user read the book and knows nothing else.

The order of the reads, newest first:

1. Reads with a date, the newest date first. For equal dates, the read that was added last is first.
2. Reads without a date. The read that was added last is first.

| Use | Result |
|---|---|
| Latest read | The first read in this order. A read without a date is the latest one only when no read has a date. |
| Library card | The card lists the oldest read first, so the lines without a date are at the top. |
| Tidy-up by date | A book without a dated read is after all books with one, in the order of the authors (T-050). A book without a read has the same place. |
| Update of a read | A read that loses its date moves to the reads without a date. |

Postgres puts null values first in a descending order. So each query that orders reads needs `NULLS LAST`. All queries use
one shared order in the code of `library`: the own library, the items for friends, and the hash of the reads for friends.

### Opinion

The opinion is a part of the item, not a read.

| Option | Result |
|---|---|
| **On the item (recommended)** | One rating and one review. A read stays "a finished book" (P-018) in all code that counts, orders, or shows reads. |
| A read of the kind "not finished" | It can have a date, and an item can have several. Each user of `reads` must filter the kind: the latest read, the number of reads, the date sort, the status after a new read, and the import. |

Rules:

1. Only an item on a shelf has an opinion. A wishlist item has no rating and no review.
2. An opinion has a rating, a review, or both. Without both, the item has no opinion.
3. The status doesn't change with the opinion, and each status permits one.
4. A move to the cart is rejected when the item has an opinion, as for reads (T-041). The move would delete the text of
   the user.
5. A new read doesn't change the opinion. It stays on the card as its first line, and the user can change or remove it.
6. The service accepts an opinion for an item with reads. The card offers a new opinion only for a book without reads.

Rule 6 is necessary for the order of changes: an import, an undo, or another device can add the read first.

**Shelf rating.** One function in `shared/domain` has the rule:

| Reads of the item | Shelf rating |
|---|---|
| None | The rating of the opinion |
| One or more | The rating of the latest read. When the latest read has no rating, the item has no shelf rating. |

- An older rating never takes the place of a missing one. This is the rule of P-027 for reads.
- The sticker, the tidy-up by rating, and the sticker in the room of a friend use this function.
- `ShelfBook.latestRating` becomes `shelfRating`.

**What friends see.** The switches of P-043 apply:

| Switch | Off |
|---|---|
| Ratings | The opinion has no rating |
| Dates | No effect, because an opinion has no date |
| Reviews | The opinion has no review |

- When no visible value is left, the friend gets no opinion at all. A mark such as "an opinion exists" would show a hidden
  value.
- The status is visible (P-044 hides the complete book), so a friend sees "Dropped" also with both switches off.
- `SharingSettings.review_count` also counts the reviews of opinions, because the app shows this number before the first
  friendship.

### Private notes

| Rule | Value |
|---|---|
| Size | At most 10,000 characters, counted as for a review |
| Text | Trimmed, with its line breaks. A blank text crosses the notes out (P-125). |
| Place of the item | A shelf or the cart. Imported "to-read" books can have notes, and they go to the cart (P-071). |
| Move | A move in both directions keeps the notes. |
| Delete | The delete of the item deletes the notes. |
| Storage | An own table `private_notes`, not a column of `item` |
| Two devices | The last text wins. A text that the writer never saw stays as a crossed-out note, as for a review. |

The own library has the notes in `Item`, so the room needs no second call.

**Why no friend path can return them:**

| Barrier | Check |
|---|---|
| The types for friends have no field for them: `SharedOutline`, `SharedItem`, `SharedRead`, and `SharedOpinion` in `sharing.proto`, all of `artlibrary.federation.v1` and `artlibrary.friends.v1`, and the `Visited` types of the HTTP API | A test walks through the descriptors of all messages that these calls return and fails on a field with `private` or `note` in its name. |
| The filter `VisibleItems` selects from a fixed list of columns. The notes are in a table that the package `library.sharing` doesn't import. | A test reads the source files of the package and fails on `PrivateNotes`. |
| The hash of an item covers only visible values | The library with notes and the same library without notes give equal bytes and an equal `version`. |
| The filter runs in the instance of the owner | A test sets a marker text as the notes of each item. It reads all friend calls with all 16 combinations of the switches and looks for the marker in the raw bytes. |
| Logs and traces | The marker is also in `TelemetryPrivacyTest`. |

- `SetPrivateNotes` returns a `LibraryChange` with a new revision for the devices of the owner. The sharing counter and the version stay the same, so
  a running visit continues without a comparison. With a new counter, a friend who repeats an old page token reaches the limit of the comparisons,
  and so finds out that the owner saved a note.
- The copy of a book to the wishlist of a friend (P-060) takes the edition only.
- A private book of a source gets `hidden = true` in the call that creates it. A second call would leave a moment in which
  friends see the book.

### Dates that the user types

`parseTypedDate` gets the order of the day and the month as a parameter, because `shared/domain` has no access to the
browser (T-021).

```kotlin
enum class DateOrder { DAY_FIRST, MONTH_FIRST }

fun parseTypedDate(text: String, order: DateOrder): Validation<PartialDate>
```

| Text | Rule |
|---|---|
| `3/4/2015`, `3-4-2015` | The order of the locale decides. The error "This date has two meanings" doesn't exist any more. |
| `14/3/2015`, `3/14/2015` | The number above 12 is the day, in each locale. |
| `03.04.2015` | The day is first, in each locale. |
| `2015/03/04`, `March 2015` | No change |

- The web app gets the order from `Intl.DateTimeFormat(navigator.language).formatToParts`: the first one of `day` and
  `month`. A locale with the year first, for example Japanese, gives `MONTH_FIRST`.
- The note below the date field shows the date in words, so the user sees how the app reads the text.
- The publication date in the manual entry of a book uses the same parameter.

**The date of today.** The web app gives the local date of the browser to `writeEntry`, because the server and the view
models don't have the time zone of the user. When a new line has only this date and the user puts the book back,
the app forgets the line. Otherwise the line opens days later with an old date.

## Contracts

These are drafts. The names of the calls for friends are the ones of the branch of F10, which reads a visible library in
parts (P-066).

`library.proto`:

```proto
service LibraryService {
  // Sets or deletes the rating and the review of a library item without a read. The reads and the status stay.
  //
  // Changes: the item.
  //
  // Errors:
  // - INVALID_ARGUMENT: the rating or the review is not valid.
  // - NOT_FOUND: no item of the account has the ID.
  // - FAILED_PRECONDITION: the item is on the cart.
  rpc SetOpinion(SetOpinionRequest) returns (SetOpinionResponse);

  // Sets or deletes the private notes of an item. An item on the cart can have notes.
  //
  // Changes: the item.
  //
  // Errors:
  // - INVALID_ARGUMENT: the text is not valid.
  // - NOT_FOUND: no item of the account has the ID.
  rpc SetPrivateNotes(SetPrivateNotesRequest) returns (SetPrivateNotesResponse);
}

message Item {
  // Fields 1 to 8 stay. The comment of `reads` gets the order of the reads without a date.
  // Absent for each item on the cart.
  optional Opinion opinion = 9;
  // At most 10,000 characters. Only the owner gets them. Don't add them to a type in sharing.proto.
  optional string private_notes = 10;
}

message Opinion {
  // 4 to 40: the rating times 4.
  optional int32 rating_quarters = 1;
  // At most 10,000 characters.
  optional string review = 2;
}

message ReadContent {
  // `2015`, `2015-03`, or `2015-03-14`. Absent: the user doesn't know the date.
  optional string date = 1;
  // 4 to 40: the rating times 4.
  optional int32 rating_quarters = 2;
  optional string review = 3;
}

message SetOpinionRequest {
  string account_id = 1;
  string item_id = 2;
  // Absent, or without a rating and a review: deletes the opinion.
  optional Opinion opinion = 3;
}

message SetPrivateNotesRequest {
  string account_id = 1;
  string item_id = 2;
  // Absent or blank: deletes the notes.
  optional string private_notes = 3;
}
```

`MoveItem` returns `FAILED_PRECONDITION` when the target is the cart and the item has reads or an opinion.

`sharing.proto` and `federation/v1/shared_library.proto` get the same two changes:

```proto
message SharedItem {
  // The fields of today stay. The number is the next free one of each file.
  // Absent: no opinion, or the switches hide all its values.
  optional SharedOpinion opinion = 6;
}

message SharedOpinion {
  // 4 to 40. Absent: no rating, or the owner hides the ratings.
  optional int32 rating_quarters = 1;
  // At most 10,000 characters. Absent: no review, or the owner hides the reviews.
  optional string review = 2;
}

message SharedRead {
  // Absent: the read has no date, or the owner hides the dates.
  optional string date = 1;
  // 4 to 40.
  optional int32 rating_quarters = 2;
  optional string review = 3;
}
```

- `GetSharedOutline` has a hash for each item. The hash must cover the opinion. Otherwise a friend keeps an old rating,
  because the `version` doesn't change.
- The size of an opinion counts for the byte limit of `GetSharedItems` and of a page.
- With the dates off, a read without a date looks the same as each other read. The order of the reads stays visible, as
  today.

HTTP:

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `PUT /library/items/{itemId}/opinion` | `OpinionRequest(ratingQuarters, review)` | `LibraryChange` | 404 `NOT_FOUND`, 409 `CONFLICT` for an item on the cart |
| `PUT /library/items/{itemId}/private-notes` | `PrivateNotesRequest(text)` | `LibraryChange` | 404 `NOT_FOUND` |

`LibraryItem` gets `opinion` and `privateNotes`. `VisitedItem` gets only `opinion`. `BookRead.date` and `ReadRequest.date`
become nullable.

## Migrations

Each step of L1 has one migration of the `library` database. The numbers are the next free ones at the time of the merge.

Rating:

```sql
ALTER TABLE read DROP CONSTRAINT read_rating_check;
ALTER TABLE read RENAME COLUMN rating TO rating_quarters;
UPDATE read SET rating_quarters = rating_quarters * 4;
ALTER TABLE read ADD CONSTRAINT read_rating_quarters_check CHECK (rating_quarters BETWEEN 4 AND 40);
```

Date:

```sql
ALTER TABLE read ALTER COLUMN date DROP NOT NULL;
DROP INDEX read_order;
CREATE INDEX read_order ON read (item_id, date DESC NULLS LAST, sequence DESC);
```

Opinion:

```sql
ALTER TABLE item
    ADD COLUMN opinion_rating_quarters smallint CHECK (opinion_rating_quarters BETWEEN 4 AND 40),
    ADD COLUMN opinion_review          text CHECK (opinion_review <> ''),
    ADD CONSTRAINT item_opinion_on_shelf_only
        CHECK (shelf_id IS NOT NULL OR num_nonnulls(opinion_rating_quarters, opinion_review) = 0);
```

Private notes:

```sql
-- Only the owner reads them. The filter for friends must not use this table.
CREATE TABLE private_notes (
    item_id uuid PRIMARY KEY REFERENCES item ON DELETE CASCADE,
    text    text NOT NULL CHECK (text <> '')
);
```

## In the room

### The stamp for quarters

Today the line that the user writes has the printed numbers 1 to 10. The user presses a number, and the rubber stamp comes
from its pad and prints a red ring around the number.

| Mechanism | How it works | For | Against |
|---|---|---|---|
| **A. Quarter wheel on the stamp (recommended)** | The stamp has a small brass wheel with four faces: `.00`, `.25`, `.50`, `.75`. A turn of the wheel clicks to the next face. A press on a number prints the number with the face. | A library has such stamps for dates. A whole rating stays one press. The wheel shows that quarters exist. It works with a click, a touch, the mouse wheel, and keys. | A quarter needs a second action. |
| B. Sliding along the scale | The scale has three short marks between two numbers. The user holds the stamp, slides it along the scale, and it stops at each mark with a click. | One movement for each value. | 37 places on 60 mm. One place is about 5 pixels wide on a laptop, too small for a finger. |
| C. Quarter turn of the stamp | The user presses a number and holds. While the stamp is down, a turn of the hand prints another quarter. | The most physical gesture. | Nothing shows the gesture. A keyboard and a touch screen need another way. |

Details of A:

| Action | Result and animation |
|---|---|
| Press a number | The stamp falls on the number and prints. The wheel keeps its face. |
| Turn the wheel before the first press | The wheel clicks to the next face. Nothing is printed. |
| Turn the wheel after a press | The wheel clicks. The stamp then falls again on the same number, and the new print replaces the old one. During fast turns, the stamp waits for the last face. |
| Press the stamped number again | The print fades, and the line has no rating. This is the behavior of today. |
| Press 10 | The wheel turns back to `.00` and the stamp prints 10. On 10, the wheel moves a little and springs back, because no rating is above 10. |
| Remove the rating | The wheel turns back to `.00`, so the next whole rating is one press again. |
| Open a new line | The wheel is on `.00`. For an existing line, it has the face of the rating. |

- **Form.** The wheel is a brass drum at the back of the round foot. Two brass cheeks hold it, and a window shows one
  engraved face. Two toothed rims are at its sides. The stamp leans on its pad, so the window looks at the reader, and
  the handle doesn't cover it.
- **Place.** The stamp waits on the ink pad, at the pocket of the card. The complete stamp on its pad is the target for the
  wheel, about 69 × 55 pixels in a window of 1150 × 650. The small wheel alone is too small for a finger.
- **Print.** Each rating prints the round ring around the printed number. The ring is thin, and a thick arc shows the
  quarters, as on the sticker: one quarter of the ring for each 0.25, clockwise from the top. The form, the saved line, and
  the sticker draw the same path (`ringFill`), so nothing jumps. The card doesn't print the text `8.75`. The names in the
  DOM have it.
- **Direction of the wheel.** Clicks go forward: `.00`, `.25`, `.50`, `.75`, `.00`. The mouse wheel and a drag go in both
  directions. The wheel never changes the number.
- **Keyboard.** A digit stamps its number, and `0` stamps 10. The left and right arrows move between the numbers. The up
  and down arrows turn the wheel.
- **Screen reader.** Two groups: "Rating" with ten numbers, and "Quarter" with four faces. After each stamp and each turn,
  the form announces "8.75 of 10", or the face of the wheel when the line has no rating.
- **Sound.** The wheel has a short click, and the stamp has its sound of today.
- **Reduced motion.** The wheel and the print change at once.

### The sticker on the spine

The sticker shows the whole part of the rating as a number, with a ring around the number (P-083). The filled part of the
ring shows the quarters.

| Rating | Ring |
|---|---|
| Whole, such as 8 | A thin empty ring |
| 8.25 | One quarter of the ring is filled |
| 8.5 | One half of the ring is filled |
| 8.75 | Three quarters of the ring are filled |

- Each sticker has the ring, so all stickers have one shape and one size.
- The fill starts at the top and goes clockwise.
- The ring takes the place of the red frame. The sticker is 0.9 mm narrower than the spine, and at most 13 mm wide.
- The filled part is a solid arc in the red of the stamp, and the empty part is a thin line. On a thin spine, the strokes
  are thicker in comparison with the sticker: at least 1 mm for the fill and 0.22 mm for the line.
- The number fits in the ring, so it is smaller than before on a thin spine. On the thinnest spine (6 mm), the ring is
  4.6 mm wide. At 1 pixel for each millimeter, the quarters are visible there, but the number isn't legible.
- The label of the book in the DOM mirror and the open book have the complete number, such as `8.75`.

### The date line

| Case | On the card |
|---|---|
| New line | The date of today in words, for example `24 December 2026`, in fresh ink. The text is selected, so typing replaces it. |
| The user doesn't know the date | The user deletes the text, or presses the pencil words "No date" below it. The ink fades, and the ruled line is empty. |
| Saved read without a date | The column "Date read" has the words "No date" in pencil. The rating and the review have their usual places. |
| Hint for an empty field | "a day, a month, a year, or nothing" |

- The accessible name of such a line is "Change the line without a date".
- After the save, the line moves to its place among the lines without a date, at the top. The card has this animation
  already.

**A long card.** The lines slide by whole lines under the printed head, and the newest read is always the first one. The foot of the card has the words
"More below", and "Back to the top" at the end. The card doesn't turn over: a form would be on two sides, and the list has one order for the keyboard and a
screen reader.

### The rating of a book without a read

- The opinion is the last line of the card, below the oldest read (P-097). In the place of the date, it has the print of a rubber stamp:
  "Not finished" in a red frame. A read has handwriting there.
- The free line for a new read stays at the top (P-097). The offer to write the opinion is on the printed foot of the card, above the pocket:
  "Not finished? Write why". The foot has it for a book on a shelf without a read and without an opinion. The words are dark when the status is
  dropped or postponed, and faded otherwise.
- The form is the form of a read without the date field: the same stamp, the same pad, and the same review.
- "Cross out" strikes the opinion through with the same stroke as a read. The line stays on the card, crossed out, until the user writes it again or rubs
  it out (P-125). See [Ways back](ways-back.md#crossed-out-lines-of-the-card-and-of-the-note).
- The sticker is the same as for a read.
- When the user adds a read later, its line comes above the opinion. The sticker comes off, and the sticker with the
  rating of the read goes on.
- On the card of a friend's book, the line has the same words.

### Private notes

| Option | For | Against |
|---|---|---|
| **A folded note in the pocket (recommended)** | It is a separate paper, so nobody takes it for a review. The reads and the notes are visible at the same time. The ribbon card already has the technique: a paper that comes from the book and lies over a page. | The pocket also holds the slip of an import (P-073). |
| The back of the library card | It is on the card itself. | The card must become a separate sheet that turns. The front isn't visible during the reading. A user doesn't see that the back has a text. |

The first option is built. The note is a part of the open book (`FoldedNote.ts`), and its text is a DOM layer (`PrivateNote.tsx`).

- **Form:** a sheet of blue writing paper without print and without ruled lines, because it belongs to the reader and not to the library. It
  has two columns and three rows of panels. Its creases stay visible.
- **In the pocket:** the folded note stands at the left side of the pocket, and one line of it is visible, with the words "Private note". They
  are in pencil on a blank note, and in ink on a note with a text. So the user finds the note also when it is empty. The foot of the card keeps its place free.
  The ink pad lies on the right side of the pocket.
- **Open:** the note goes up out of the pocket and over the card to the title page. On its way, the right half opens, and then the upper and the lower
  third. It goes above the stamp, and it waits while the stamp is on its way. The card stays visible. The head of the sheet has the words "Only you see this".
- **Write:** the sheet is always ready for the pen, in the handwriting of the card.
- **Close:** the words "Fold it back", a press beside the note, and Escape save the text, and the note goes back into the pocket. "Leave it" drops
  the change. "Cross out" strikes the text through. The sheet stays open for the next text, and the crossed-out note is one line high below it (P-125).
- **Too long:** the note stays open and shows the reason.
- **Long text:** the text slides by whole lines, as on the card. The words "More below" show the next lines.
- **Drafts:** when the user closes the book with a text that isn't valid, the draft stays, and the note comes out again with the book.
- **Other papers:** the ribbon card and the way back of the book wait until the note is in its pocket.
- **On the cart:** the note works, although the card doesn't accept a line there.
- **In the room of a friend:** the pocket has no note.

## Changes for each module

| Module | Changes |
|---|---|
| `proto` | The drafts in [Contracts](#contracts), `v1.txt`, the limits in `FederationContractTest` |
| `shared/domain` | `Rating` in quarters, `shelfRating`, `ShelfBook`, `DateOrder`, `validatePrivateNotes`, `PRIVATE_NOTES_MAX_LENGTH` |
| `shared/api` | `ratingQuarters`, nullable dates, `Opinion`, `OpinionRequest`, `PrivateNotesRequest`, `VisitedOpinion` |
| `shared/client` | Two calls in `LibraryApi`, in the HTTP client, and in the in-memory gateway. The order without a date in `LibraryEdits`. `ReadDraft` with an optional date. Drafts for the opinion and the notes in `Drafts`, with the same rules for an unknown result as a read. `OpenBookViewModel`: `stampRating(quarters)`, `writeOpinion`, `removeOpinion`, `openNotes`, `typeNotes`, `saveNotes`. `RatingView` in the JavaScript types. |
| `shared/client-testing` | Suites for all new rules, so the in-memory gateway and the services give the same results |
| `library` | Migrations, tables, one shared order of reads, `SetOpinion`, `SetPrivateNotes`, the rule for a move to the cart. In `library.sharing`: the opinion in the items, in the hash, in the size, and in the review count. |
| `federation` | The opinion and the quarters in `Room.kt` and in the check of a remote room. The size and the memory of an answer. The cleaning of the review text of another instance. |
| `gateway` | Two routes, the mapping of the library and of a visit |
| `web` | [In the room](#in-the-room) |
| Docs | `product.md`, `architecture.md` (routes, tables), `federation.md` ("What a friend can read", "Hidden data") |

`catalog` doesn't change.

## Steps

Each step goes through all modules and leaves a green build. Steps by layer would leave the build broken between two
sessions, because a changed contract breaks each user of it. The steps of L1 run one after the other, because they change
the same files.

The step L1a is done.

The step L1b is done.

The step L1c is done. It also has the plain line "Not finished" and the order of the lines of P-097.

The step L1d is done, so L1 is complete. It also has the private note as a plain last line of the card, with the words "Only you see this", for a
book on a shelf and on the cart. L2d replaced this line with the folded note.

The step L2a is done: the brass wheel on the stamp, and the ring with the quarters on the card.

The step L2b is done: the ring on the sticker of the spine.

The step L2c is done: the pencil words "No date", the stamped words "Not finished", and the foot of the card with the offer and the words for a long card.

The step L2d is done: the folded note in the pocket, with its way to the title page and back.

L1 needs F10, which changes the filter and the contracts for friends. L1 also needs the merge of the web branch of WP5b-2,
because the JavaScript types change.

### L1

| Step | Content | Tests that must exist |
|---|---|---|
| L1a. Rating in quarters | `Rating`, contracts, JSON, migration, `library`, `federation`, `gateway`, view models. In the web app: the ten numbers send whole ratings, and the sticker and the card show `RatingView.text`. | Each value from 4 to 40 passes, and 3 and 41 fail, in the domain, the service, and the database. The text of all 37 values. The migration of ratings from 1 to 10. A remote room with 3, 41, and a negative number shows no rating. The sort by rating with quarters. |
| L1b. Read without a date | Nullable date in all layers, the order, the index, `DateOrder`, the date of today, the forgotten new line. In the web app: a saved line without a date is legible. | The order with equal, partial, and missing dates is the same in the database, the in-memory gateway, and the preview of the store. A random test compares them. The latest read with and without dates. The tidy-up by date. With the dates off, the bytes for a friend are equal for a read with and without a date. `3/4/2015` in both orders. |
| L1c. Opinion | Columns, `SetOpinion`, `shelfRating`, the rule for the cart, the filter, the hash, the review count, view models with a draft and an undo. In the web app: only the sticker. | The table of the shelf rating. Four combinations of the two switches, with the absent message when no value is left. Each change of a visible opinion changes the `version`. A change of an opinion that a switch hides doesn't change it. `RandomOwner` sets opinions, so the property tests for hidden items cover them. |
| L1d. Private notes | Table, `SetPrivateNotes`, view models with a draft. In the web app: nothing. | All checks of [Private notes](#private-notes). Notes stay after a move to the cart and back. 10,000 characters pass, 10,001 fail. `RandomOwner` sets notes. The end-to-end test with two instances looks for the marker in the answer of a visit. `LargeLibraryTest` with notes stays below the message limit. |

### L2

| Step | Content | Needs | Tests that must exist |
|---|---|---|---|
| L2a. Stamp with the quarter wheel | The wheel, the print with the ring, keys, screen reader, sound | L1a | Each of the 37 values by mouse, touch, and keyboard. The wheel on 10. Fast turns save only the last value. Reduced motion. |
| L2b. Sticker | The number with the ring, the fill for the quarters | L1c | Screenshots of spines with 6, 12, 22, and 40 mm and the ratings 8, 8.25, 8.5, 8.75, and 10, with 1 and 2 device pixels, with the lamp on and off. The scene with 2,000 books keeps its frame time (P-030). |
| L2c. Lines of the card | The date of today, "No date", the empty date line, the line "Not finished" with its form and undo | L1b, L1c, L2a | The two pencil lines for each status. The order of the lines after a save. The focus after each action. |
| L2d. Folded note | The sheet, its corner in the pocket, the draft | L1d | The corner is there with and without notes. The note on a book of the cart. The room of a friend has no corner. |

L2b and L2d can run at the same time as L2a. Each step ends with a check in Firefox, Safari, and Chrome (P-040).

## Answers of the stakeholder

The stakeholder answered the questions of this design on 2026-12-24. The answers are the rows P-082 to P-088 of the
[decision log](DECISIONS.md).

| Question | Answer |
|---|---|
| A dropped book with a rating gets a finished read later. What happens to the old rating? | It stays as the line "Not finished". The sticker shows the rating of the latest read. |
| How does the user stamp a quarter? | With a brass wheel on the stamp. |
| Where are the private notes? | On a folded note in the pocket of the library card. |
| Is a read without a date the oldest or the newest? | The oldest. |
| Do friends see the rating and the review of a book that isn't finished? | Yes, with the existing switches for ratings and reviews. |
| How does a spine show 8.75? | The whole number with a ring. The filled part of the ring shows the quarters. |
