# Films, series, and video games: the model

Status: approved, and all defaults of section 2 are decided. It follows P-130. Steps M0 to M4, M5a, M6, and M7 of section 10 are built. The rest isn't.
The decisions from P-132 on are newer than the first text. Section 14 lists what they change here.

- Sections 1 and 2 are for the stakeholder.
- Section 9 is for the stakeholder's own review of the security code.
- The other sections are for the builders.

Two notes cover the other parts: `docs/media-rooms.md` (look and rooms) and `docs/media-services.md` (outside services, import, sync, export).
Section 11 lists what this design needs from them.

## 1. For the stakeholder

### What changes

- An account can have three libraries: books, films and series, video games. The user chooses the first one at the first sign-in (P-143). Each has its own shelves, its own wishlist, and its own statuses.
- A film, a show, or a game has the same parts as a book: a status, dates, ratings in quarters, reviews, a private note, and the line "Not finished".
- Each library loads alone. A change to a film doesn't load the books again.
- A friend sees a new library only after the owner agrees to show it.

### What doesn't change

- The book library keeps its data, its room, and its rules. No book moves.
- An instance has the same number of containers.
- A friend sees no hidden item and no private note. The code for this rule stays in one file for all libraries.
- An instance that has only the book library can still connect to an instance that has all three.

### Decisions

| # | Decision | Recommendation | Reason |
|---|---|---|---|
| 1 | Is a series one item, or one item for each season? | **One item for each show.** Its card has a part for each season, with its own date, rating, and review. | A show with 12 seasons takes one place on the shelf. One status is enough: "waiting for the next season". |
| 2 | Does a film have editions, as a book has? | **No.** An item is the film. The user can note the copies that they own: DVD, Blu-ray, digital. | People remember a film, not its release. The cover and the title don't depend on the disc. |
| 3 | Are the shelves mixed? | **No. Each library has its own shelves.** | Each library can have its own room and load alone. Section 5 shows the change that a mixed bookcase needs. |
| 4 | Are the sharing switches separate for each library? | **The switches stay common, with a fifth one for the progress (P-162). Each library has one more switch: "Friends see this room".** | Five switches for each of three libraries are 15 switches, and a mistake shows private data. |

### One thing to do early

The contract between instances isn't frozen yet. It freezes with the first release that has federation.
The new fields for several libraries are small now. After the freeze, each instance must support both forms for 12 months.
So step M0 in section 10 had to come before that release. It is built.

## 2. Questions for the stakeholder

All defaults are decisions, except for questions 6 and 7: P-163 and P-135 decided the opposite.

| # | Question | Default | The alternative costs |
|---|---|---|---|
| 1 | Is a series one item for the whole show? | Yes, with the seasons on its card | One item for each season: a long shelf, and a new object that groups the seasons |
| 2 | Is a film one item, with optional notes about the copies that the user owns? | Yes | Editions of films: the user must choose a release for each film, and the sources have little data about releases |
| 3 | Does each library have its own shelves and its own wishlist? | Yes | A mixed bookcase: one migration, and all libraries load together. It costs more after the rooms exist. |
| 4 | Does each library have its own list of own statuses? | Yes | One common list: a change to a status loads all libraries again |
| 5 | Do the switches for ratings, dates, reviews, and the wishlist stay common for all libraries? | Yes, with one more switch for each library | Switches for each library: the filter gets more cases, and the page has 12 switches |
| 6 | Is a new library closed to friends until the owner answers one question? | **No (P-163).** Friends see each room as soon as it exists. The owner can close it on the card "What friends see". The first default was "Yes". | – |
| 7 | Do friends see the hours in a game and the progress in a series? | **Yes (P-135).** Friends see the hours and the episodes seen with their own switch, and the stores always (P-162). The first default was "No". | – |
| 8 | What does the app store about the progress in a series? | The number of episodes seen in each season | A date for each episode: one row for each episode instead of one for each season, and a mark for each episode on the card |
| 9 | Which rating does the shelf show for a series? | The rating of the whole show. A rating of a season is only on the card. | The latest rating of any kind: one bad season then becomes the rating of the show |
| 10 | Is an expansion (DLC) of a game an item of its own? | No. It is a line in the game. A remaster or a collection is an item when the source lists it as a game. | An item for each DLC: many small objects on the shelf |

## 3. The model

### Terms

| Term | Meaning |
|---|---|
| Kind | What an item is: `BOOK`, `FILM`, `SERIES`, `GAME`. |
| Wing | The part of a library that loads, changes, and is visited as one: `BOOKS`, `VIDEO`, `GAMES`. |
| Record | What an item points to in `catalog`: an edition, a film, a show, or a game. |
| Experience | One complete time through a work: a read, a watch, or a play. |
| Holding | A copy that the user owns: a disc, a file, a game in a store. In the room it is "your copy". |

Kind and wing are different because films and series are two kinds in one wing. One function, `wingOf(kind)` in `shared/domain`, holds the mapping.

"Experience" and "holding" are words of the code. The room uses "read", "watched", and "played".

### The concepts across the kinds

| Concept | Book | Film | Series | Game |
|---|---|---|---|---|
| Work | Work | The film | The show | The game |
| Record of the item | Edition | The film | The show | The game |
| Edition | Yes, it has the ISBN, the cover, and the size | None | None | The main edition: the platform and the case on the shelf (P-162). A remaster or a collection is a game of its own. |
| Parts | None | None | Seasons, episodes | DLC, as a list in the record |
| Own copy | One format tag (P-019) | 0 to 50 holdings: VHS, DVD, Blu-ray, UHD Blu-ray, digital | As a film | 0 to 50 holdings beside the main edition: platform, case, and for a PC game the store |
| Experience | A read | A watch of the film | A watch of the show, or of one season | A play to the end |
| Facts of an experience | Date, rating, review | The same, and the place: cinema, home, elsewhere | The same as a film, and the season | The same as a book, the extent (story or everything), and the minutes |
| Rating and review without an end | Opinion: "Not finished" | The same | The same, also for one season | The same, also for an endless game |
| Progress | None | None | Episodes seen in each season | None. The total of the hours is on the card. |
| Repeat | One more read | One more watch | One more watch | One more play |
| Private note, hidden, crate | Yes | Yes | Yes, and a note for each season | Yes |

### What doesn't match

- **A film has no edition.** A book item points to an edition, because the edition gives the spine its size and its cover. A film item points to the film.
- **A season isn't an item.** It has lines, an opinion ("Not finished"), a private note, and the episodes seen, but no status and no place.
- **No kind has a start date (P-162).** An experience has the day on which it ended, or no date. A season in progress shows "now" without a date.
- **A game can have no end.** An endless game gets no experience. Its rating is the opinion.
- **An outside service counts other things.** It can have episodes with dates, or hours without an end. Those details stay in `sync` (section 8).
- **The word "copy" has two meanings.** P-047 uses it for a friend's item on the own wishlist. So the code uses "holding" for a disc or a file.

### Rules

1. An experience is always finished. Everything unfinished is on the item: the status, the opinion, and the progress.
2. The number of watches or plays is the number of experiences. The app doesn't store it.
3. The shelf rating is the rating of the latest experience of the whole work, or else the opinion. An experience with a season doesn't count.
4. The app doesn't calculate the rating of a show from its seasons.
5. A new experience of the whole work sets the status to `FINISHED`, as a new read does today. An experience of a season doesn't change the status.
6. The hours of a game (P-162): each play can have its minutes, and the game can have an own total. The card shows the own total, or else the sum of the
   plays. `totalMinutes` in `shared/domain` is the only place of this rule. `library` stores both and never writes the sum. The sync writes the own total.
7. An item with an experience, an opinion, an episode seen, or an own total can't move to the wishlist. The server refuses the move and says the reason. The
   copies, the private notes, and the crossed-out lines go along. An own total of 0 also counts.
8. Each season has its own card: its own crossed-out lines with their own limit.
9. The number of episodes seen doesn't change the status, also with the last episode. The user says when a season is finished.

### Statuses

The code gets neutral names. The numbers in the messages stay.

| Code | Today | Book | Film | Series | Game |
|---|---|---|---|---|---|
| `NOT_STARTED` | `UNREAD` | Unread | Not watched | Not started | Not played |
| `IN_PROGRESS` | `READING` | Reading | Watching | Watching | Playing |
| `FINISHED` | `READ` | Read | Watched | Watched | Finished |
| `POSTPONED` | `POSTPONED` | Postponed | Postponed | Postponed | Postponed |
| `DROPPED` | `DROPPED` | Dropped | Dropped | Dropped | Dropped |
| `WAITING` | New | – | – | Waiting for the next season | – |
| `ENDLESS` | New | – | – | – | No end |

"100%" isn't a status. It is the extent of a play.

- `builtInStatusesOf(kind)` in `shared/domain` has the statuses of a kind. The server, the database, and the in-memory gateway reject each other one.
- An own status belongs to a wing. When the user cuts it, only a status of all kinds of the wing can replace it: `builtInStatusesOf(wing)`. So `WAITING` can't
  replace an own status of the video wing, because a film can have the own status too.
- `WAITING` and `ENDLESS` stay after a new experience.
- The words are in the catalog of the texts. "Postponed", "Dropped", and "Not finished" are one message for films, series, and games, for example
  `client.item.status.dropped`, because these words are the same in every room (P-177). The words of a book are still in `Messages.kt`, and `ItemWordsTest`
  compares them.

### The shape of the tables

Three shapes were compared:

- **A. One item table.** `item` and `experience` hold the shared columns and a few optional columns for one kind. Small side tables hold the lists.
- **B. Own tables for each medium.** `book_item`, `film_item`, `game_item`, and a table of experiences for each.
- **C. Generic facts.** One item table, and each fact is a row with a name and a text value.

| Question | A | B | C |
|---|---|---|---|
| Filter for friends | One | Three, with the same rules | One, but it filters names in texts |
| Crate, order, notes, own statuses | One time | Three times | One time |
| Checks in the database | Yes, by kind | Yes | No |
| A new kind | Columns or a side table | All tables and all queries again | No migration |
| Mixed bookcase later | Small change | Large change | Small change |
| Main weakness | Optional columns that are empty for other kinds | The security rule exists three times | A wrong name or value isn't noticed |

