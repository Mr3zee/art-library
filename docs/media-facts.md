# Books, films, series, and games: where each fact is read and written

Status: audit of the designs of 2026-12-24, before the build of the film room and the games room. It changes no design. It compares the data model with the
notes and with 26 of the pictures.

- Section 1 is for the stakeholder.
- Section 2 is the matrix: each fact, and the object that shows and changes it.
- Sections 3 to 6 are the gaps, the reverse check, the differences between the kinds, and the questions.
- Section 9 says what step M4 of `docs/media-model.md` built for the gaps, and section 10 what step M8 built. Section 11 says which rows the travel case of a series closed. P-162 answers the questions of section 6.

## 1. Summary for the stakeholder

The audit found **18 gaps**: facts or actions that the library has and no object shows or changes. In 11 more places, two notes or a note and a picture contradict each other. One row lists things that only need a drawing.

The review of a season was not the only fact without a place. The most important ones:

| | What is missing | In one line |
|---|---|---|
| 1 | **Correcting what you wrote, and adding a new season** (MF1) | Closed for books, films, and series: the index card comes back. For a game, no object opens the card again. All films and games of the first build are written by hand, so a wrong title stays wrong, and season 6 of a running series can't be added. |
| 2 | **Which case a game stands in** (MF2) | A game can exist for five platforms, but nothing stores which one is yours. The size, the color, and the code of the spine depend on it. |
| 3 | **The cards of a series** (MF3, MF4) | A season and the whole series each need one card. The data model has no place for the private note of a season, or for a review of a season that you still watch. |
| 4 | **The status of a series and of a game** (MF5, MF6) | The strap with the status color isn't there when the case is open. The card of a game has five printed words, but the library has six statuses for games, and your own ones too. |
| 5 | **Hiding an item from friends** (MF7) | For books, the bookplate is built, and for films the label on the card: [The mark for friends on the open can](media-rooms.md#the-mark-for-friends-on-the-open-can). For series and games, no note and no picture has it. |

**What we recommend**

1. One rule for all rooms: **each item has one card. Everything that you write about the item is on this card. All other objects only show it.** For a series, this rule holds two
   times: one card for each season, in its can, and one card for the whole series, behind the head of the strip.
2. The card of a film, a season, a series, and a game does everything that the library card of a book does: lines from new to old, crossing out, the foot "Not finished", the stamp with the
   wheel, and the private note.
3. Answer the questions in section 6. Questions 1, 3, 4, and 6 change the tables of the next database step (M4 in `docs/media-model.md`), so they come first.

## 2. The matrix

### How to read it

| Mark | Meaning |
|---|---|
| **GAP** | The data model has the fact, and no object shows it or changes it |
| **UNCLEAR** | The notes contradict each other, or a picture shows something else than the text |
| **NOT DRAWN** | The text says where the fact is, but no sketch shows it |

The number after a mark, for example MF4, is the row in section 3. "Read" is the object that shows the fact. "Change" is the object and the gesture that change it.

| Short name | Source |
|---|---|
| Model 3 | Section 3 of `docs/media-model.md`. The same for the other numbers. |
| Rooms, "The open case" | The section with this name in `docs/media-rooms.md`. `Rooms 2` is section 2. |
| Objects | The table "World objects" in `docs/product.md` |
| Ways back | `docs/ways-back.md` |
| Friends' room | `docs/friends-room.md` |
| Catalog V6, Library V14 | The database steps of the two services. V15 is a design in Model 4. |
| `film-open` and other names in this form | A picture in `docs/media-sketches/round-3` or `round-4` |

The words for the cards:

| Kind | Its card |
|---|---|
| Book | Library card in the pocket. The right page is the title page. |
| Film | Print inspection card in the can |
| Series as a whole | The card behind the head of the punch strip (default of Q-059) |
| One season | The card in the can of the season (default of Q-059) |
| Game | Play record, under the clips of the case |

### Identity

| Fact | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Title | Read: spine, cover, title page (Objects). Change: the index card, for a book added by hand | Read: band of the can, poster, tape, card (`film-cans-close`, `film-open`). Change: the index card | Read: spine of the case, head of the strip (`series-sizes-b`, `series-open-c`). Change: the index card | Read: number on the sticker and in the row (`series-open-c`). The name of a season (Catalog V6) has no place: **GAP** MF18 | Read: spine, booklet, card (`game-open-disc`). Change: **GAP** MF1 |
| Original title and language | Not applicable: an edition has its own title. Its language: **GAP** MF28 | **GAP** MF18 | **GAP** MF18 | Not applicable: the series has it | **GAP** MF18 |
| People | Read: spine, title page. Change: the index card | Read: director on the card (`film-open`). Change: the index card | Creators: only on the index card, **GAP** MF18. The head has only title, seasons, and years (Rooms, "The open case"). | Not applicable: only the series has creators | Read: one company on the card (`game-open-disc`). The model has developers and publishers: **GAP** MF18. Change: **GAP** MF1 |
| Year | Read: title page. Change: the index card | Read: band, card. Change: the index card | Read: head of the strip. On the spine: **UNCLEAR** MF20. Change: the index card | **GAP** MF18: the head has only the first and the last year | Read: spine, card. Change: **GAP** MF1 |
| Length | Read: pages on the title page. Change: the index card | Read: minutes on the card, thickness of the can (`film-open`, Rooms 6). Change: the index card | Read: number of seasons on the spine and in the head, width of the case | Read: number of rings in the row. An unknown or large number: **GAP** MF15 | Not applicable: a source has no length for a game. The hours are in "Experience". |
| Cover or poster | Read: cover. Change: "Glue a picture" on the index card, for a book added by hand | Read: poster on the lid (`film-open`). Change: the index card of an own film | Read: spine, and the wide side when it is face-out (`face-out-films`). Change: the index card of an own series | Read: poster on the lid of its can (`series-open-c`). No column for it: **UNCLEAR** MF11 | Read: booklet, spine, front (`game-open-disc`). Change: **GAP** MF11 |
| Part of the cover on the spine | Not applicable today: a spine of a book has no picture. The light table names books too: **UNCLEAR** MF27 | Read: band. Change: press the band, light table (`crop-tool`) | Read: spine of the case. Change: light table for "all kinds" (Rooms 2). The gate for a case of 31 to 400 mm: **NOT DRAWN** | Read: rims of the cans show parts of one picture (`series-long-c`). Change: not applicable, the picture belongs to the series | Read: spine. Change: press the spine, light table (`crop-tool-game`) |
| Platform and code | Not applicable: only games have one | Not applicable | Not applicable | Not applicable | Read: plate on the spine, head of the card (`game-shelf-close-b`). Which platform is yours, and its change: **GAP** MF2 |
| Edition | Read: title page. Another edition is another book (Model 3). | Not applicable: a film has no edition (Model 1, decision 2) | Not applicable, as for a film | Not applicable | The list of the record (Catalog V6, `game_edition`): **GAP** MF2 |
| Case family | Not applicable: the size comes from the edition | Not applicable: one diameter, three thicknesses (P-146) | Not applicable: the width comes from the seasons | Not applicable | Read: the form of the case (`game-sizes` in Rooms 4). Choice and change: **GAP** MF2 |
| Your copy (format, disc, digital, store) | Read and change: "Stamp the format" on the title page (P-019) | VHS, DVD, Blu-ray, digital (Model 3): **GAP** MF10 | **GAP** MF10 | Not applicable: a copy belongs to the series (Model 4) | Read: line "Disc · store" and voucher (`game-open-disc`, `game-digital`). Several copies, and the change: **GAP** MF10. A shop as free text: **UNCLEAR** MF10 |
| Expansions | Not applicable | Not applicable | Not applicable | Not applicable | **GAP** MF17 (Model 2, question 10: "a line in the game") |
| Seasons and episodes | Not applicable | Not applicable | Read: cans, rows of the strip, dots on the spine. A new season: "+ Season" on the index card | Read: number and rings. Number 0 and numbers as years: **GAP** MF15 | Not applicable |

### State

| Fact | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Status on the shelf | Ribbon at the head of the spine | Color of the tape (`film-cans-close`) | Color of the strap (`series-sizes-b`) | Not applicable: a season has no status (Model 3). A dot on the rim shows how much you saw. | Cloth tab at the head of the case (`game-shelf-close-b`) |
| Status in the open item | Read: word on the title page, ribbon. Change: pull the ribbon, choose on the ribbon card (Objects) | Read: color of the first part of the film (Rooms 2). The word, and the change by pulling it: **NOT DRAWN** MF6 | The strap opens and is gone (`series-open-c`): **GAP** MF5 | Not applicable | Five printed words (`game-open-disc`), not the statuses of the model: **UNCLEAR** MF6 |
| Own statuses | Ribbon card: "New ribbon", "Change", cut ribbons | **NOT DRAWN** MF6 | **GAP** MF5 | Not applicable | **GAP** MF6: five printed words have no space for up to 20 own ones |
| Shelf | Label of the shelf. Change: drag, or Space and the arrow keys | The same (Rooms 6: "the logic" of the book room) | The same. With two cases: **UNCLEAR** MF22 | Not applicable: it has no place of its own | The same |
| Wishlist | Cart. Change: drag. The sign says why the cart refuses a book. | Trolley (`film-room-b`). The refusal: **NOT DRAWN** MF24 | The same. With episodes seen: **UNCLEAR** MF24 | Not applicable | Trolley (`games-shelves-a`). With hours or copies: **UNCLEAR** MF24 |
| Crate | "Give away". The book opens there, read-only (P-124). | The same (Rooms 6) | The same. How a case of 400 mm goes into it: **UNCLEAR** MF22 | Not applicable | The same |
| Standing or lying | Key R, right click, second finger (Rooms 3). Stored as `stack_id` (Library V14). | The same (`shelf-standing-and-lying-films`) | Lying: no rule for the case: **UNCLEAR** MF22 | Not applicable | The same as a book |
| Face-out | The same control (`face-out-books`). No column yet: **UNCLEAR** MF19 | The same, on a wire stand (`face-out-films`) MF19 | Up to 9 seasons (Rooms, "Face-out") MF19 | Not applicable | The same (`face-out-games`) MF19 |
| Order by hand | Drag. The duster sorts, and "As it was" brings the order back. | The same. The words on the tags: **NOT DRAWN** | The same as a film | Always the order of the numbers | The same. The words on the tags: **NOT DRAWN** |

### Experience

| Fact | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Each time through | One line on the card (Objects) | One line on the card (`film-open`) | A line on the card of the series: **NOT DRAWN** MF3 | A line on the card in the can: **NOT DRAWN** MF3. The strip shows one time only. | One line on the card (`game-open-disc`) |
| Start date | Not applicable: a read has one date (P-018). See question 5. | Not applicable: a showing is one evening | Finished: card. Running: no column. **UNCLEAR** MF8 | Finished: card (Model 4, `started`). Running: the strip says "now", and no column has the start. **UNCLEAR** MF8 | Read: "Jan – Mar 2026" on the line. Running: "Nov 2026 – now" (`game-digital`). **UNCLEAR** MF8 |
| End date | Card, "Write a line" | Card, "Date of show" | Card: **NOT DRAWN** MF3 | Read: strip and card. Change: card only. **NOT DRAWN** MF3 | Card |
| Place of the showing | Not applicable | **GAP** MF12. The card has no line for it. | **GAP** MF12 | **GAP** MF12 | Not applicable: the model has a place only for films and series |
| Hours | Not applicable | Not applicable: the minutes are a fact of the film | Not applicable | Not applicable | One number for each line in the pictures, one number for the game in the model: **UNCLEAR** MF9 |
| Story or everything | Not applicable | Not applicable | Not applicable | Not applicable | A fact of a play in the model, a status "All done" in the pictures: **UNCLEAR** MF6 |
| Episodes seen | Not applicable | Not applicable | Read: dots on the spine, strip | Read: rings, rim. Change: punch the next ring. A wrong punch, and the last one: **GAP** MF13 | Not applicable |
| "Not finished" | Foot of the card: "Not finished? Write why" (P-076) | **GAP** MF8 | "Not finished" (Model 3): **GAP** MF8 | No column and no object: **GAP** MF4 | A line "now" with a review (`game-digital`): **UNCLEAR** MF8 |
| Endless | Not applicable | Not applicable | Not applicable | Not applicable | A printed word (`game-open-disc`), and a status in the model. Its color: **GAP** MF21 |
| Waiting for the next season | Not applicable | Not applicable | A status in the model, in no note about the look: **GAP** MF21 | Not applicable | Not applicable |
| Rating in quarters | Read: card, sticker on the spine. Change: stamp with the brass wheel | Read: card, sticker on the band. Change: stamp with the wheel (`film-open`) | Decided for the spine (P-146), and missing in the newest pictures: **UNCLEAR** MF20. Change: card, **NOT DRAWN** MF3 | Read: strip with the ring, rim without the ring (`series-open-c`). Change: card, **NOT DRAWN** MF3 | Read: card, sticker. Change: the stamp and its wheel are in no picture of a game: **NOT DRAWN** MF30 |
| Review | Card | Card | **GAP** MF3 | **GAP** MF3 | Card |
| Crossing out | Stroke, "Write it again", rubber (P-125) | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 |
| A second time | One more line. The newest is at the top. | One more line | One more line: **NOT DRAWN** MF3 | One more line on the card. All rings are punched already: **GAP** MF13 | One more line |

### Private

| Fact | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Private note | Folded note in the pocket. Press, write, "Fold it back" (P-084). | Folded note with a clip at the card (`film-open`) | One note for each item (Library V9). Its place: **NOT DRAWN** MF3 | Agreed for the card, but the table has no season: **UNCLEAR** MF4 | Folded note with a clip on the card (`game-open-disc`) |
| Crossed-out note | At the foot of the note | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 | **NOT DRAWN** MF30 |

### Sharing

| Fact | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Hidden from friends | Bookplate on the title page (P-110). The list "Only for you" shows each kind again (P-189). | Label on the inspection card: [The mark for friends on the open can](media-rooms.md#the-mark-for-friends-on-the-open-can). The list "Only for you" has it too. | **GAP** MF7. The list "Only for you" shows a hidden series again. | Not applicable: only a complete item can be hidden | **GAP** MF7. The black card in the case is only the list. |
| Ratings, dates, reviews | Boxes on "What friends see" in the address book | The same boxes, from the same component (MF23) | The same | The same (Model 9) | The same boxes, from the same component (MF23). The lid of the console isn't built. |
| Wishlist | The same card | The same box for all rooms (Model 2, question 5) | The same | Not applicable | The same box |
| Hours, episodes, stores | Not applicable | Not applicable | Episodes: the fifth box "Your progress" (P-162) | The same | Hours: the fifth box. Store: always visible, and the small print says it. |
| Place of the showing, story or everything | Not applicable | The place: the box for the dates, and its label says it | The same | The same | Story or everything: the box for the progress |
| The complete room | Friends see it at once (P-163). Its box on "What friends see" closes it. | The same | The same | Not applicable | The same |
| What a friend sees in a visit | The same room in blue, read-only (Objects) | **NOT DRAWN** | **NOT DRAWN** | **NOT DRAWN** | **NOT DRAWN** |

### Actions

| Action | Book | Film | Series as a whole | One season | Game |
|---|---|---|---|---|---|
| Add from a source | Drawer, "One book" or "A list" | Later (P-144). A search finds your own entries by hand | The same | Comes with the series | The same as a film |
| Add by hand | Drawer, "By hand", two sides | Drawer "+ New film", tab "Film" | Drawer "+ New film", tab "Series" | The lines on the other side of the card | Door "+ New game". The card: **NOT DRAWN** MF14 |
| Change the record | Title page of a book added by hand | Head of the card in the can, or a card in a drawer | Head of the card of the complete series, or a card in a drawer | The other side of the card of the series | **GAP** MF1 |
| Change the cover | The same card, for an own record | The same card, for an own record | The same card, for an own record | **GAP** MF11 | **GAP** MF11 |
| Move | Drag, keyboard | The same (Rooms, "The groove and the motions") | The same. Two cases: **UNCLEAR** MF22 | Not applicable | The same |
| Lend | Not applicable as a fact: the model has no loan. The guide proposes an own ribbon "Lent out" and the private note. | The same, when own statuses have an object: MF6 | The same: MF5 | Not applicable | The same: MF6. The slip "If found, please return to" is in section 4. |
| Give away, and for good | Crate, trapdoor | The same | The same | Not applicable: a season goes only with the record | The same |
| Way back | Crate, crossed-out lines, old labels, cut ribbons, "As it was" (Ways back) | Crate and duster exist. The ring with old labels: **GAP** MF29 | The same: **GAP** MF29 | For a punched ring: **GAP** MF13 | The same: **GAP** MF29 |
| Copy to another shelf or room | Not applicable: an item has one place, and each kind has its own room (Model 5) | The same | The same | Not applicable | The same |
| Copy from a friend | Canvas bag, then the cart (P-107) | Allowed with the picture (P-145). The bag, and what is copied: **NOT DRAWN** MF26 | The same | Not applicable | The same. Which platform is copied: **UNCLEAR** MF26 |
| Export | **GAP** MF25 | **GAP** MF25 | **GAP** MF25 | **GAP** MF25 | **GAP** MF25 |

## 3. The gaps, in order of harm

"Decision" says if the stakeholder must decide. The questions are in section 6.

### High: a user can't write or correct a fact, or a table has the wrong form

| # | Mark | What is missing, and where | Proposal | Decision |
|---|---|---|---|---|
| MF1 | **Closed for books, films, and series.** Open for games | **Change a record, and add a season.** `UpdateManualEdition` and `UpdateManualRecord` exist in the catalog, and no object of any room calls them. In the first build, all films, series, and games are entries by hand (P-144). So a wrong title or year stays. A series with the status "waiting for the next season" never gets this season. | **The index card comes back.** Press the printed lines at the top of the item's card (for a book: the title page). The index card from the drawer comes out, filled in, and you write on it as on a new one. You can write on it only when the entry is yours, because the catalog allows only this. For a series, the strip also has a last, empty row "+ Season": a press writes the number and the episodes, and the case gets one can wider. | No |
| MF2 | **GAP** | **Which case a game stands in.** `item` has only the ID of the game. The game has up to 50 editions with a platform and a case (Catalog V6). `holding` in V15 has a platform but no case. The first load needs the shape and the platform, because they give the size (Rooms 8). A game on the wishlist has no copy, so nothing gives its platform. | The item stores the edition that stands on the shelf: platform, case, and own code. You choose it when you add the game, as the last step on the index card. You change it with a press on the platform sign at the head of the play record. | Question 1 |
| MF3 | **DONE** | **The cards of a season and of the whole series.** `series-open-c`, `series-1-c`, `series-long-c`, and `series-40-c` have no review, no private note, and no way to write a date or a rating. Q-059 has the default. | As agreed: the card in the can is the one place for a season, and the card behind the head is the one place for the whole series. **Both must be cards with lines, as the card of a film, not forms with one date:** the model allows several showings of one season. The strip shows the newest line. A press on a row leads to its can. | No: the default of Q-059 |
| MF4 | **UNCLEAR** | **The card of a season shows more than the tables have.** `private_notes` has one text for each item. The opinion ("Not finished") is on the item. So a season has no private note, and a season that you still watch has no rating and no review. | `private_notes` gets a season as a part of its key. It must stay a table of its own, because the filter for friends must not use it (Library V9). The state of a season (`season_progress`) gets the start date, and the rating and review of an unfinished season. | No: it follows from what was agreed |
| MF5 | **DONE** | **The status of a series.** On the shelf it is the color of the strap. In the open case, the strap is gone (`series-open-c`), so you can't read or change the status. | The end of the strap stays in the view at the edge of the lid, beside the head of the strip. Pull it, and the card with the ribbons comes, as for a book. The word stands on the card of the series. | No |
| MF6 | **UNCLEAR** | **The status of a game.** The card prints Playing, Finished, All done, Dropped, Endless. The model has Not played, Playing, Finished, Postponed, Dropped, No end, and own statuses. "All done" is a fact of one play there (`extent`), not a status. The shelf shows a cloth tab, so the status has two objects. For a film, the text doesn't say how the status changes. | One rule for all kinds: the cloth at the item is the status. Pull it, and the ribbon card comes. The card has the word. The five printed words go away. "Story" or "Everything" is a small stamp on the line of a play. The words of the model are the right ones. | Question 2 |
| MF7 | **GAP** for series and games | **Hide an item from friends.** `SetItemHidden` works for each kind. For books, the bookplate is built, and for films the label. The other kinds have no object for it, so no user can hide a series or a game. The page "Only for you" of the address book already lists and shows all kinds (P-189). A new room can have things that the owner wants to hide before a friend comes. | The bookplate in the style of each card, in the same corner: a plate on the title page, a label on the inspection card and on the card of the whole series, a sticker on the play record. One side says "Friends see this film", the other "Only for me". For a film, it is built: [The mark for friends on the open can](media-rooms.md#the-mark-for-friends-on-the-open-can). | No |
| MF8 | **UNCLEAR** | **What isn't finished.** The model says: a line is always finished, and all other facts are on the item (Model 3, rule 1). `game-digital` has a line "Nov 2026 – now" with hours and a review. The strip has "now". No card of a film, a series, or a game has the foot "Not finished? Write why". A running season has no start date in the tables. | **One open line at the top of each card,** in pencil. It is the state of the item, not a finished line: since when, how far, and "Not finished" with a rating and a review. "Finished today" inks it, and it becomes a normal line. An endless game keeps its open line. | Question 4, only about the start date |
| MF9 | **UNCLEAR** | **Hours of a game.** The pictures have hours for each play (41 and 6). The model has one number for the game (`play_progress.minutes`). `docs/media-services.md` has a number for each store. | The line of a play can have its own hours, as drawn. The head of the card has the total. The total is a number of its own, because a service knows only this one. Without it, the card shows the sum of the lines. | Question 3 |

### Medium: a fact has no place, but the rest works without it

| # | Mark | What is missing, and where | Proposal | Decision |
|---|---|---|---|---|
| MF10 | **GAP** | **Your copies.** An item can have 0 to 50 copies (Model 3). The card of a film and of a series has no line for them. The card of a game has one line and no way to change it. The pictures have a shop as free text ("Corner shop, Varna"). The list `GameStore` has only stores for PC. Friends always see the store, so a shop would tell them where the owner buys. | The format stamp of the book room, on each card: press "Stamp your copy", and choose from the ink pad. Several stamps are possible. Films and series: VHS, DVD, Blu-ray, UHD Blu-ray, digital. Games: disc, cartridge, digital, and for a PC game its store. No free text for a shop. | Question 6 |
| MF11 | **GAP** for a season, a game, and a record from a source | **Another cover or poster.** A picture can be glued on only before the item is added. Each season has a poster of its own in the pictures, but `season` has no cover. | The picture is on the index card, so the way of MF1 also changes it: take it off, and glue another one. The can of a season shows the poster of the series with its number. A row of a season on the index card can have its own picture, and `season` gets an optional cover. For an entry from a source, the own picture needs a place on the item: decide it with the first source. | No |
| MF12 | **GAP** | **The place of a showing.** `venue` is cinema, home, or elsewhere (Model 4). `film-open` has only the date, the rating, and the review. | A small stamp at the end of the date: a ticket for the cinema, a lamp for home, a suitcase for elsewhere, each with its word on the ink pad. No stamp means that it isn't known. It is the same on the card of a season and of a series. | No |
| MF13 | **DONE** | **Punching.** The strip punches the next episode. Nothing says how you take a wrong punch back, what the last punch does, and what happens when you watch a season again. The table has one number for each season, not single episodes. | A press on the next ring punches it. A press on the last punched ring closes it again with a round piece of paper. A press on a later ring punches all rings up to it. The last punch writes nothing: the open line of the card offers "Finished today". "Watch again" on the card gives the season a new row of rings. The old line stays. | No |
| MF14 | **Closed for films and series.** Open for games | **The index cards of the new rooms.** No sketch has one ("Not in the sketches", Rooms 9). The film room has only "+ New film", so a series has no way in. | The card has the two tabs "Film" and "Series". On its other side, a series has one row for each season: number, episodes, name, year. "10 seasons with 22 episodes" fills the rows at once. The card of a game has the platforms with their cases, and the expansions. Draw all three cards before F4 and G2. | No |
| MF15 | **DONE** | **Seasons that don't fit the strip.** The catalog allows number 0 (specials), numbers up to 9,999 (years), an unknown number of episodes, up to 10,000 episodes, up to 150 seasons, and a series without a season. The strip has space for about 24 rings and numbers of two digits. | Specials: a can with "S" at the end. Numbers as years: the sticker shows two digits, '98, and the row all four. Unknown episodes: a row with a dashed edge, and each punch adds one ring. More than 24 episodes: a counter "112 of 300" with a dial in place of rings. No season: a case with one can without a number. | No |
| MF16 | **DONE** | **"Can your friends see this room?"** The card "What friends see" has one box for each room of the reader: "Films: friends see this room". | Built, see [Friends in the room](friends-room.md#card-what-friends-see). No question comes for a new room (P-163). | No |
| MF17 | **GAP** | **Expansions of a game.** `game_part` has their names. No card shows them. | A list in the booklet: press the booklet, and it opens at the page "Also in this box". The user reads it there, and changes it on the index card (MF1). The model doesn't store which ones you own or played. That is enough for the first build. | No |
| MF18 | **GAP** | **Printed facts without a place:** the original title and its language, the creators of a series, the name and the year of a season, and the publisher of a game beside its developer. | The head of each card is the place. Film, series, game: the original title in small type below the title, only when it differs. Series: the creators on the card behind the head. Season: name and year in the head of its card. Game: "Developer, for Publisher". | No |
| MF19 | **UNCLEAR** | **Face-out hides the status and the rating.** `face-out-films`, `face-out-games`, and `face-out-books` show no tape, no tab, no ribbon, and no sticker on a face-out item. The model has only `stack_id`, which can't say "face-out". | The cloth of the status stays visible at the upper edge, and the sticker sits at the lower right corner of the front. `item` gets the position as a value of its own beside `stack_id`. | Question 7 |
| MF20 | **DONE** | **The spine of a series.** P-133 wants the year, and P-146 the rating sticker. `shelf-standing-and-lying-films` has both. The newest pictures (`series-sizes-b`, `film-room-b`) have neither. | Bring both back below the dots. On the narrow case of one season, they stand below the number. | No: P-133 and P-146 are decisions |
| MF21 | **GAP** | **Colors and words of the two new statuses:** "Waiting for the next season" and "No end". No note about the look has them. | Two new ribbon colors, for all rooms the same. Draw the ribbon card of each room with its words. | No |
| MF22 | **DONE** | **A series with more than 20 seasons is one item with two cases.** `series-sizes-b` has them on two shelves with the names "Long evenings" and "Long evenings, 2". The model has one place for an item. No note says if a case can lie, or how a case of 400 mm goes into the crate. | Both cases move together and stand beside each other. When a board is full, the second one starts the next board of the same shelf. A case doesn't lie: it stands or is face-out. This is an exception to P-140. In the crate, a wide case stands upright on its short side: it needs 200 × 200 mm of the floor and is up to 400 mm high. The build must check this space. | No |
| MF23 | **DONE** | **What friends see, in three objects.** One text for all: the boxes come from `SharingBoxes` and the small print from the card, and both follow the rooms of the reader. A list finder or a console that a later step builds shows the same card. Today, the card, the back of the empty card, the calling card, and a friend request have the same boxes and the same sentence. The small print names what friends always see. | Built, see [Friends in the room](friends-room.md#card-what-friends-see). The room of a friend's films or games isn't drawn yet: the client can visit it since M7, and the web app can't. | No |
| MF24 | **UNCLEAR** | **The wishlist.** The cart refuses a book with a line. No note says what happens to a film, a series, or a game with episodes seen, hours, or copies. The card of an item on the trolley isn't drawn. | One rule: everything that you did keeps the item off the trolley: lines, an open line, punched rings, hours. Copies and the private note can go along, as the format of a book does. The card on the trolley has the head, the note, and "Friends see this", and no lines. | No |
| MF25 | **GAP** | **Export.** The format is designed (`docs/media-services.md`), and P-147 has the option for private notes. No object in any room starts it. | A flat parcel in the desk drawer: "A copy of your library". Its label has one tick: "with my private notes". The desk is common for all rooms, so one object is enough. | Question 8 |

### Low: small, or it can wait

| # | Mark | What is missing, and where | Proposal | Decision |
|---|---|---|---|---|
| MF26 | **UNCLEAR** | **Copy from a friend.** The bag exists only in the design of the book room. No note says which platform and case a copied game gets. `docs/media-services.md` (MQ20) still says "no picture", against P-145. | The same bag in each room, in the style of the room. The copy takes the record, the picture, and the platform and case of the friend's item. It takes no copies, hours, or lines (Model 9). | No |
| MF27 | **UNCLEAR** | **The light table.** "A book could use it too" (Rooms 2), but the book room has no table, and a book's spine has no picture. Its switch "Standing" looks as if it turns the item. The key R turns the item on the shelf, and at the table it changes only the view. | Books don't have the table. The switch chooses only which of the two pictures you move. Its label says "Picture for standing". It never changes the position of the item. | No |
| MF28 | **GAP** | **A book after it is added:** the ISBN, the language, and the size of an edition are on the index card, and not in the open book. | The index card of MF1 shows them. For a book from a source, the card comes out too, but you can only read it. | No |
| MF29 | **GAP** | **Objects of the book room that the new rooms don't have:** the ring with old labels, the pinned note for a problem, and the delivery crate. The tables of objects in Rooms 2 don't name them. | Add the three to both tables, in the style of each room. The ring hangs above the spare label, as in the book room. | No |
| MF30 | **NOT DRAWN** | **What each card has from the library card.** The model says that crossing out and the private note are the same for all kinds. No sketch shows a crossed-out line, a card with more lines than its height, or the rating stamp beside the card of a game. | One drawing for each card: a crossed-out line, a full card with the count of the next lines, and the stamp with its wheel. | No |


## 4. The reverse check

### Marks without a column

| Where | What it shows | Proposal |
|---|---|---|
| `game-digital`, voucher | "Bought 4 Nov 2026". The model has no date for a copy, and the import doesn't take it. | Remove the line (question 6) |
| `game-open-disc`, `game-open-cartridge` | A shop as free text: "Corner shop, Varna", "Flea market" | Remove it (MF10, question 6). The private note is the place for it. |
| `game-open-handheld` | A slip "If found, please return to", with a name | Remove it. It looks like a field for a loan or for the owner. |
| `game-open-disc` and other fronts | A rating by age (7, 12, 16, 18) | It is a part of an invented cover. The room must not draw one itself. |
| `game-open-disc`, `film-open` | "Disc 1", "Reel 1" | Decoration. Leave the number out, because nobody can change it. |
| `series-open-c` | A poster of its own for each season | `season` gets an optional cover (MF11) |
| `game-digital` | Store of a console game: "Harbor Store". `GameStore` has only stores for PC. | Print "Digital" only. A console has one store of its own. |
| Cards of a season (Q-059) | Private note and review of an unfinished season | New columns (MF4) |
| `face-out-games` and others | The third position | A new value (MF19) |

### Facts with two ways to change them

| Fact | The two ways | One way |
|---|---|---|
| Status of a game | Printed words on the card, and the cloth tab | The cloth tab (MF6) |
| Digital copy | Line on the card, and voucher | The stamp on the card. The voucher shows it. |
| Date and rating of a season | Strip and card | The card. The strip leads to it. |
| Episodes seen | Strip and card of the season | Both punch the same rings. This is the one exception, because it is the action of each evening. |
| "What friends see" | Three objects in three rooms | One card with the same text (MF23). A change is visible in all three. |
| Hidden item | Plate at the item, and the list "Only for you" | Both stay: the list only shows an item again |
| Standing or lying | Key R on the shelf, and the switch of the light table | The shelf (MF27) |
| Title on a tape and on the card | The tape of a film has handwriting (`film-open`) | The tape only shows the title |

### Drawers without a function

The film room has seven drawers with letters, and the games room has two doors "Catalog". The notes say "the index cards of the games". In the book room, all drawers do the same: they add a book.
Nothing in the model is a list of the own items by letter. Proposal: a drawer with letters opens the same index card, as in the book room, and the orange drawer opens it at the side "By hand".

## 5. The same fact, handled differently

| Fact | Book | Film | Series | Game | One rule |
|---|---|---|---|---|---|
| Status on the shelf | Ribbon | Tape | Strap | Tab | Good: a colored cloth at the head of the item. The colors mean the same in all rooms. |
| Change the status | Pull the ribbon | Not written | Not possible | Circle a printed word | Pull the cloth, and the ribbon card comes (MF5, MF6) |
| Word of the status | Title page | None | None | Printed row | On the head of the card, always |
| "Not finished" | Foot of the card | None | None | A line "now" | The open line at the top (MF8). For a book, the foot can stay: it does the same. |
| Private note | Pocket of the card | Clip at the lower left, outside the card | None | Clip at the lower right, on the lines | At the lower right corner, and it never covers a line. In `game-open-handheld`, it covers a review. |
| Hide from friends | Bookplate | Label on the inspection card | None | None | The same corner of each card (MF7) |
| Your copy | One stamp | None | None | Printed line | Stamps (MF10). A book has at most one, the others several. The reason: P-019. |
| Rating stamp | With the wheel | With the wheel | None | Printed numbers without the wheel | The same stamp in the style of the room |
| Rating on small places | Sticker with the ring | The same | The rims of the cans have no ring | The same as a book | Always with the ring, so 8.75 doesn't look like 8 |
| Start date | None | None | For each finished showing | Also while you play | Question 4 and question 5 |
| Friends | Address book | List finder | List finder | Console | Three forms with one content (MF23) |
| Order of the lines | Newest at the top (P-097) | The same | Not written | The same | The same for the cards of a season and a series |

## 6. Questions for the stakeholder

| # | Question | Default | The alternative |
|---|---|---|---|
| 1 | You have one game for two platforms. Is it one case on the shelf, or two? | One case. You choose which one stands there, and the card has a stamp for each copy. | Two cases, each with its own lines and rating. The rule "one item for each game" goes away, and the hours are split. |
| 2 | Can the five printed words on the card of a game go away? You liked these pictures. | Yes. The cloth tab is the status, as in the other rooms, and "Story" or "Everything" is a stamp on a line. | The words stay as a second way. The card then needs space for six words and for your own statuses. |
| 3 | Do you write the hours for each time that you play a game to the end, or one number for the game? | Both: optional hours on each line, as drawn, and one total in the head. A sync changes only the total. | Only the total. The lines lose their numbers. |
| 4 | Do you want to see since when you watch a season or play a game, before you finish it? | Yes, on the open line at the top of the card, in pencil. It can stay empty. | No: only a finished line has a start. The word "now" stays without a date. |
| 5 | Should a book get a start date too? | No. A read keeps its one date (P-018). | Yes: each line can have "from" and "to". It is one more column, and the import can fill it. |
| 6 | Should the card keep the shop and the day when you bought a game? | No. Write it into the private note. Friends would see the shop. | Yes, as two private fields that friends never see. |
| 7 | Does an item with its front to the reader still show its status and rating? | Yes: the cloth at the upper edge, and the sticker in the lower corner | No: the cover is free, and you see both only after a press |
| 8 | Where do you get a copy of your data? | A parcel in the drawer of the front desk | A page of the delivery book on the desk, when imports exist |

## 7. What the next steps need

| Step | It needs these answers first |
|---|---|
| M4, the tables of `library` | MF2, MF4, MF8, MF9, MF10, MF19, and the crossed-out lines with the new facts of a line (start, season, place, story or everything, hours) |
| F6, the open can | MF6, MF7, MF8, MF10, MF12, MF18 |
| F7, the travel case | MF3, MF5, MF13, MF15, MF20, MF22 |
| F4 and G2, the objects of the rooms | MF14, MF29 |
| G1, the open game | MF2, MF6, MF9, MF17 |
| M6, sharing | MF7. MF16 and MF23 are done. |

## 8. What this audit didn't check

- It read 26 pictures, not all. The captions and the text of `docs/media-rooms.md` stand for the others.
- It checked the web app only where a fact of a book had no object: hiding a book and changing an entry by hand. No code calls either of them from the room.
- It didn't measure if the proposals fit on the cards at 11 px.

## 9. What M4 built

M4 built the tables, the calls of `library`, and the rules. The objects of the rooms come with the rooms.

| Gap | In `library` |
|---|---|
| MF2 | The main edition is on the item: platform, case, store of a PC game, and the name and the code of an own platform. `AddItem` can set it. A game on the wishlist can have it too. |
| MF3, MF4 | A line has a season, and each season can have several lines. `season_progress` has the rating and the review "Not finished". `private_notes` has the season in its key. |
| MF8 | Nothing stores an open line. It is the status, the opinion, and the episodes of the item. No kind has a start date (P-162). |
| MF9 | Minutes on each play, and an own total. The total on the card is the own one, or else the sum. |
| MF10 | `holding`: 0 to 50 stamps, no copy twice. No shop and no day of purchase. |
| MF11 | Not built: a cover of a season belongs to `catalog`. Only the part of the cover (P-141) is on the item. |
| MF13 | One number for each season. The call has the new number and the number that the user saw, so it punches one ring, punches several, takes a punch back, and starts the season again with 0. The status stays, also with the last punch. |
| MF19 | `face_out` on the item. The status and the rating don't change. |
| MF24 | The server refuses the move to the cart with the reason: a line, a rating, or a review, also of a season, an episode seen, or an own total. Copies, the parts of the cover, notes, and crossed-out lines go along. |

## 10. What M8 built

M8 built the view models in `shared/client`. "Closed" means that the client has the values, the actions, and the words. No row is closed for the user before
its web object exists. [Architecture](architecture.md#view-models) has the list of the view models.

| Gap | In the client | What a web object still needs |
|---|---|---|
| MF1, MF28 | Closed. `RecordCatalogViewModel.openCard` opens the card of an item: to change a record by hand, or to read another one. `addSeason` adds a season. `CardCatalogViewModel.correctManual` does it for a book by hand. The card of a book from a source isn't there: the open book must show its ISBN, language, and size. | Films, series, and books: done. The way from an open series (F7), and the card of a game |
| MF2 | Closed. `chooseCopy` is the last step on the index card, and `chooseMainCopy` changes it later. | The choice on the card, and a press on the sign of the platform |
| MF3, MF4, MF8 | Closed. `OpenSeriesViewModel` has the card of the series and one for each season, with "Not finished", private notes, and crossed-out lines. | The card in the can, and the card behind the head |
| MF5, MF6, MF21 | Closed: the statuses of each kind with their words, also the own ones. | The end of the strap, the ribbon card of each room, and the two new colors |
| MF7 | Closed: `setHidden` works for each kind. | For a book: done, the bookplate. For a film: done, the label. The mark on the card of a series and a game |
| MF9 | Closed: hours of a play, the own total, or else the sum (P-162). | The fields on the card of a game |
| MF10 | Closed: the stamps of a film and of a series, and the copies of a game. | The line of stamps, and the ink pad |
| MF11 | Closed for the picture of a record by hand. A season has no cover, because `catalog` stores none. | The glue on the index card: done for films, series, and books. For the seasons, a field in `catalog` |
| MF12 | Closed: the place of each showing. | The three stamps |
| MF13 | Closed: a press on a ring, several rings, a punch back, and "Watch again". The last punch offers "Finished today" and writes nothing. | The strip |
| MF14 | Closed: the kinds as tabs, the seasons in rows, many rows at once, platforms with their cases, and additions. | Films and series: done. The card of a game |
| MF15 | Closed: the specials are the last row, a season can have an unknown number of episodes, and more than 24 rings give a counter. | The can with "S", the sticker for a year, and the dial |
| MF17 | Closed: the additions of the open game. | The page "Also in this box" |
| MF18 | Closed: `RecordView` has the original title only when it differs, and the people and the publishers. | The head of each card |
| MF19, MF20 | The face of each item has its status and its rating, so each pose and each spine can show them. | The drawing |
| MF22 | The face has the cases of 20 cans, with the seasons of each strap. | A layout for an item with several cases |
| MF24 | The card of an item on the trolley has a reason in place of its lines. Private notes and copies work. | The card of an item on the trolley |

M8 didn't touch MF16, MF23, and MF25 to MF27. MF29 and MF30 are only objects and drawings.

## 11. What F7 built

F7 built the travel case of a series, see [The series case as built](media-rooms.md#the-series-case-as-built). A row with the mark **DONE** in section 3 is closed for a series. The other
rows here stay open for something else.

| # | What the case does | What is still open |
|---|---|---|
| MF3, MF4 | The card in the can of a season and the card behind the head of the strip have lines, "Not finished", and a private note each. | Nothing for a series |
| MF5 | The end of the strap is beside the head of the strip. A press brings the card of the series with the status card on it. | Nothing |
| MF8 | A season that the reader still watches has "now" on the strip. "Finished today" writes the line. | The games |
| MF10, MF12 | The card of the series has the stamps of the copies. Both cards have the place of a showing. | The copies of a game |
| MF11 | The can of a season shows the poster of the series with its number. | An own poster for a season |
| MF13 | The next ring punches, a later one punches all up to it, and the last hole closes again. The last punch only offers "Finished today". "Watch again" gives new rings. | Nothing |
| MF15 | "S" for the specials, two digits of a year on the sticker and four in the row, a dashed ring for an unknown number of episodes, a dial above 24 episodes, and one can without a number | Nothing |
| MF18 | The creators are in the head of the card of the series, and the original title is below the title when it differs. The name and the year of a season are in the head of its card. | The original title of a film, and the publisher of a game |
| MF20 | The year and the rating are below the dots of the case. | Nothing |
| MF21 | "Waiting for the next season" has a violet ribbon. | "No end" for a game |
| MF22 | The cases stand beside each other and move together. In the crate and on the trolley, one folded case of 109 mm stands for the series. | Nothing |
