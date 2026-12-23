# Questions about import and sync

The stakeholder answered these questions on 2026-12-24. The answers are the rows P-067 to P-077 of the
[decision log](DECISIONS.md). They differ from the first option in Q3 (ratings in steps of 0.25), Q7 (each owner
registers an own app), Q8 (private notes become a private field), and Q9 (a rating without a read).

## Q1. Which services come first?

Goodreads shut down its feeds in October 2026, so it can't be the first continuous sync.

| Option | Consequence |
|---|---|
| **A. The Goodreads file, then the Hardcover connection** | The most common source first, then the only large service with a sanctioned API |
| B. The Goodreads file, then the StoryGraph file | Two imports soon. The continuous sync comes later. |
| C. The Hardcover connection first | Continuous sync from the start, but few users have their history there |

## Q2. Can a read have no date?

Many imported books are "read" without a date. Today a read needs a date, and the rating and the review belong to the read.

| Option | Consequence |
|---|---|
| **A. Yes. The library card shows an empty date line.** | No false data and no loss. A small change in the library comes first (S1). |
| B. No. The book gets the status "read", without its rating and review. | No change in the library, but ratings get lost |
| C. No. The user types a year before such a book goes to a shelf. | No loss, but much work for a large library |

## Q3. How do stars become a rating from 1 to 10?

| Option | Consequence |
|---|---|
| **A. Double the stars and round half up** | 4 stars become 8, and 3.75 stars become 8. 4.75 and 5 stars both become 10. |
| B. Double the stars and round down | 4.75 stars become 9, so 10 stays for 5 stars only. 3.75 stars become 7. |
| C. Stretch the scale | 1 star becomes 1, and 3 stars become 6. The numbers don't look like the stars. |
| D. The user selects A or B for each source | Exact, with one more choice on the packing list |

## Q4. Where do "to-read" books go?

| Option | Consequence |
|---|---|
| **A. To the cart. Books that the source marks as owned go to a shelf as unread.** | It fits the meaning of the cart. A user with 1,000 "to-read" books gets a very full cart. |
| B. All to the cart | One simple rule. Owned books are on the wishlist. |
| C. All to a shelf as unread | The bookcase shows books that the user doesn't have |
| D. They stay in the crate until the user selects a place for the group | No wrong guess, one more step |

In each option, the books wait in the crate until the user moves them.

## Q5. Which object holds the imported books?

| Option | Consequence |
|---|---|
| **A. A wooden crate on the floor with a paper label, and a delivery book on the desk** | It holds many books, and card dividers show the shelves of the source |
| B. A parcel that the user unwraps | A nice moment for a few books, but not clear for 2,000 books or for repeated deliveries |
| C. A second cart | An existing object, but easy to confuse with the wishlist |

## Q6. What happens when a book in the room changes at the source?

A sync never overwrites a value that the user changed here, in all options.

| Option | Consequence |
|---|---|
| **A. A slip in the book. The user accepts or declines. A connection has a switch to accept without a question.** | Nothing in the room changes by itself. An active reader stamps some slips each week. |
| B. The change applies at once, and the delivery book lists it | Less work, but ribbons and stickers change without the user |
| C. Only new books come in. Later changes are ignored. | The simplest version. A finished book stays "reading" here. |

## Q7. How does an instance connect to Hardcover?

Hardcover asks apps to use OAuth and not to ask users for a personal key.

| Option | Consequence |
|---|---|
| **A. The project registers one app at Hardcover. All instances use its public ID.** | The user types a short code. The stakeholder needs a Hardcover account and registers the app. |
| B. Each self-hoster registers an own app | No shared app that Hardcover can block. One more step in the setup. |
| C. No connection, only the Hardcover file | No tokens in the project, and no continuous sync |

## Q8. What happens to private data of the source?

Examples are the private notes of Goodreads and the private books of Hardcover.

| Option | Consequence |
|---|---|
| **A. Private notes aren't imported. Private books arrive hidden from friends.** | No private text can reach a friend. The notes stay in the file of the user. |
| B. Private notes become a new private field on the library card | Nothing gets lost. A new field in the library and in the filter for friends. |
| C. The user selects for each import | The most freedom, and the easiest way to share a note by mistake |

## Q9. What happens to the rating and the review of a book that isn't finished?

Other services permit a rating for a dropped book. Here, only a read has a rating, and a read is a finished book.

| Option | Consequence |
|---|---|
| **A. The packing list shows them, and the library doesn't get them** | The model stays simple. The user can add a read by hand. |
| B. The import creates a read for the dropped book | The rating is visible, but the card shows a finished book |
| C. A library book can have a rating and a review without a read | The correct model for dropped books. A larger change in the library, the card, and the sticker. |

## Q10. How careful is the import with matches that aren't sure?

| Option | Consequence |
|---|---|
| **A. Bulk actions take "sure" and "likely" books. Only "unsure" books wait for an answer.** | Fast. Some books have the cover of another edition until the user changes it. |
| B. The user confirms each book that has no ISBN match | No wrong edition, but much work for old libraries and e-books |
| C. Bulk actions take all books. "Unsure" books become manual books with plain covers. | The fastest way. More books without a cover. |