**Shape A is the recommendation.** The rule for what a friend sees stays in one place, and the database still rejects wrong data.

Load time doesn't decide. A trial ran the queries of one wing with 2,000 items and 4,000 experiences on PostgreSQL:

| Shape | Median, two runs |
|---|---|
| Today, books | 15 ms, 15 ms |
| A, books | 18 ms, 16 ms |
| A, films and series with their side tables | 22 ms, 22 ms |
| A, games with their side tables | 27 ms, 22 ms |
| B, games | 19 ms, 21 ms |
| C, games | 18 ms, 19 ms |

The trial measured SQL only, one account with 6,000 items, on a machine with other heavy work. The 95th percentile was between 22 ms and 95 ms.
So the table shows the size of the cost, not an exact order.

Step M2 measured the complete load of 2,000 books and 4,000 reads in `library`, before and after V14. `LibraryLoadTest` prints the values.
There were nine runs of each version in turns, on a machine with other heavy work:

| Call | Queries | Fastest 10%, middle run | Median, middle run | Median, best run |
|---|---|---|---|---|
| `GetLibrary` before | 12 | 20.5 ms | 22.5 ms | 20.3 ms |
| `GetLibrary` after | 12 | 20.7 ms | 25.6 ms | 20.2 ms |
| `GetSharedOutline` before | – | 15.4 ms | 17.7 ms | 13.9 ms |
| `GetSharedOutline` after | – | 14.1 ms | 15.5 ms | 13.7 ms |

The medians of the runs differ by more than the two versions do, because of the other work. A test with both schemas in one process showed 0.3 ms
more for the query of all items, which reads three more columns. The plans of the queries are the same.

Step M4 measured the same load again. Its first version was 14% slower for `GetLibrary`: each book read nine columns that only a film, a series, or a
game can fill, in 6,000 rows. Now the wing of the books doesn't read them (`notForBooks` in `Tables.kt`), and it makes no query for copies and
seasons. Nine runs of each version in turns, on a machine with other heavy work:

| Call | Queries | Fastest 10%, best run | Fastest 10%, middle run | Median, best run | Median, middle run |
|---|---|---|---|---|---|
| `GetLibrary` before | 12 | 19.0 ms | 19.7 ms | 20.1 ms | 21.0 ms |
| `GetLibrary` after | 12 | 19.9 ms | 20.7 ms | 20.9 ms | 23.8 ms |
| `GetSharedOutline` before | – | 13.4 ms | 13.9 ms | 14.2 ms | 14.7 ms |
| `GetSharedOutline` after | – | 13.6 ms | 14.6 ms | 14.6 ms | 16.0 ms |

`GetLibrary` is about 1 ms slower. The largest difference is in the median of the middle run, where the other work counts most.

## 4. The tables

The library migrations V10 to V13 belong to `docs/ways-back.md`. The new ones start at V14.
The trial ran a draft of V14 and V15 after V9 and a draft of the crate migration V10. V14 to V16 are built, and this section shows their main parts.

### `library`, V14: wings and kinds

```sql
CREATE TABLE wing_state (
    account_id      uuid    NOT NULL REFERENCES account ON DELETE CASCADE,
    wing            text    NOT NULL CHECK (wing IN ('BOOKS', 'VIDEO', 'GAMES')),
    -- The order of the rooms (P-151): 0, 1, 2.
    position        integer NOT NULL,
    revision        bigint  NOT NULL DEFAULT 0,
    sharing_counter bigint  NOT NULL DEFAULT 0,
    -- V17: NOT NULL DEFAULT true. Friends see each new wing at once (P-163).
    is_shared       boolean,
    PRIMARY KEY (account_id, wing),
    UNIQUE (account_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- `shelf`, `custom_status`, `old_shelf`, and `cut_status` get `wing`, with a foreign key to `wing_state`.
-- `edition_id` of `item` becomes `record_id`.
ALTER TABLE item
    ADD COLUMN kind text NOT NULL CHECK (kind IN ('BOOK', 'FILM', 'SERIES', 'GAME')),
    ADD COLUMN wing text NOT NULL,
    -- NULL: the item stands. Neighbors with the same value lie in one stack (P-140).
    ADD COLUMN stack_id uuid,
    ADD CONSTRAINT item_wing_of_kind
        CHECK (wing = CASE kind WHEN 'BOOK' THEN 'BOOKS' WHEN 'GAME' THEN 'GAMES' ELSE 'VIDEO' END),
    ADD CONSTRAINT item_format_of_book CHECK (format IS NULL OR kind = 'BOOK'),
    ADD CONSTRAINT item_record_key UNIQUE (account_id, kind, record_id),
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE,
    ADD FOREIGN KEY (account_id, wing, shelf_id) REFERENCES shelf (account_id, wing, id),
    ADD CONSTRAINT item_place_key
        UNIQUE NULLS NOT DISTINCT (account_id, wing, shelf_id, crated, position) DEFERRABLE INITIALLY DEFERRED,
    ADD CONSTRAINT item_id_kind UNIQUE (id, kind);
```

- All rows of today become `BOOK` and `BOOKS`. The books wing gets `is_shared = true` and the counters of the account.
- `revision` and `sharing_counter` move from `account` to `wing_state`.
- The foreign keys for the own status and for the old shelf of a crated item also get `wing`.
- `wing` is a normal column with a check. PostgreSQL rejects a generated column in a foreign key with `ON DELETE SET NULL`, and the crate needs that action.
- A row in `wing_state` means that the account opened the wing. The foreign keys to it reject a shelf, a status, or an item in a wing that isn't open.
- `crossed_out_line` doesn't change. Its item has the kind and the wing. V15 adds the kinds of the lines.

**Standing or lying (P-140).** An item has the ID of its stack, not a flag. With a flag, two stacks beside each other become one. When the user then takes an item
out of a full stack, an item of the next stack moves into it, and the app never moves an item without the user (P-037).
The position stays one number for the complete shelf. The first item of a stack is at the bottom.

- `Target.pose` says how the user puts an item down: standing, as a new stack, or on the stack of a neighbor. Without it, an item keeps its stack, and a new item stands.
- The stack stays with the item on the cart, in the crate, on the shelf that gets the books of a deleted shelf, and during a tidy-up. So each way back also restores the stacks.
- A stack of one item is possible: the item lies alone.
- `library` has no limit for the height of a stack. The room has it, because it depends on the sizes of the objects.

### `library`, V15 and V16: status names and experiences

V15 changes only the names of the built-in statuses. V16 has the rest. The first plan had the opposite order. The names came first, because their commit
changes many files and nothing else.

`read` becomes `experience`. All rows, their IDs, and their order stay. The new columns:

| Column | Kinds | Values |
|---|---|---|
| `kind` | All | The kind of the item. A foreign key on `(item_id, kind)` checks it. |
| `season` | Series | A number. 0 is the specials. Empty means the complete show. |
| `venue` | Film, series | `CINEMA`, `HOME`, `ELSEWHERE` |
| `extent` | Game | `STORY`, `EVERYTHING` |
| `minutes` | Game | The time of this play, from 0 |

`item` gets the facts that its object on the shelf shows, and the own total:

| Column | Kinds | Values |
|---|---|---|
| `face_out` | All | The third position (P-158). The check `item_face_out_in_no_stack` rejects it together with a `stack_id`. |
| `edition_platform`, `edition_case`, `edition_store`, `edition_own_name`, `edition_own_code` | Game | The main edition. The size, the color, and the code of the spine depend on it. Only `PC` has a store, and only `OTHER` has an own name with its code. |
| `total_minutes` | Game | The total that the user wrote. Empty: the total is the sum of the plays. Never on the cart. |
| `tray` | All | The tray of the reading wheel, from 0 (P-235). Each item on the wishlist has one, and no other item. |
| `standing_crop`, `lying_crop` | All | The part of the cover (P-141): left edge, upper edge, and height, in units of 1/10,000 of the cover |
| `poster_crop` | Film, series | The same for the lid of a can. The height is at least a third (P-260). |
| `front_crop` | Series | The part on the front of a standing case (P-259): the middle from the left and from the top, in units of 1/10,000 of the cover, and the size, from a third to the complete largest part. The front has another shape for each number of seasons, so the part has no edges. |
| `crops_cover_key` | All | The key of the picture that the parts are for. It is there only together with a part. A new picture has another key, so it shows no old part. |
| `built_in_status` | All | The seven names. `WAITING` only for a series, `ENDLESS` only for a game. |

The side tables:

| Table | Key | Columns |
|---|---|---|
| `holding` | Item, position | `kind`. For a film and a series the `medium`. For a game `platform`, `case_family`, `store`, `own_name`, `own_code`. The same copy twice is rejected. |
| `season_progress` | Item, season | `episodes` seen, `opinion_rating_quarters`, `opinion_review`. A row without a value doesn't exist. |
| `private_notes` | Item, season | `text`. An empty season is the note of the item. |

`crossed_out_line` gets `item_kind`, `season`, `venue`, `extent`, and `minutes`, and its kind `READ` becomes `EXPERIENCE`.

- **The main edition and the copies (P-162).** A game on two platforms is one item. The main edition is on `item`, because the shelf shows it and a friend gets it in M6.
  Each further copy is a stamp, and `holding` has it. No query for friends uses this table. `SetHoldings` writes both in one step, so that they can change places.
- **No shop, no day of purchase, and no price** for any kind. The store of a PC game says where the game runs, not where the user bought it.
- **Three positions.** Without `stack_id` and `face_out`, an item stands. "Nothing stands behind a face-out item" is a rule of the room, because `library` doesn't know the
  size of an object. A face-out item keeps its position on the cart, in the crate, and on each way back, as an item in a stack does.
- **`library` doesn't know the seasons of a show.** `catalog` has them. So `library` accepts each season number from 0 to 9,999, and the caller compares it.
- **An old page.** Reads, opinions, and notes keep the value of another device as a crossed-out line. The copies, the episodes, and the own total have no such line.
  So these calls send the value that the user saw, and `library` answers `ABORTED` when it stores another one.

### What the trial checked

The database rejected each of these:

- A film on a shelf for books.
- A season for a film.
- An experience with a kind that isn't the kind of its item.
- A disc for a book.
- A wing that doesn't match the kind.
- Two items at one position.

