# Visual audit of the world elements

Each element of the rooms gets a check of its look and of all its motions, alone and by day and at night. `web/catalog/elements.ts` has the list.
`pnpm catalog:shoot` and `pnpm catalog:page` in `web/` make the pictures and the page, see "The catalog of the elements" in
[architecture.md](architecture.md). The page reads this file.

| State | Meaning |
|---|---|
| Not checked | Nobody looked at the element yet. |
| Findings open | The element has findings that nobody fixed. |
| Fixed, to check again | All findings are fixed, and the independent critic didn't look again yet. |
| Passed | The independent critic and the coordinator found nothing more. |
| Sent back by the stakeholder | The stakeholder looked at the element and wants a change. The finding has the words of the stakeholder. |

How to write a row:

- Write each finding short and concrete, and put a semicolon between two findings. A cell has no other semicolon and no vertical bar.
- "What changed" is the last finding that was fixed. "Commit" is the commit of this change.
- The rows have the order of the list. A test compares the IDs and the names.

| ID | Name | State | Findings | What changed | Commit |
|---|---|---|---|---|---|
| `books-bookcase` | Bookcase | Not checked | | | |
| `books-boards` | Shelf boards | Not checked | | | |
| `books-doors` | Doors in front of the free space of a bay | Not checked | | | |
| `books-label` | Brass label holder on the shelf | Not checked | | | |
| `books-lever` | Brass lever on the side of the bookcase | Not checked | | | |
| `books-drawers` | Card catalog drawers | Not checked | | | |
| `books-cart` | Library cart of the wishlist | Not checked | | | |
| `books-cart-sign` | Standing sign on the cart | Not checked | | | |
| `books-cart-lever` | Lever of the cart | Not checked | | | |
| `books-lamp` | Hanging lamp | Not checked | | | |
| `books-bell` | Brass bell on the wall | Not checked | | | |
| `books-duster` | Feather duster on its hook | Not checked | | | |
| `books-note` | Note on a pin in the wall | Not checked | | | |
| `books-spare-label` | Spare label holders on the wall | Not checked | | | |
| `books-old-labels` | Ring with old labels on the wall | Not checked | | | |
| `books-way-sign` | Signs to the other rooms | Not checked | | | |
| `books-crate` | Wooden crate on the floor | Not checked | | | |
| `books-chair` | Reading chair | Not checked | | | |
| `books-column` | Column between two rooms | Not checked | | | |
| `books-wall` | Wall with old paper and painted boards | Not checked | | | |
| `books-floor` | Floor | Not checked | | | |
| `book-standing` | Book that stands | Not checked | | | |
| `book-row` | Row of books with rating stickers | Not checked | | | |
| `book-lying` | Books that lie in a stack | Not checked | | | |
| `book-front` | Book with its cover to the front | Not checked | | | |
| `book-open` | Open book | Not checked | | | |
| `films-cabinet` | Walnut cabinet | Not checked | | | |
| `films-label` | Embossed tape with the name of a shelf | Not checked | | | |
| `films-lever` | Loop of film on the side of the cabinet | Not checked | | | |
| `films-drawers` | Card catalog drawers of the films | Not checked | | | |
| `films-trolley` | Trolley of the wishlist | Not checked | | | |
| `films-trolley-sign` | Sign on the trolley | Not checked | | | |
| `films-trolley-lever` | Lever of the trolley | Not checked | | | |
| `films-lamp` | Orange dome lamp | Not checked | | | |
| `films-speaker` | Speaker for the sounds | Not checked | | | |
| `films-phone` | Telephone that calls the front desk | Not checked | | | |
| `films-duster` | Feather duster with a painted handle | Not checked | | | |
| `films-note` | Note on a pin in the wall of the films | Not checked | | | |
| `films-spare-label` | Spare orange tapes on the wall | Not checked | | | |
| `films-old-labels` | Ring with old tapes | Not checked | | | |
| `films-way-sign` | Sign back to the books | Not checked | | | |
| `films-crate` | Painted crate on the floor | Not checked | | | |
| `films-projector` | Projector beside the cabinet | Not checked | | | |
| `films-wall` | Sand wall with arches | Not checked | | | |
| `films-floor` | Floor of the film room | Not checked | | | |
| `can-standing` | Film can that stands | Not checked | | | |
| `can-thicknesses` | Three thicknesses of a can, and the can of a series | Not checked | | | |
| `can-row` | Row of cans with rating stickers | Not checked | | | |
| `can-lying` | Cans that lie in a stack | Not checked | | | |
| `can-front` | Can with its lid to the front | Not checked | | | |
| `can-open` | Open can | Not checked | | | |
| `can-lid` | Lid of the open can | Not checked | | | |
| `can-reel` | Reel in the open can | Not checked | | | |
| `can-leader` | Film leader with the countdown strip | Findings open | Stakeholder: "looks terrible"; the outline is jagged where the leader leaves the reel; the black is a flat fill; the bend into the countdown strip is crude | | |
| `can-card` | Print inspection card | Not checked | | | |
| `film-seasons` | Season lines on the card of a series | Not checked | | | |
| `can-friends-label` | Label for friends on the inspection card | Not checked | | | |
| `film-catalog` | Catalog cards of the films | Not checked | | | |
| `paper-library-card` | Library card in the pocket of the book | Not checked | | | |
| `paper-entry` | New line on the library card | Not checked | | | |
| `paper-ink-pad` | Ink pad and rating stamp with its brass wheel | Not checked | | | |
| `paper-crossed-line` | Crossed-out line and the rubber | Not checked | | | |
| `paper-private-note` | Private note | Not checked | | | |
| `paper-bookplate` | Bookplate on the title page | Not checked | | | |
| `paper-format` | Format stamp on the title page | Not checked | | | |
| `paper-ribbon` | Ribbon bookmark of the book | Not checked | | | |
| `paper-ribbon-card` | Ribbon card with the statuses | Not checked | | | |
| `paper-label-editor` | Paper label in the hand | Not checked | | | |
| `paper-targets` | List of shelves to choose from | Not checked | | | |
| `paper-old-labels` | Old labels in the hand | Not checked | | | |
| `paper-crate-strip` | Strip of paper at the crate | Not checked | | | |
| `paper-problem-slip` | Paper slip with a problem | Not checked | | | |
| `paper-find-card` | Index card: find a book | Not checked | | | |
| `paper-hand-card` | Index card: write a book by hand | Not checked | | | |
| `paper-list-card` | Index card: a list of ISBNs | Not checked | | | |
| `desk` | Front desk | Not checked | | | |
| `desk-drawer` | Drawer of the desk with the bell, the felt cap, and the brass slide | Not checked | | | |
| `desk-reader-card` | Reader's card in the slot of the desk | Not checked | | | |
| `desk-bell` | Bell on the bookcase with the card "Front desk" | Not checked | | | |
| `friends-rack` | Brass rack with the chute for the letters | Not checked | | | |
| `friends-letters` | Letters in the brass rack | Not checked | | | |
| `friends-address-book` | Address book in the brass rack | Not checked | | | |
| `friends-pages` | Pages of the address book with the cards of friends | Not checked | | | |
| `friends-sharing` | Card "What friends see" | Not checked | | | |
| `friends-pocket` | Pocket with the calling cards | Not checked | | | |
| `friends-calling-card` | Calling card | Not checked | | | |
| `friends-card` | Card of a friend | Not checked | | | |
| `friends-empty-card` | Empty card for a new friend | Not checked | | | |
| `friends-letter` | Friend request | Not checked | | | |
| `friends-clasp-slip` | Slip at the closed clasp | Not checked | | | |
| `visit-door` | Wide sliding door | Not checked | | | |
| `visit-door-note` | Card and note on the door | Not checked | | | |
| `visit-name-card` | Folded card with the name of the friend | Not checked | | | |
| `shutter-slats` | Shutter of oak slats | Not checked | | | |
| `shutter-curtain` | Curtain of velvet | Not checked | | | |
| `no-card` | Page for a browser without a graphics card | Not checked | | | |
| `mirror` | Lists of the library without the 3D room | Not checked | | | |