A crated book stayed in the crate when its old shelf was deleted. V14 and V15 took about 30 ms together for 2,000 books and 4,000 reads.

### `catalog`, from V6

`edition` and its tables stay as they are. New tables beside them:

| Table | Content |
|---|---|
| `record` | ID, kind, source, key in the source, creator of a manual record, original title, original language, year, minutes of a film, cover, titles in the form for the search, time of the last update. For films, series, and games. |
| `record_title` | Record, language tag, title, sort title |
| `record_credit` | Record, role (director, creator, developer, publisher), name, position |
| `record_identifier` | Record, source, key. Several for one record, also of one source. Unique for source, key, and kind. Never for a manual record. |
| `season` | Record, number, name, number of episodes, year |
| `game_edition` | Record of the game, platform, kind of the case, and for "Other" the name and the code from the user |
| `game_part` | Record of the game, name, kind of the part (DLC, expansion) |

- `game_edition` is new here. It has what exists. The `holding` in `library` has what the user owns, also the store.
- `record` needs no table for aliases. When a source joins two records, the record has two keys of this source in `record_identifier`.
- A manual record has no key of an outside database. The keys are unique, so a second user with the same key would learn that somebody has the film.

An edition of a book isn't moved into `record`. Its ISBN tables, aliases, and size have no use for other kinds, and a move changes 73 files that use `editionId`.
The item knows its kind, so it knows which table its `record_id` points to.

## 5. Shelves, wishlist, and crate

| Place | Default | Reason |
|---|---|---|
| Shelves | Each wing has its own | Section 1, decision 3 |
| Wishlist (cart) | Each wing has its own | An item without a shelf still has a wing |
| Crate | Each wing has its own | The room shows only the objects of its wing. The limit of about 7 items (P-124) stays simple. |

The look decision can still change. The cost of each choice:

| Choice of the look | Change in the model |
|---|---|
| One room for each wing | None |
| One room, one bookcase for each wing | None. The client loads three wings. |
| One bookcase with mixed shelves | `wingOf` returns one wing for all kinds. One migration joins the shelves and gives the carts new positions. All kinds then load together. |
| One common crate | The crate gets its own order without the wing. The client reads the crates of all wings. |
| Films and series in separate rooms | One more wing. The items and shelves of one of them move to it. |

The choice must be final before users have films. After that, a migration must decide where the shelves of the user go.

## 6. Services

### Processes

| Service | Change | Rejected |
|---|---|---|
| `library` | One service for all wings | One service for each medium: three copies of the filter, the accounts, and the deletion |
| `catalog` | One service, with an adapter for each source | One service for each medium: more containers, and the cover code three times |
| `sync` | As planned in `docs/import-sync.md`, for all media | One for each medium |
| `gateway`, `federation` | New fields and routes | – |
| `all-in-one` | No new process | – |

This follows T-006: the services are split by the data that they own.

For the person who runs an instance:

- No new container and no new database.
- New settings for the keys of the film and game sources. Without a key, the search in that wing is off, and entry by hand still works.
- `docs/run-an-instance.md` must explain how to get each key, because each owner registers their own app (P-074).
- More covers. `docs/media-services.md` must give the size of one cover, so that `docs/backup.md` can give a number.

### The adapters of `catalog`

`BookSource` has four functions. Two of them need an ISBN. M5a made two interfaces of it:

```kotlin
interface RecordSource<out Found, out Complete> {
    val name: String
    suspend fun search(words: String, limit: Int): List<Found>
    suspend fun findByKey(key: String): Complete?
}

interface MediaSource : RecordSource<RecordCandidate, SourceRecord> {
    val kind: ItemKind
}
```

`BookSource` extends `RecordSource` and has the functions for ISBNs. `SourceRegistry` has the sources of the instance and says which kinds have one.
Only `startCatalog` names a provider. No `MediaSource` exists yet, so no call searches one and no code stores a `SourceRecord`. M5b adds both. The rate limits, the HTTP client, and the list of cover hosts stay common.

### Messages of `library`

| Message | New |
|---|---|
| `GetLibraryRequest` | M2: `wing` |
| `GetLibraryResponse`, `LibraryChange` | M2: `wing`. The revision is the revision of the wing. |
| `Item` | M2: `kind`, `record_id`, `stack_id`. M4: `face_out`, `edition`, `holdings`, `seasons`, `total_minutes`, `cover_crops` |
| `Experience`, before M4 `Read` | M4: `season`. `ExperienceContent` has `venue`, `extent`, and `minutes`. |
| `CrossedOutLine` | M4: `season`, `venue`, `extent`, `minutes` |
| `AddExperience`, `UpdateExperience`, `CrossOutExperience` | M4: the new names of the calls for a read |
| `SetOpinion`, `SetPrivateNotes` | M4: `season` |
| `SetEpisodesSeen` | M4: punches episodes and takes punches back. It has the new number and the number that the user saw. |
| `SetTotalMinutes`, `SetHoldings`, `SetCoverCrops` | M4: new |
| `AddItemRequest` | M2: `kind`. M4: `edition` |
| `Target` | M2: `pose`. M4: `face_out` in it |
| `CreateShelfRequest`, `CreateCustomStatusRequest` | M2: `wing` |
| `ListWings`, `OpenWing`, `ReorderWings` | M2: new calls for the rooms of an account |
| `SetWingShared` in `SharingService` | M6: closes a room for friends, and opens it again |
| `FindUsedRecords` | M2: the new name of `FindUsedEditions`. It looks at the items of all kinds, so the deletion of an account keeps a film that another user has. |

- A call with an item ID or a shelf ID needs no wing. The service reads the wing from the row.
- An empty or unknown wing or kind is an error. Only an old client needed "empty means books", and none exists (T-148).
- `OpenWing` puts the new room last and gives it one shelf. A second call changes nothing. Friends see the room at once (P-163).
- `ReorderWings` increases the sharing counter of each wing, because a friend sees the order (P-151). The revisions stay.

### Routes of `gateway`

| Route | Change |
|---|---|
| `GET /api/v1/library/wings`, `PUT /api/v1/library/wings/{wing}`, `PUT /api/v1/library/wings` | M3: new. The wings of the account in their order, open one, and set the order. |
| `GET /api/v1/library?wing=VIDEO` | M3: each wing has its own tag and its own 304 (T-145). Without `wing`, the answer is 404, because no old client exists (T-148). |
| `POST /api/v1/library/items`, `/shelves`, `/statuses` | M3: `?wing=`, as for the library |
| `/api/v1/library/items/...` and other routes with an ID | M3: the change names its wing. M4: a target on a shelf has a pose (stands, starts a stack, joins a stack, face-out). |
| `/api/v1/library/items/{itemId}/seasons/{season}/reads`, `/opinion`, `/private-notes`, `/episodes` | M4: new. The card of one season. |
| `/api/v1/library/items/{itemId}/total-minutes`, `/copies`, `/cover-crops` | M4: new |
| `/api/v1/records/...` | New, beside `/books`: search, find by ID, entry by hand, own platforms. One family of routes, because the three kinds have the same calls and rules. |
| `PUT /api/v1/library/sharing/wings/{wing}` | M6: new. Opens a room for all friends, or closes it. `GET /api/v1/library/sharing` has the rooms and the fifth switch. |
| `GET /api/v1/friends/{friendId}/library?wing=VIDEO` | M7: each page names the wing. A missing or an unknown name has the answer of a closed room, not 404 (P-046). |
| `/api/v1/covers/...` | None |

One route for all wings was rejected. Its tag changes with each change in any wing, so a new film loads 2,000 books again.

### A wing is off until its room exists

- The setting `LIBRARY_OPEN_WINGS` has the wings of an instance. The default is `books,video`, and `books` must be in the list. M3 replaced the constant `OPEN_WINGS`
  and the switches of the tests with it.
- Only `library` reads the setting. `GetInstanceInfo` tells the wings to the other services. `gateway` asks for each request about records. `federation` asks
  at its start and then every minute.
- `library` answers each call for a wing that the instance doesn't have as for a wing that the account didn't open, and `OpenWing` too. `gateway` has the same
  answer for a name that doesn't exist.
- A new account has no wing (P-163). The reader chooses the first one at the front desk. With only one room on the instance, the web app opens it at the first sign-in.
- `federation` announces the feature of a wing only when the instance has the wing.

## 7. The client

### View models

| Today | After |
|---|---|
| `LibraryStore` | Built in M3: one for each wing, `SessionStore.library(wing)`. The app loads a wing when its room opens. |
| – | `WingsStore` and `WingsViewModel`, built in M3: the wings in their order, open, and reorder |
| `BookcaseViewModel` | General. Only `BookFace` is about books. It becomes one of several faces. |
| `ShelvesViewModel`, `CrateViewModel` | General. No new logic. |
| `OpenBookViewModel` (799 lines) | Split: a general card (experiences, opinion, note, status, hidden) and a part for each kind (format, holdings, seasons, progress) |
| `CardCatalogViewModel` (738 lines) | Split: general search and entry by hand, and a part for books with the ISBN and the list |
| `ReadOnlyBookcaseViewModel`, `ReadOnlyBookViewModel`, `VisitViewModel` | General, with the same faces and parts |
| `CopyViewModel`, `CopyStore`, `WishlistCopy` | General. Each kind has its own function that finds the public record. |
| `SharingViewModel` | General. It has one switch for each open wing, and the hidden items of each own room (P-189). |
| – | `ExportStore` and `ExportViewModel`, built in M10: the option, the progress, and the file. The store belongs to the session, so the file goes away with it. |
| Friends, invites, letters, settings, reader's card | No change |
| `BookLook`, `Isbn`, `BookTitles`, the spine code in `web` | Stay for books only |

`ShelfSort` stays general. The author becomes the creator: the author, the director, the creator of the show, or the developer. The room chooses the word on the tag.

### Gateways and demo data

- `InMemoryGateway` has the wings and their checks since M3. M4 adds the new facts.
- `SeedWings.kt` has the shelves of the two demo rooms, and `SeedCards.kt` has what is on the cards: seasons in each state, plays with hours, copies, and crossed-out lines. The titles are invented and the covers are drawn, because the repository has no assets from the internet.
- `RandomOwner` and `SeedGenerator` make items of all kinds. One size is 2,000 items for each wing.
- `createInMemoryGateway` has the open wings as its last parameter, `openWings`. The default is the books.

### Rename plan

The uses today, in Kotlin files:

| Name | Files | Uses | New name |
|---|---|---|---|
| `BuiltInStatus` values | 42 | 265 | Section 3 |
| `editionId` on an item | 73 | 214 | `recordId`, only where it belongs to an item |
| `BookRead` | 15 | 48 | `Experience` |
| `ReadContent`, only in `library.proto` | 6 | 25 | `ExperienceContent` |
| `BookCover` | 20 | 50 | `RecordCover` |
| `OpenBookViewModel` | 15 | 39 | `OpenItemViewModel` and a part for each kind |
| `BookEdition` | 28 | 101 | Stays. It is about books. |
| `BookFormat` | 37 | 127 | Stays. It is about books. |

In `web/src`, 116 of 204 files contain "book". Most of them are about real books, so they stay.

The order that disturbs other work least:

1. Rename directly, without aliases: the product isn't shipped (T-148). Each rename is one commit without a change of behavior.
2. M1 renamed the types of `shared/api` in all modules that use them: `Experience`, `RecordCover`, and `recordId` of an item. The JSON has `recordId` too.
3. M2 renamed `edition_id` of an item in `library.proto` and in the database. M4 renamed `Read` and `ReadContent` in `library.proto`.
4. M4 renamed the values of `BuiltInStatus` in one commit with the migration V15, because the database stores the names. M7 gave
   `SharedBuiltInStatus` between instances the same names. Its numbers are the same as before.
5. M8 didn't rename `OpenBookViewModel`. It keeps its texts and its JS export, and `OpenItemViewModel` is a new class for the other kinds (D-M8-1).

| Risk | Answer |
|---|---|
| Conflicts with other branches. In 3 days, 97 commits changed `shared/client` and 37 changed `services/library`. | Each move happens when no branch is open in that module. `docs/ways-back.md` goes first. |
| An open page from the version before the update sends old JSON names. | Before the first release, this isn't needed (T-148). |

## 8. Import, sync, and export

### Identifiers and origin

| Fact | Where | Reason |
|---|---|---|
| Public ID of a film in several services | `catalog`, `record_identifier` | It is the same for all users |
| ID of the user's entry in a service | `sync` | It is about one user and one source |
| Last value from the service, for each field | `sync` | `sync` compares three values: the old one, the one in the service, and the one in the library |
| Episodes with dates, single game sessions | `sync` | The room doesn't show them |
| Tokens of the user | `sync`, encrypted | They never go to `library` |

`library` doesn't store the origin of a value. A change by `sync` has the value that it expects. When the user changed the value, `library` rejects the change, and `sync` records a conflict.

### Fields of a conflict

- For all kinds: status, experiences, opinion.
- For series: the episodes seen, and the opinion of each season.
- For games: the own total, the main edition, holdings.

The user's private note, the hidden mark, and the place never come from a sync.

For progress, the default is the larger number, because both sides only count up. When the user wrote the smaller number after the last sync, the user's number wins.

### Waiting for a place

An imported item waits for the porter's trolley of its wing (P-239). It belongs to `sync` until the user gives it a place.
So a waiting item isn't in `library`, and a friend can't see it. The planned table `entry` in `sync` gets `kind` and `wing`.

### Export

Built in M10. A reader gets one ZIP file with everything that they entered. `gateway` makes it from `library` and `catalog` while the browser loads it, so no
file stays on the server. The code of the format is in `shared/api`, package `api.export`. The server and the in-memory gateway use the same code.

**The files, in their order:**

| File | Content |
|---|---|
| `account.json` | User name, display name, the switches of "What friends see", and the rooms in their order with their switch |
| `rooms/books.json`, `rooms/video.json`, `rooms/games.json` | One for each room that the reader has, see below |
| `csv/books.csv`, `csv/films.csv`, `csv/series.csv`, `csv/games.csv` | One row for each item, after the JSON file of its room |
| `csv/seasons.csv` | One row for each season with a value of the reader. Absent when there is none. |
| `covers/<key>.jpg` | The pictures that the reader uploaded, and the covers of books that the reader copied from a friend (P-196). They are JPEG files, as the library stores them. The key is the hash of the picture. |
| `csv/history.csv` | One row for each read, showing, and play, of all rooms |
| `imports.json` | The files that the reader imported from other book services, and each book in them, with its reads, reviews, and private notes. A book is here also when it is in no room. |
| `records-without-item.json` | What the reader typed by hand, and what no room has any more |
| `schema.json` | The JSON Schema of the JSON files, made from the types |
| `README.txt` | What is in the file, and what isn't |
| `manifest.json` | See below. It is last, so an archive without it isn't complete. |

The download has the name `art-library-<date>.zip`. No file name has a text of the reader.

**`manifest.json`:** `format` (`art-library-export`), `version` (1), `software` (the version of the instance), `createdAt`, `options.privateNotes`, `rooms`
(room, file, number of items), and `covers` (their number).

**A room** has these fields. A field without a value is absent, and each list is present.

| Field | Content |
|---|---|
| `wing` | `BOOKS`, `VIDEO`, or `GAMES` |
| `shelves` | In their order: `id`, `name`, `items`, and `handOrder` (the order by hand after a tidy-up) |
| `wishlist` | The items on the cart, in their order |
| `crate` | `item`, and its old place: `fromWishlist`, `fromShelf`, `fromIndex` |
| `ownStatuses` | `id`, `name`, `color` |
| `oldShelves`, `cutStatuses` | The labels of deleted shelves and statuses, with the items that come back with them |
| `deliveries` | The lists of new things that wait for a place, in their order: `createdAt`, and `lines` with `text`, `state`, `kind`, and `record` |
| `items` | Shelf by shelf, then the wishlist, then the crate |
| `records` | What the items and the waiting lines are about |

| Field of an item | Content |
|---|---|
| `id`, `kind`, `record`, `addedAt` | `record` is an ID in `records` |
| `status` or `ownStatus` | None on the wishlist |
| `hiddenFromFriends` | |
| `format` | Books only |
| `history` | The newest line is first: `date` (year, month, or day), `ratingQuarters` (33 is 8.25), `review`, `season`, `venue`, `extent`, `minutes` |
| `notFinished` | Rating and review without an end |
| `privateNotes` | Only with the option |
| `crossedOut` | `kind`, the values of the line, and `linesAbove`: its place in the history. The crossed-out private notes only with the option |
| `stack`, `faceOut` | How the item stands or lies |
| `copyOnShelf`, `copies` | `medium`, or `platform`, `case`, `store`, `ownPlatform` |
| `seasons` | Series only: `season`, `episodes`, `notFinished`, `privateNotes` |
| `totalMinutes` | Games only: the total that the reader wrote |
| `coverCrops` | The parts of the picture with the key `cover`: `standing`, `lying`, and `poster`, each with `left`, `top`, `height`, in 1/10,000, and `front` with `middleX`, `middleY`, `size` |

| Field of a record | Content |
|---|---|
| `id`, `kind`, `typedByHand`, `title`, `people` | Always |
| `keys` | The keys at outside sources, with the name of the source |
| `cover` | Only for a picture in `covers/`: `file`, `width`, `height`, `colors` |
| `originalTitle`, `language`, `published`, `publishers`, `book`, `film`, `series`, `game` | Only for a record that a user typed. A book of a source has its ISBN-13. |

An ID is valid only inside the archive.

**Never in the archive:** the password, sessions, links and invites, the role, friends and letters, data of an outside
source except for the keys, title, and people, everything of `sync`, keys of the instance, and anything of another account.
`ExportCompletenessTest` has the reason for each column that the export leaves out. A new column makes it fail until somebody decides.

**Rules:**

- **Private notes (P-147):** the option `privateNotes` is in the request without a default. `Library.withoutPrivateNotes()` is the only rule, for JSON and CSV.
- **Covers of friends (P-196):** a copy of a book has an own picture on the instance of the reader. The export reads only this copy and never calls another
  instance. Nothing in the archive says that a picture is a copy, or whose it was.
- **CSV:** UTF-8 with a byte order mark, lines end with CR LF, quotes by RFC 4180. A cell that starts with `=`, `+`, `-`, `@`, a tab, or a line break gets a `'`
  before it, so that no spreadsheet runs it. The JSON has the exact text.
- **Limits:** one export of an account in a minute and one at a time, two for the instance, 4 GiB of pictures, 30 minutes. An export gives its place back before the
  browser can see the end of the answer, so the next one never meets a place that only looks taken.
- **A failure in the middle** breaks the connection. The gateway closes it before Ktor sees the exception (`BodiesInParts.kt`), because Ktor sometimes ends an answer without a length as if it was complete. The client also looks for the end of the ZIP file, because a proxy can hide the failure.
- **Changes during the export:** each room is read in one transaction. `csv/history.csv` reads it a second time, so it can have a line that is newer than the JSON.

**Measured** with 2,000 books, 2,000 films, 400 series with 10 seasons, 2,000 games, and 500 pictures of 1 MiB: the file has 500 MiB and needs 3 seconds
on a development machine. The four services and the client of the test share one heap of 512 MB. After each collection, 82 MiB at most are in use, and 39 MiB before
the export. `LargeExportTest` repeats it and stops at 150 MiB more than before.

### What the import needs

The import is package M10 of `docs/media-services.md`, and it isn't built. It needs:

1. **A call for a large file.** Today, a body has at most 2 MiB. The manifest is the last file, and the list of a ZIP file is at its end. So the
   server needs the complete file before it starts, or the browser reads the file and sends each part.
2. **Rules for a file of a stranger.** Read only the names in the table above, with a limit for the number of files, for each unpacked size, and for
   their sum. Give each picture to `UploadCover`, which decodes and encodes it. Trust no width, color, or key of the file.
3. **A strict reader.** `archiveJson` rejects unknown fields. Until the first release, only `version` 1 is valid. Later, a newer file is read without its
   unknown kinds, and the reader sees how many items it skipped.
4. **Catalog:** a record with `keys` or an ISBN-13 is looked up at its source. When there is no answer, or for `typedByHand`, it becomes a record by hand of the new owner.
   So the import needs a call that makes many records, and a table from the old IDs to the new ones.
5. **Library:** one call that writes a complete room in one transaction, only into an empty room. The calls of today can't set `addedAt`, a crossed-out line, an
   old label, or the old place of an item in the crate. All limits and checks of the normal calls apply to each value.
6. **Privacy:** the switches of `friendsSee` are only a proposal on the card "What friends see". Rule 14 stays: friends see nothing until the owner confirms the card.
   `hiddenFromFriends` applies from the first moment.
7. **The same file two times:** the archive has no ID of its own. With the rule "only into an empty room", the second import does nothing.
8. **The proof:** `GatewayApi.fillAccount` in `shared/client-testing` makes an account with each fact. An export, an import into an empty account, and a second
   export must give equal JSON files, except for the IDs and the manifest.

## 9. Security rules and where they live

This section covers what the new libraries change in the code for sharing, sessions, and federation.
Each rule has one place. The new code for each rule must be short.

### The rules

Paths: L is `services/library`, F is `services/federation`, G is `services/gateway`, C is `services/catalog`.

| # | Rule | Where | Change | Test |
|---|---|---|---|---|
| 1 | Only the owner's session reads the owner's library. | G `auth/Session.kt` | None | Suites for both gateways |
| 2 | Only a confirmed friend reads a shared library. | F `remote/ReceivedMessages.kt`, `authorizeRead` | None. It runs before the wing is read. | `InboxTest`, `SharedLibraryServiceTest` |
| 3 | A friend sees only items that aren't hidden, aren't in the crate, have a kind that the friend's app knows, and are in a shared wing. | L `sharing/VisibleItems.kt`, `itemsForFriends` (T-149) | M2 added the wing, and M6 the kinds. | `SharedLibraryPropertyTest`, `WingsTest` |
| 4 | Each fact of an item has one rule: always, with a switch, or never. A switch that is off removes the column from the query. | L `sharing/VisibleFacts.kt`, `shows` | M6 made the file and added the facts of films, series, and games. A column without a rule stops the visit. | `VisibleFactsTest`, `SharedLibraryPropertyTest` |
| 5 | Private notes, crossed-out lines, and the crate have no field in a message for friends. Hours, stores, and the progress in a series have one (P-135). | `proto`, `PrivateNotesContractTest` | None | The same |
| 6 | A change that friends can't see doesn't look like a change. | L `collection/Libraries.kt`, `change` | Built in M2: it increases the counter of one wing | `eachWingHasItsOwnCounters` in `WingsTest`, `SharedLibraryPropertyTest` |
| 7 | A wing that isn't shared gets the same answer as a wing that the owner never opened. | F `remote/SharedWings.kt`, `AskedWing`. L `sharing/VisibleItems.kt`, `wingsForFriends` | M0 built the part of the instance, and M2 the part of the owner. M6 added the calls that close and open a wing, and the list of the shared wings. | `SharedWingsTest`, `eachClosedWingHasTheSameAnswer` in `SharedLibraryServiceTest`, `allWingsThatFriendsDoNotSeeGiveOneAnswer` in `WingsTest` |
| 8 | The token of a page is valid only for its reader, owner, friendship, and wing. | F `remote/SharedLibraryServiceImpl.kt`, `Reader.visitTo` | Built in M0. M7 added the wing to the two tokens in `VisitServiceImpl`. | `aTokenWorksOnlyForItsWing` in `SharedLibraryServiceTest`, `VisitServiceTest`, and `RemoteVisitTest` |
| 9 | The limits count all wings of a friendship together. | F `remote/SharedLibraryServiceImpl.kt`, `ReadLimits` | None. The numbers must be checked for three wings. | `RemoteLimitsTest` |
| 10 | An answer from another instance is checked and cleaned before use. | F `remote/RemoteRoom.kt`, and F `remote/RemoteRecords.kt` for the records | M7 added the records, and a kind has only its own facts | `RemoteRoomTest`, `RemoteExplorationTest` |
| 11 | `catalog` loads covers only from a fixed list of hosts. | C `source/SourceHttp.kt` | New hosts in the list | `SourceHttpTest` |
| 12 | The keys of the sources are only in `catalog`. The tokens of users are only in `sync`. | Their configuration | New keys | `TelemetryPrivacyTest` |
| 13 | An administrator doesn't see the content of a library (P-079). | G `admin/` | None. No count for each wing. | `AdministrationTest` |
| 14 | Until the owner confirmed "What friends see", each wing has the answer of a closed wing. | L `sharing/VisibleItems.kt`, `wingsForFriends` | Built in M6 | `friendsSeeNoWingBeforeTheOwnerConfirmsTheCard` in `WingsTest`, `answerBeforeTheFirstReviewEqualsAnswerOfClosedWings` in `SharedLibraryPropertyTest`, `VisitApiSuite`, `TwoInstancesTest` |
| 15 | Only the owner's session gets an export. The only thing of another account in it is the cover of a book that the reader copied (P-196). | G `export/OwnerData.kt`; C `storage/CoverRepository.kt`, `uploadedBy` | Built in M10 | `ExportRoutesTest`, `ExportPrivacyTest` |
| 16 | An export has the private notes only with the option (P-147). | `shared/api`, `export/PrivateNotes.kt` | Built in M10 | `ArchiveTest`, `ExportApiSuite` |

The table with each fact and its switch is in "What a friend gets" of [Friends and federation](federation.md#what-a-friend-gets), and beside the code in
`VisibleFacts.kt`.

### The filter after the change

Two functions decide everything about wings and items. Both are in `sharing/VisibleItems.kt`:

```kotlin
internal fun wingsForFriends(wings: AccountWings, isReviewed: Boolean): List<WingState> {
    if (!isReviewed) return emptyList()
    return wings.all().filter { it.isShared }
}

internal fun itemsForFriends(accountId: Uuid, wing: Wing, kindsOfReader: Set<ItemKind>): Op<Boolean> =
    (ItemTable.accountId eq accountId) and
        (ItemTable.wing eq wing) and
        (ItemTable.kind inList kindsOfReader) and
        (ItemTable.hidden eq false) and
        (ItemTable.crated eq false)
```

`GetSharedOutline` and the item pages both use this condition, so the counts and the items come from the same rule.
The query starts only when `account.sharing_reviewed` and `wing_state.is_shared` are true. This check is `wingsForFriends`, beside the filter, and each call for a friend goes through it in `Sharing.shownWings`.
The call for a cover has no wing. It looks for the item in each shared wing, with the same condition and the same check.
For all other wings, the answer has only the name of the owner and the list of the shared wings, and the sharing counter is always 0. The counter of a
shared wing is never 0.

The list of the shared wings is in the answer for each wing. So opening a room, closing it for friends, and a new order raise the counters of all wings.

A friend gets a pose for each item: it stands, it is face-out, it starts a stack, or it lies on the item before it. A friend never gets `stack_id`. With
the ID, a friend could see the same stack at two times and learn that a hidden item kept it.

### Instances with different versions

The rule of the project stays: instances compare the names of features, never the release number.

| Step | Rule |
|---|---|
| 1 | An instance with an open wing announces its feature: `wing-video`, `wing-games`. A later kind in a wing gets its own feature. |
| 2 | The reader sends its features and the wing in each request. It asks for another wing than the books only when the owner's instance has the feature. |
| 3 | The owner's instance reads the features in the request. Kinds without a feature of the reader don't pass the filter. |
| 4 | Each page repeats `wing`. When it isn't the wing of the request, the reader rejects the answer. |
| 5 | When a kind is unknown in an answer, the reader counts the item for the checks of the structure, removes it, and lowers the count of its shelf. It shows and logs no number of removed items. |

Step 5 needs two places, because the count of a shelf is in the first page and the item can be in a later one:

- `federation` removes the item with all its data. It gives the client only its place in the page, `unknown_items`.
- The client puts the pages together, so it removes the place there (`VisitBuilder.part`). The shelf has no gap.

Two facts for the review:

- **The features in a request aren't trusted, and they don't need to be.** A false list only shows items that this friend can see with a newer app. The filter for hidden items doesn't use the list.
- **The counts can't show a hidden thing.** The filter runs before the count. The answer has the same bytes as the answer of a library that never had the dropped items.

The room can write "The library of this friend can't show films yet", because the features belong to the instance and not to the friend.
The room never writes "This friend doesn't share films". A closed wing, a wing that the owner never opened, and a wing that the owner's instance doesn't have are absent in the same way.

### New fields of `artlibrary.federation.v1`

Built in M0:

| Message | Change |
|---|---|
| `Wing` | New enum: books, video, games |
| `ReadSharedLibraryRequest` | New `wing = 6`. The reader sends `features = 4`, and the owner's instance uses them. |
| `SharedPageStart` | New `wing = 6`: the wing of the request, in each page and with `unchanged` |
| `SharedLibraryHeader` | New `wings = 6`: the shared wings that the reader knows |
| `SharedItem` | `edition = 2` is the first member of the new `oneof record`. M7 added `film = 7`, `series = 8`, and `game = 9`. |
| `FriendLibraryPage` in `artlibrary.friends.v1` | New `unknown_items = 8`: the places of the items that the reader's `federation` removed |

- An unspecified wing isn't a name for the books. It has the answer of a closed wing. Only an old reader needed the other rule, and none exists (T-148).
- `wings` follows the order of the rooms of the owner (P-151).
- A request for a wing that isn't shared gets an empty library, and the wing isn't in `wings`. The answer is the same when the owner never opened it. So no new error exists, and a friend who can't see the books still gets the list of the other wings.
- `edition` keeps its number, so the bytes for a book stay the same.
- M6 added the facts of the owner to `SharedItem` and `SharedRead`: the pose, the copies, the seasons, the total time, the parts of the cover, the place,
  the extent, and the minutes. It also added the statuses `WAITING` and `ENDLESS`.
- M7 added the records. `SharedWork` has the parts that a film, a series, and a game share: the title, the people, the year, and the cover. A film also has
  its minutes, and a series has its seasons with number, name, episodes, and year.
- A record has only what the room and the card of a friend draw. So it has no original title, no language, no publisher, no list of editions or parts of a
  game, no key of an outside source, and no mark for an entry by hand. The edition of a game that the owner has is in `main_copy`.
- M9 needs the key of the source for a copy from the public catalog. A new optional field in `SharedWork` is enough.

### Reading guide for the security review of M0

Read in this order. Each file has one question.

| # | File | Question |
|---|---|---|
| 1 | `proto/.../federation/v1/shared_library.proto`: the comment of the service, `ReadSharedLibraryRequest`, `Wing`, `SharedItem` | Does the contract say the rules, and does no field tell why a wing is absent? |
| 2 | F `remote/SharedWings.kt`, complete (about 50 lines) | The only rule for which wings a friend sees. Can a false feature open a wing? |
| 3 | F `grpc/OwnLibraries.kt`: `readOutline`, `withoutContent`, `ofBooks` | The first page and each comparison go through `readOutline`, and an empty library has no later page. Is the answer for a closed wing free of all data except the name of the owner? |
| 4 | F `remote/SharedLibraryServiceImpl.kt`: `readLibrary`, `visitTo` | Does the check of the friendship come before the wing? Is the token bound to the wing? |
| 5 | F `remote/RemoteRoom.kt`: `readRemotePage`, `PageContent.unknownItems`, `knownItems` | What of an unknown item goes on to the client? Only its place, and its later reads when it is the last item of a page. |
| 6 | `shared/client/.../friends/VisitBuilder.kt`: `places`, `part` | Can a wrong place break the room? |
| 7 | `SharedWingsTest`, `SharedLibraryServiceTest`, `RemoteRoomTest`, `VisitApiTest` | The tests have the names of the rules. |

M0 didn't change `VisibleItems.kt`. It is the only rule for which items a friend sees.

### Reading guide for the security review of M2

Read in this order. Each file has one question.

| # | File | Question |
|---|---|---|
| 1 | L `sharing/VisibleItems.kt`: `wingsForFriends`, `itemsForFriends`, the constructor of `VisibleItems` | Both rules stand together: which wings, and which items in a wing. Does each query start with them, also the ones for shelves and statuses? |
| 2 | L `sharing/Sharing.kt`: `shownWings`, `shownWing`, `closedWing`, and the four functions for friends | Can a friend's call reach `VisibleItems` without `shownWings`? Do all closed cases give one answer, with one counter? |
| 3 | L `collection/AccountWings.kt`, complete (about 110 lines) | Who sees a new wing? Only the first wing of a new account is shared at once, and only when it is the books. |
| 4 | L `collection/Libraries.kt`: `change`, `WingOfCall` | Does a call change only the wing of its entity, and only the counters of this wing? Is each entity looked up with the account? |
| 5 | L `db/library/V14__wings_and_kinds.sql` | Do the foreign keys keep the wings apart when the code has a mistake? |
| 6 | F `grpc/OwnLibraries.kt`: `readOutline`, `itemsAfter`, `stateOf`, `toLibrary` | Does `library` get the wing of the request in each call? `federation` also still removes the content of a wing that it doesn't show. |
| 7 | `proto/.../library/v1/sharing.proto`: the comments about the wing | Does the contract say the rules? |
| 8 | `WingsTest`, `SharedLibraryPropertyTest`, `theLibraryGetsTheWingOfTheRequest` in `SharedLibraryServiceTest` | The tests have the names of the rules. The property test runs in the books and in a second wing. |

M6 changed the first and the third row of this guide: see the guide of M6 below.

### Reading guide for the security review of M4

M4 stored new facts, and friends got none of them until M6. The rows 1, 2, 6, and 7 describe the code before M6.

| # | File | Question |
|---|---|---|
| 1 | L `sharing/VisibleItems.kt`: `experiencesForFriends` and its comment | The only new line in the filter: a line of a season isn't there for a friend. Do all four queries of the experiences start with it? |
| 2 | The same file: `visibleColumns`, `reads`, and the queries with `select` | Each query names its columns. Is one of the new columns in the list? |
| 3 | L `sharing/Sharing.kt`: `reviewCount` | The number of reviews for the owner's switch uses the same condition. |
| 4 | L `db/library/V16__experiences.sql` | Are the notes, the copies, and the progress in tables that the code of `sharing/` never names? |
| 5 | L `collection/Libraries.kt`: `setPrivateNotes`, `restoreLine` with `isOnlyForOwner` | Does the note of a season keep the sharing counter, as the note of an item does? |
| 6 | F `grpc/Room.kt`: `BuiltInStatus.toShared` | "Waiting" and "No end" have no value in the contract yet, so a friend sees no ribbon. |
| 7 | `filterForFriendsDoesNotKnowWhatOnlyTheOwnerSees` in `SharingServiceTest`, `answerDoesNotShowTheFactsOfFilmsSeriesAndGames` in `SharedLibraryPropertyTest` | The first test reads the code of `sharing/`. The second one compares the answers before and after the new facts, in all three wings. |
| 8 | G `library/CardRoutes.kt` | Each route takes the account from the session, and only the ID of the item from the path. Does each call go to `LibraryService`, and none to `SharingService`? |

### Reading guide for the security review of M3

| # | File | Question |
|---|---|---|
| 1 | L `LibraryConfig.kt`: `parseWings` | Does a wrong value stop the service, so that no wing opens by mistake? |
| 2 | L `collection/AccountWings.kt`: `all`, `open`, `wingNotOpen` | Do a wing that the instance doesn't have and one that the account didn't open take the same path? |
| 3 | G `library/LibraryRoutes.kt`: `ApplicationCall.wing`, `wingRoutes`, `POST /items` in `itemRoutes` | Does each route without an ID of an entity ask for the wing? The library takes the wing from the kind, so only the gateway compares the kind of the record with the wing of the request. |
| 4 | F `grpc/InstanceWings.kt`, complete (about 70 lines) | Does the service show only the books until `library` answers? |
| 5 | `WingsApiSuite`, and `anUnknownWingIsAsOneThatIsNotOpen` in `LibraryRoutesTest` | The tests have the names of the rules. The suite runs on both gateways. |

### Reading guide for the security review of M6

M6 decides what a friend gets of films, series, and games. Read in this order. After each file, a reviewer can answer its three questions.

**1. L `sharing/VisibleItems.kt`: `wingsForFriends` and `itemsForFriends`.** They decide which wings and which items a friend sees.

- Which wings does a friend see? Only opened wings that the owner didn't close, in the order of the rooms. Step 2 has the one more condition.
- Which four things make an item absent? Another wing, a kind that the friend's app doesn't know, the mark "hidden", and the crate.
- Does each query of the file start with this condition, or with the IDs of items that a query with it returned?

**2. The parameter `isReviewed` of `wingsForFriends`, and L `sharing/Sharing.kt`: `shownWings`, `updateSettings`, `reviewCount`.** They decide when friends
see the first wing.

- What does a friend see before the owner confirmed the card "What friends see"? Each wing has the answer of a closed wing, with the counter 0.
- Which call is the confirmation? Only `updateSettings`. In the same transaction, it raises the counters of all wings. To close or open a wing isn't one.
- Who gets an answer that ignores the missing confirmation? Only the owner: `reviewCount` is on the card before the confirmation.

**3. L `sharing/VisibleFacts.kt`, complete (about 95 lines).** It decides which facts of a visible item a friend sees.

- Which switch does each fact have? The table and the function `shows` must say the same.
- What happens with a new column that nobody thought about? `shows` fails, and `eachColumnHasARule` fails before it.
- What does a friend see of a season when only the progress is on? Its number and the episodes, without the rating and the review.

**4. L `sharing/VisiblePoses.kt`, complete (about 50 lines).** It decides what a friend learns about a stack.

- Why does no answer have the ID of a stack? The comment of the class has the case.
- On what does a pose depend? Only on the item and on the visible item before it.
- What does a friend see when the item at the bottom is hidden? The next visible item is at the bottom.

**5. L `sharing/ItemHashes.kt`, complete (about 120 lines).** It decides when a friend's app sees a change.

- Does the hash cover each fact of `VisibleFacts`? It goes over the same lists.
- What does the hash have for a fact that is off? The same value as for an absent one.
- Which visible thing isn't in the hash of an item, and where is it? The pose is in `SharedOutline.poses`, because it depends on another item.

**6. L `sharing/Sharing.kt`: `sharedOutline`, `sharedItems`, `sharedRecord`, `counter`, `shownWing`, `closedWing`.** It is the only way for a friend's call.

- Can a call reach `VisibleItems` without `shownWings`? No function has another way.
- Do all wings that a friend doesn't see give one answer, with the counter 0?
- Does the owner's number of reviews count the same items that friends see?

**7. L `collection/AccountWings.kt`: `open`, `setShared`, `raiseSharingCounters`, and `db/library/V17__sharing_of_wings.sql`.** They decide when a wing is open for friends.

- Who sees a new wing? All friends, at once (P-163).
- Can the owner close a wing that isn't open, or that the instance doesn't have? No. Both have the same error.
- Which visits end when the owner closes a wing? A visit to this wing, and also a visit to another one, because its list of wings changed.

**8. F `remote/SharedWings.kt` and F `grpc/OwnLibraries.kt`: `readOutline`, `withoutContent`, `itemsAfter`.** They decide what another instance gets.

- Which kinds and wings go into the request to `library`? Only the ones that the features of the friend's instance name.
- What does a false list of features open? Nothing that the same friend can't see with a newer app.
- What stops the content of a closed wing when `library` has a mistake? `withoutContent` removes it a second time.

**9. F `grpc/Room.kt` and F `grpc/VisibleStacks.kt`.** They translate the answer of `library` for the friend's instance.

- Does each fact go to one field, and does no field have a value that `library` didn't send?
- What happens with an item that the catalog doesn't have? It is absent, and its stack closes the gap.
- Does the version change with each visible fact? It is a hash of the hashes of `library`, the poses, the editions, and the first page.

**10. F `remote/RemoteRoom.kt`: `cleaned` and `isOnShownItem`.** They decide what this instance believes of another one.

- What happens with an unknown kind, medium, or platform, and with a value outside the limits? It is absent, and the page stays. The comments in
  `shared_library.proto` have the list.
- Can another instance make a stack go over the end of a shelf? No. `VisitedRooms` in the client starts each shelf without a stack.
- Can a small hostile page fill the memory with empty seasons or copies? No. `LibraryAnswerMemory.kt` in `services/common` counts each new message before
  the parser runs, and `LibraryAnswerMemoryTest` measures them.

**11. G `friends/SharingRoutes.kt`: `PUT /library/sharing/wings/{wing}`.** It is the owner's call.

- Whose account does the route change? Only the one of the session.
- Does an unknown name of a wing look different from a wing that isn't open? No.
- Does closing a room count as the confirmation of "What friends see"? No.

**12. The tests.** `VisibleFactsTest` has one case for each fact. `SharedLibraryPropertyTest` has random owners with one to three wings. `WingsTest` has the closed
wings. `SharedWingsTest`, `RemoteRoomTest`, and `VisibleStacksTest` have the part between instances.

- Which test fails when a fact gets the wrong switch? `VisibleFactsTest`, and `answerWithASwitchOffEqualsAnswerWithoutItsFacts`.
- Which test fails when the list tells about a closed wing? `answerWithClosedWingsEqualsAnswerWithoutThem`.
- Which test compares complete answers and not only fields? Both: they compare the bytes of each answer of `library`, also for each page and each counter.

### Reading guide for the security review of M7

M7 sends films, series, and games to a friend. It adds no call between instances. Read in this order. After each file, a reviewer can answer its three
questions.

**1. `proto/.../federation/v1/shared_library.proto`: `SharedItem.record`, `SharedWork`, `SharedFilm`, `SharedSeries`, `SharedSeriesSeason`, `SharedGame`,
and the list of errors at the top.** They decide what one instance can tell another one about a record.

- Which field tells who made a record, or that somebody typed it? None. `noMessageForOthersHasAFieldForTheCreatorOfARecord` in `PrivateNotesContractTest` checks it.
- What does a reader do with a wrong value? The comments name one fallback for each field.
- Which errors reject the complete page? Only errors of the structure. New: content in a wing that the list of wings doesn't have.

**2. F `grpc/SharedRecords.kt`, complete (about 140 lines).** It decides which fields of the catalog a friend gets.

- Which facts of a record of `catalog` stay here? The original title and language, the publishers, the editions and parts of a game, the outside keys, the mark
  `manual`, and the key of the cover.
- What happens with a record whose kind this release doesn't know? `toShared` gives `null`, and the item is absent.
- Does the version change with each field that a friend gets? The hash is over the complete message.

**3. F `grpc/CatalogRecords.kt`, complete (about 65 lines).** It is the only place that asks `catalog` for a visit.

- Whose IDs does it send? Only the ones that `library` returned for the friend.
- Which service of the catalog has the record? The wing decides, and never a value of the friend.
- Does the friend ever get the key of a cover? No. It goes only into the next call.

**4. F `remote/SharedWings.kt`: `AskedWing`.** It decides which wing a request means, on both sides.

- What does an unknown wing give? `LibraryWing.UNSPECIFIED`, which has the answer of a closed wing.
- What does the visitor's instance ask for when it doesn't have a wing? It names no feature for it, so the owner's instance answers with a closed wing.
- Can an item of another wing come into a room? No. `has` checks its kind.

**5. F `grpc/Room.kt`: `ItemSpace`, and `PageMemory` in `services/common`.** They decide where a page ends.

- Which four limits end a page? The bytes, the memory by the estimate of the reader, the items, and the reads.
- What happens with an item that is larger than a page? It is alone in its page, and its reads continue in the next one.
- Is it the same estimate as the one of the reader? Yes, the same function and the same costs. So a change of a cost changes both sides.

**6. F `grpc/VisitServiceImpl.kt`: `readOwnLibrary`, `visitBy`.** They decide for which visit a token of the own user is valid.

- To what is a token bound? The account, the friend, the friendship, and the wing.
- What does the user see with a token of another wing? `CHANGED`, as for each unreadable token, and no call goes to the other instance.
- Does a friend on the same instance get anything that a friend on another one doesn't? No. Both read through `OwnLibraries`.

**7. F `remote/RemoteRoom.kt`: `PageContent`, `showsOnly`, `isStatusOf`, `SharedRead.cleaned`, and F `remote/RemoteRecords.kt`, complete.** They decide what this
instance believes of another one.

- What happens with hours on a book, or with a season of a film? They are absent. `ItemFact` in `shared/domain` has the kinds of each fact.
- What happens with a film in the room of the books? It is an item with an unknown kind: only its place reaches the client.
- How does a later page know the kind of an item whose reads continue? The token of the visitor's instance has it.

**8. G `friends/VisitRoutes.kt` and `friends/VisitMapping.kt`.** They give the page to the browser.

- What does an unknown name of a wing do? It asks for `UNSPECIFIED`, so the answer is the one of a closed room.
- Does a log line or a span have the friend, the item, or the wing? No. `FriendPrivacyTest` runs with each of them.
- Does an address of a cover lead to the own catalog? No. Each one is the route of the friend, which checks the friendship again.
- What does the reader get when a cover stops on its way? Up to 64 KiB: 503 `FRIEND_OFFLINE`, the same answer for each cause and as for an instance that is
  offline (P-197). A larger one has started, so its connection ends. `brokenCoverHasNoIdInTheLog` and `aBrokenCoverLooksLikeAFriendWhoIsOffline` in
  `FriendPrivacyTest` check it.

**9. The tests.** `SharedLibraryServiceTest` has the side of the owner, `RemoteRoomTest` the side of the reader, `RemoteVisitTest` and `TwoInstancesTest` both,
and `MixedVersionsTest` two releases.

- Which test fails when a friend gets one more field of a record? `aFriendGetsNoOtherValueOfARecord`.
- Which test fails when a closed room looks different from an unknown one? `eachReasonForNoRoomLooksTheSame`, and `visitsTheFilmsAndTheGames` with real services.
- Which test fails when a page can be too large? `noPageOfTheLargestItemsIsAboveTheLimits`, `aPageOfSmallValuesStopsAtTheMemoryOfTheReader`, and
  `theLargestHonestPageFitsIntoTheLimit`.

**"What friends see" before the first friend.** The owner must confirm the card once before the first request, the first acceptance, and the first link.
The client shows the card at these moments (`mustReview`). The server doesn't trust it: until `account.sharing_reviewed` is true, `wingsForFriends` gives no
wing. All switches and rooms are open as soon as the owner confirms (P-043, P-163).

- **No server rejects a request, an acceptance, or a link without the confirmation.** The rule protects the library in each case. A refusal is a second
  rule in another service, and `federation` must ask `library` for it.
- **An older account keeps its value.** The older client didn't force the card: it sent the confirmation without waiting for the answer, and it skipped the card while
  the settings weren't loaded. The migration can't see the friendships, because they are in another database. So friends of an owner without the confirmation
  see no room until the owner confirms. The address book opens at the card then.

### Reading guide for the security review of M10

M10 gives everything of one account away in one file, with the private notes and the hidden items. Read in this order. After each file, a reviewer can answer its
three questions.

**1. G `export/ExportRoutes.kt` (about 120 lines).** It decides who gets a file, and the order of the work.

- Where does the ID of the account come from? Only from `call.session`. The request has one field, `privateNotes`.
- What does the reader get when a service fails in the middle? A broken connection, and never the end of the file.
- What stays on the server afterwards? Nothing. No code writes a file.

**2. G `export/OwnerData.kt`.** It has all calls to other services.

- Can a call have another account? No. The class has one `accountId`, and no function has a parameter for it.
- Which pictures can `readCover` read? Only the ones from `covers()`: the uploads of the account, and its copies of friends' covers. All of them are files of this
  instance. The class has no service that calls another instance.
- Does an error or a log line have content? No. `aFailureBreaksTheConnection` reads the log, and `LogStatementsTest` the code.

**3. C `storage/CoverRepository.kt`, `store` and `uploadedBy`, and G `friends/VisitRoutes.kt`, the copy of a cover.** They decide whose picture it is.

- Whose is the copy of a friend's cover? The reader's who made it. The catalog stores it like an upload, and the export has it (P-196).
- What does the catalog know about the friend? Nothing. The gateway sends it only the image and the account of the reader.
- Which test shows that the archive has the picture and nothing else of the friend? `aCopyHasTheCoverAndNothingElseOfTheFriend` in `ExportPrivacyTest`.

**4. `shared/api/.../export/PrivateNotes.kt`.** It is the complete rule for the option.

- Where can private notes be? On the item, on a season, and in a crossed-out line.
- Does the CSV have a rule of its own? No. The function runs before both forms.
- Which test compares it with an account that never had notes? `withoutPrivateNotesIsAsIfThereWereNone` in `ExportApiSuite`.

**5. `shared/api/.../export/ArchiveRecords.kt`.** It decides what a record of the catalog gives away.

- What does a record of a source have? Its keys, title, and people.
- Does the archive say who typed a record? Only that a user typed it (`typedByHand`), without an account.
- Can a picture of a source be in the archive? No. A record names a picture only when `covers()` has it.

**6. G `export/ExportLimits.kt`.** It protects the instance.

- What stops a script? One start in a minute for each account.
- What stops many accounts? Two exports at the same time. Another one gets 503.
- When is a place free again? When the work ends, and before the browser can see it: `thePlaceIsFreeBeforeTheBrowserSeesTheEnd`.
- Does a browser that leaves free its place? Yes, at once: `aBrowserThatLeavesStopsTheWork`.

**7. G `export/ZipAnswer.kt`.** It writes the file.

- How much is in the memory? One room, or a part of one picture. `LargeExportTest` measures it.
- Where can a file name come from? From the code, and from the hash of a picture.
- When is the end of the file written? Only after all other files had no error.

**8. `shared/api/.../export/Csv.kt`.** A spreadsheet must not run a text of the reader or of a friend's book.

- Which cells get a `'`? The ones that start with `=`, `+`, `-`, `@`, their wide forms, a tab, or a line break.
- Can a text make a new row or a new cell? No. A cell with a comma, a quote, or a line break has quotes.
- Is the text changed in the JSON? No.

**9. `shared/client/.../export/ExportStore.kt`.** The browser holds the file until the reader puts it away.

- When does the file go away? With `putAway`, and with each end of the session, also when another account signs in.
- Can the file of another account arrive? No. `WatchedGateway` checks the account of the cookie before the call.
- Where is the file? In the memory of the page. Nothing writes it to the storage of the browser.

### Reading guide for the security review of the page "Only for you"

The page changes nothing that a friend gets. The view model now reads the libraries of all own rooms, and not only the one of the books.

| # | File | Question |
|---|---|---|
| 1 | `shared/client`, `friends/SharingViewModel.kt`: `openRooms`, `readHidden` | Do the lists come only from the rooms of the account of now? `readHidden` reads the stores each time, and a room without a library has no list. |
| 2 | The same file: `setHidden` | Can it change only an item of an own room? It looks for the ID in the own libraries, and an unknown ID sends nothing. |
| 3 | The same file: `setHidden`, `fail` | Does a refused change show the state of the server? The view model keeps no state of its own. The preview belongs to `LibraryStore`, and it ends with the answer. |
| 4 | `friends/HiddenItems.kt`, complete | Which facts are on a line? The title, the people, and the years. No note, no rating, and no date of the reader. |
| 5 | `session/SessionStore.kt`: `clearLibraries` | Not changed. Does the end of a session clear the rooms and all libraries? |
| 6 | `HiddenItemsTest`: `showsNothingOfAnotherReader`, `aRefusedChangeGoesBackForEachKind`, `aRoomThatIsClosedForFriendsKeepsItsList`, `anItemInTheCrateHasNoLine` | The tests have the names of the rules. |

### Limits and time

- The limits for a visit (T-107 to T-110) stay, and they apply to one wing.
- A page of the sender ends at 384 KiB of items, 500 items, 2,500 reads, or 10 MiB by the estimate of the reader (`PageMemory` in
  `LibraryAnswerMemory.kt`), whichever comes first. The reader accepts 1 MiB and 14 MiB.
- The first item always has a place in a page, so one item can be larger than these limits. The largest possible page is the largest header with the
  largest series: 1,032,017 bytes and 11.3 MB by the estimate, 77% of the limit. Before M7, a page of books needed 14.6 of 14.7 MB.
- A friend with three wings needs three complete reads. The limit is 30 in 10 minutes for one friendship, so ten complete visits fit.
- The hash of an item also covers the kind and each visible fact. `VisibleFactsTest` changes each fact, with its switch on and off.
- One item can have at most 1,000 seasons with a visible value, and their reviews at most 256 KiB together. An item is always in one message with them.
- The fixed time of T-137 covers messages about friendships. No new library changes that path.

### Copy a friend's item (P-047)

1. The own `catalog` looks for the record with the public key from the friend.
2. It compares the title, and the year or the creator, with the friend's text. A wrong pair means that the key isn't used.
3. Without a public record, the copy is an entry by hand, with the friend's text and cover.

The friend's holdings, dates, ratings, and progress are never in the copy.

## 10. Steps

`main` works after each step. Until a wing opens, users see no change.

Sizes: S is up to about 10 files, M up to about 40, L more than 40. The sizes are estimates from the counts in section 7.

| Step | Content | Needs | Size |
|---|---|---|---|
| M0 | Federation contract: wing, use of the features in the request, reserved numbers, the reader drops unknown kinds. **Before the first release with federation.** **Done.** | – | M |
| M1 | Neutral types in `shared/domain` and `shared/api`, without aliases (T-148), `wingOf`, `OPEN_WINGS`. **Done.** | – | M, not S: the names are in 60 files |
| M2 | Library V14: wings, kinds, counters for each wing, the order of the rooms (P-151), standing or lying (P-140). All items are books. Measure the load. **Done.** | M1, V10 to V13 of `docs/ways-back.md` | L |
| M3 | `gateway`, `LibraryStore`, and `InMemoryGateway` for each wing, with its own tag, and the setting `LIBRARY_OPEN_WINGS`. **Done.** | M2 | M |
| M4 | Library V15 and V16: status names, experiences, seasons, copies, hours, face-out, the part of the cover. **Done.** | M2 | L |
| M5a | Catalog tables, split of `BookSource`, entry by hand for films, series, and games. **Done.** | M1 | M |
| M5b | Adapter for films and series. It waits (P-144). | M5a, choice of the source | M |
| M5c | Adapter for games. It waits (P-144). | M5a, choice of the source | M |
| M6 | Sharing for each wing: filter, `SharedWings.kt`, the switch for the progress, closing a wing for friends. **Done.** The card "What friends see" has one box for each room (MF16). | M0, M4 | M |
| M7 | Visit for each wing in `gateway` and the client, `record` for each kind, the facts of M6 in `VisitedItem`, tests with mixed versions. **Done.** The room of a friend's films in the web app comes later. | M5a, M6 | L |
| M8 | View models of an open film, series, and game, the card catalog for them, faces, demo data. **Done.** The objects of the rooms come with F6, F7, and G1. | M3, M4 | L |
| M9 | Copy of a friend's film or game | M5b, M5c, M7, M8 | S |
| M10 | Export of all wings: `POST /library/export`, `ExportStore`, and `ExportViewModel`. **Done.** The object in the room is web work and comes later. | M4, M5a | M |
| M11 | Import and sync for films and games. Only the abstract interface comes first (P-144). | `sync` for books, M5b, M5c | Sizes in `docs/media-services.md` |
| M12 | Open the wing for films and series, then the wing for games | Its room, M6 to M9 | S for each |

### What can run at the same time

- M0 and M1.
- M5a to M5c beside M2 to M4. They change different services.
- The rooms can start after M8 with the in-memory gateway. Drawings and models need no step.
- M6 and M8, after M4.

M2, M4, and M8 change files that many branches use. They need a time without other work in the same module.

### Going back

- Before the first release, a change of the schema needs no way back and no path for stored data (T-148).
- After it, a migration can't be undone by an older version. The backup before the update is the way back, as for each migration today (`docs/backup.md`).
- A wing that is open can be closed again with the setting. Its data stays.

### Tests

| Test | What it shows |
|---|---|
| A new database with V14 to V16 | It comes up correctly. No test has rows of an earlier shape (T-148). |
| Suites for both gateways | `LibraryApiSuite` runs for the books and for films and series. `WingsApiSuite` has the rules between wings: a closed wing, tags, and other accounts. |
| `SharedLibraryPropertyTest` with all kinds | Hidden items, a closed wing, and unknown kinds don't change the bytes of an answer |
| `TwoInstancesTest` with open wings on one side only | After the first release, instances of different versions exist: old reader and new owner, new reader and old owner |
| `RemoteRoomTest` with bytes written by hand | A kind that this release doesn't know. Built in M0. |
| `LargeLibraryTest` with 2,000 items in each wing | The number of queries doesn't grow with the items |
| `FederationContractTest` | Numbers, names, and limits |

## 11. Languages

English (USA) stays the only language of the app (P-129). The model still stores what a second language needs:

| Value | Where | Now |
|---|---|---|
| Original title and its language | `record` | Always, when the source has it |
| Title in a language | `record_title` | One row, `en-US` |
| Sort title | `record_title` | From the rule for articles of that language |

- `catalog` asks a source for the title in `en-US` and for the original title.
- When the source has no English title, the room shows the original title.
- The item doesn't store a title, so a later language needs no change in `library`.
- A friend's instance sends the shown title and the original title. The search and the copy use both.

## 12. What this design needs from the other notes

From `docs/media-rooms.md`:

- One bookcase for each wing, or a mixed one. M2 built one for each wing.
- Films and series in one room, or in two.
- One cart and one crate for each room, or common ones.
- The facts that the object on the shelf shows, for example the platform or the size of a box. The first load must have them.
- The order in which the rooms open.

From `docs/media-services.md`:

- The source for films and series, and the source for games. For each: the form of its keys, languages, seasons, DLC, remasters, and collections.
- The rules of each source for storage: how long data and covers can stay in `catalog`, and the text that the app must show. A time limit needs a job that loads the data again.
- The hosts and sizes of the covers.
- The detail that a sync gives: episodes with dates or counts, hours, stores.
- The form of the export file.

## 13. Open points

- The trial of the tables has no measurement on an idle machine, and none of the complete path through `gateway`.
- The sizes of the steps don't come from similar work in the past.
- An anime can be a show in one source and a season in another. The model stores what the source of the record has.
- A source can split or join records. `record_identifier` can have several keys of one source for a joined record. M5b must decide what a split does.
- A holding has no own date and no price.

## 14. What newer decisions change

Where this document and `docs/DECISIONS.md` differ, the decision log is right.

| Decision | The first text here | Now |
|---|---|---|
| P-135 | Friends don't see hours, episodes seen, and stores | They see them. Since P-162, the hours and the episodes have their own switch, and the stores are always visible. Corrected in sections 2 and 9. |
| T-148 | Aliases for old names, two JSON names at the same time, tests of migrated rows, stored answers of the old version | None of them. Corrected in sections 7, 9, and 10. |
| T-149 | The filter is `isVisible` | The filter is `itemsForFriends`. Corrected in section 9. |
| P-143 | Each account starts with the books, and the books are always shared | The user chooses the first room. Friends see it at once (P-163). |
| P-146 | A new library is closed to friends until the owner answers | Replaced by P-163: no question. |
| P-151 | No order of the wings | A friend sees the rooms in the owner's order. `wing_state` has the position. M6 sends the list to the friend's instance, and M7 gives it to the client. |
| P-140 | An item has only a position | It also stands or lies, with `stack_id` (section 4). M6 sends the pose to friends, and not the ID. |
| P-141 | A record has a cover | An item also has the part of the cover that its spine shows, one for each position. M4 built it (section 4). |
| P-142, P-150 | `holding` has a platform | It can be "Other", with a code of 2 to 3 characters that the user writes. M4 built it, for the main edition and for each copy. |
| P-158 | An item stands or lies | It can also be face-out. M4 stores it as `face_out` (section 4). M6 sends it to friends as one of the four poses. |
| P-162 | A start date for a series and for a play, one number of minutes, a holding for each platform, the switch for dates also for hours | No start date. Minutes for each play and an own total. A main edition and further copies. A season has its own lines, opinion, and note. An own switch for the progress. Corrected in sections 3, 4, 6, and 9. |
| P-163 | A new wing is closed to friends until the owner answers | Each room is open to friends as soon as it exists. Built in M6, with the calls that close a room and open it again. |
| P-144 | Adapters and imports follow the tables | Entry by hand and one abstract interface come first. M5b, M5c, and M11 wait. |
| P-147 | The export has the private notes | The user can leave them out. Corrected in section 8. |
