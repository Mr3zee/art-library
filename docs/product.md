# Product

Art Library is a personal digital library for books, movies and series, music, and video games.
The goal is the look of the user's own collections. Art Library isn't a social network.

The IDs in parentheses point to the [decision log](DECISIONS.md).

## Items

An item is one piece of art in the collection of one user (P-003):

- A wishlist item has no status, rating, or review.
- A library item has a status and zero or more reads.

A read is one time that the user finished the item (P-018). A read has:

- A date: a day, a month, or a year (P-024).
- A rating: an integer from 1 to 10, optional (P-004).
- A review: text, optional.

A library item has one status (P-005, P-023):

| Status | Meaning |
|---|---|
| Unread | The user has the item and didn't start it. |
| Reading | The user started the item and didn't finish it yet. |
| Read | The user finished the item at least once. |
| Postponed | The user stopped and plans to continue. |
| Dropped | The user stopped and doesn't plan to continue. |
| Custom | A status that the user defines: a name and a color. |

A book has an optional format tag: paper, e-book, or audiobook (P-019).

## Adding a book

A user adds a book in one of three ways (P-022):

- ISBN: the app looks up the edition.
- Title or author: the app shows the editions that match, and the user picks one.
- Manual entry: the user types the metadata and uploads a cover. Use it when the lookup has no result.

## Shelves

- A user has one bookcase with named shelves (P-016).
- The bookcase has two bays. The named shelves fill the bays in turn (P-028).
- A book changes its place only when the user moves it. The size of the window never changes the place of a book (P-037).
- A named shelf is a section of the bookcase with one or more boards. When a board is full, the section gets one more board (P-025).
- The user drags a book to a shelf and to a position on the shelf. The server saves the arrangement.
- The tidy-up action sorts one shelf by author, title, date, rating, or color.

## World objects

Every function of the app is an object in the room (P-006, P-021):

| Function | Object | Action |
|---|---|---|
| Library | Bookcase with named shelves | Drag a book between shelves. |
| Wishlist | Reading wheel of the wishlist | Trays hang between two large wheels, and two of them stand in front of the reader. Each book stays on its tray until the reader moves it (P-235). Drag a book from the wheel to a shelf to move it to the library. |
| Book details | The book | Pull the book from the shelf. The book turns its cover to the user and opens. |
| Reads | Library card in the pocket of the book | Write a date and a review on a new line. Stamp the rating. |
| Quarters of a rating | Brass wheel on the rating stamp | A click, the mouse wheel, a drag, or the arrows turn it to .00, .25, .50, or .75. A whole rating stays one press (P-082). |
| Why a book isn't finished, and the next lines of a long card | Foot of the library card | It offers to write why a book isn't finished. On a long card it shows the next lines. |
| Private note | Folded note in the pocket of the library card | A press takes it out and unfolds it on the title page. "Fold it back", a press beside it, or Escape saves it and puts it back. Only the owner sees it (P-084). |
| Hide a book from friends | Bookplate on the title page | One side says "Friends see this book", and the other side "Only for me". Press the plate to turn it over, and press it again to turn it back. It is there also before the first friend, and for a book on the wheel. The spine has no sign of it (P-110). |
| Hide a film from friends | Label on the print inspection card of the open can | One side says "Friends see this film", and the other side "Only for me". It turns over and back as the bookplate of a book. It is there also for a film on the wheel. The can has no sign of it (P-110). |
| Latest rating | Sticker at the foot of the spine | The whole number in a ring. The filled part of the ring shows the quarters. It is the rating of the latest read, or of the line "Not finished" (P-027, P-083). |
| Status | Ribbon bookmark of the book | The color of the ribbon is the status. Pull the ribbon to change the status. |
| Add a book | Card catalog drawer | Pull a drawer and type an ISBN, a title, or an author on its index card. Choose the wheel or a shelf. The crank of the low counter beside the drawers turns, its two flaps open, and the book comes up on the platform of the lift and goes to its place. An unwanted book goes into the crate. |
| Add a book by hand | The card "By hand" in the drawer | Write the title and the details on the two sides of the card. Glue a picture of the cover to it. |
| Correct a book added by hand | The words "Correct the record" on the title page | The book goes back, and its filled card comes out of the drawer. "Write it down" saves the changes, and "Leave it" keeps the record as it was. |
| Add many books | The card "A list" in the drawer | Write one ISBN on each line, and press "Order them". "Stop here" ends the list. The books come with the porter's trolley. |
| New books wait | Folded card "Delivery" on the bookcase | It comes out of the drawer when the app found the books of a list, and it says how many wait. Press it to call the trolley. |
| Unpack new books | Porter's trolley | It brings the books in loads. Drag a book to a shelf, to the wheel, or into the crate, or press it and choose a place. The trolley goes out of the way of the shelf behind it. |
| Open a bundle | Strings around the books on the trolley | Pull a bow. The string opens and sinks to the deck. A pull on a book opens it too. |
| The list of the delivery | Printed label of the porter's trolley | It says how many books came, and which load this is. Press it to take the packing slip out. |
| All new books at once, and lines without a book | Packing slip on the porter's trolley | "All to the wheel", "All to one shelf", and "Bring them back". Correct a line without a book, or strike it out. "Later" sends the trolley away with its books, and "Send it back" gives up the list. |
| Shelf name | Brass label holder on the shelf | Type on the paper label. |
| Order of the shelves | The same label | Drag the label to another shelf. A finger holds the label a moment first. Drag it back to take the move back. |
| New shelf | Spare label holders on the wall | Take one and type the name. |
| Give a book away | Wooden crate on the floor | Drop the book into the crate. It stays there until you empty the crate. Press a book to put it back. Pull the ring two times, and the books fall through the floor for good. |
| Reason why something isn't saved | Paper slip | It says why, for example that the server doesn't answer. "Try again" does the action again, and "Put away" removes the slip. It has no time limit. Each action has its own way back in the world (P-116, P-117, `docs/ways-back.md`). |
| Put a book back | The room around the open book | Click the room beside the book, for example the empty place on the shelf, or press Escape. The book closes and returns to its place (P-081). For the keyboard and a screen reader, the book has an invisible "Put back" button, and its focus mark goes around the book. |
| Reason for a refused drop | Sign on the axle of the wheel | The sign names the wishlist. When the wheel refuses a book, the sign turns and shows the reason. |
| Move through the shelves | Brass lever on the side of the bookcase | Pull the lever up or down. The shelves travel inside the case and stop on a whole shelf. The mouse wheel and a swipe operate the lever (P-039). |
| Move through the wishlist | Crank, scale, and counter of the wheel | Pull the crank up or down. The wheel turns and always stops at a whole tray (P-229). The mouse wheel and a swipe turn it too. |
| Turn an item | Item on its shelf | Press R, right-click it, or hold it and tap with a second finger. It stands, lies in a stack, or shows its front cover. On a full board, the last items go to the next board. |
| Tidy up | Feather duster on a hook | Hold the duster over a shelf. A thin brass rail comes out below its handle, and five paper tags hang from it: author, title, date read, rating, or color. Pick one. The books move to their new positions. |
| A problem of the room | Note on a pin in the wall above the bookcase | The message is in ink and the cause is in pencil, without a code. The note is readable with the lamp on and off. |
| Bring a removed shelf back | Ring with old labels on the wall | It keeps the labels of removed shelves, at most 10. Hang a label up again, or throw it away in two steps (P-126). |
| Go back to the order made by hand | Sixth tag of the duster | "As it was" brings back the order from before the tidy-up. The tag is there only when such an order exists. |
| Bring a removed own status back | Cut ribbon on the ribbon card | It keeps a removed own status. Sew it on again, or throw it away in two steps. |
| Cross out a line or a private note | Stroke of the pen on the library card or the note | The line stays, faded. Press it and choose "Write it again" to bring it back (P-125). |
| Remove a crossed-out line for good | Rubber | Press "Rub it out", then "Rub all of it out". |
| Visit a friend | Wide sliding door | It covers the room and opens as far as the friend's library is loaded. Press the gap to go in early (P-106). |
| Go home from a friend | Edge of the door with a brass handle | Pull or press it, or press Escape. |
| Whose room it is | Folded card on the bookcase | It has the name and the complete address of the friend. |
| A visit isn't possible | Note pinned to the shut door | It has the reason, "Take the card back", and "Knock again" where another try can help. |
| Load the library | Hanging lamp | The lamp is lit when the library is loaded. Pull the cord to load the library again. When the loading fails, the lamp is out and a pinned note shows the reason. |
| Front desk | Bell on the bookcase with the card "Front desk" | Ring the bell. The front desk comes into view. The bell, a click into the room, or the Escape key sends it away. |
| Sign in, account | Reader's card in the slot of the front desk | Write on the lines and push the card down into the slot. Pull the card up out of the slot to leave the library. |
| Go to the keeper's side | Brass key with a paper tag on the front desk | Only the administrator has the key. Press it to walk along the desk to the place for the care of the library. The key, a press into the room, or the Escape key leads back to the card. The tag says when the key of the library needs attention. |
| Registration | Blank card "New reader" behind the reader's card | Pull it forward, write on the lines, and push it into the slot. It is there only when the library takes new readers. |
| Sounds | Bell with a felt cap in the desk drawer | Put the cap on the bell for silence. |
| Sounds, without the desk | Small bell with a red felt hood on the wall | Press it to switch the sounds off or on. It shows the same choice as the bell in the drawer. |
| Motion | Brass slide in the desk drawer | Move the knob to one of three notches: calm, as this device, lively. |
| Version | Printed card in the desk drawer | Read the version, or follow the link to the releases. |

## Designs

A user changes the look of every object within bounds and shares the result (P-008). Milestone 1
has one design, the warm wooden study (P-017). The design editor is in milestone 3.

## Friends

Friends are in milestone 2. The design is [Friends and federation](federation.md).

- A user visits another library only when the two users are explicit friends (P-009). A friend can be on another instance (P-012).
- A visitor moves the shelves, takes a book, opens it, and reads the library card. A visitor can put a copy of a book on the own wishlist wheel. A visitor changes nothing in the room of the owner, and can't comment (P-010, P-047).
- A user can't see the friends of a friend (P-010). The app has no search for users and no list of users (P-045).
- The owner doesn't learn about visits (P-049).

The objects for friends (P-048):

| Function | Object | Action |
|---|---|---|
| Friend requests | Letters in the brass rack | A letter slides down the chute into the rack beside the address book, without a sound and without a number (P-048). A press takes the front letter. |
| Answer a friend request | Friend request | Accept it, and it becomes a card in the address book. Decline it or block the address with two pulls: the first one says what happens, the second one tears the letter. The sender doesn't learn about it (P-046). |
| Friends | Address book in the brass rack | Press the book beside the bell. Each friend has one card. A sent request is a card in pencil, and it disappears after 30 days. |
| Friends, in the room of the films | Television set for friends | It has every function of the address book (P-238). Press the set or its rack to go near (P-264). Each friend, each sent request, and each open invite has a cartridge in the rack. "You" is the first one, and "+ New" is the last one. "Visit" puts the cartridge into the set. When the library of the friend doesn't answer, the glass shows snow and the reason. |
| Letters, in the room of the films | Gray cartridge of a letter | The television pushes it out, and it goes to the place after "You". A coral band without a word is a friend request, and a white band has a word for each other letter (P-288). Press it to read the letter and to answer it. A letter that is answered or taken back goes away, in both rooms. |
| End a friendship, block | Card of a friend | "Remove" or "Block" says what happens. A second pull tears the card, without an undo (P-109). |
| A request on its way | Pencil card of a sent request | The day it was sent, and the day it goes away. The rubber takes the request back with two presses. It looks the same for each result (P-046). |
| Invite links | Calling cards in the pocket of the address book | Write a link for one person and copy it. The list above the pocket has the cards that you gave away. Two pulls tear a card, and its link stops (P-057). |
| What friends see | Card "What friends see" in the address book | Boxes for all friends: ratings, dates, reviews, and the wishlist, and the progress for a reader with films or games (P-162). One box for each room opens or closes it for friends (P-163). Friends see nothing before the reader confirmed the card one time (P-170). |
| Hidden items | Page "Only for you" in the address book | See the hidden items of each room, and show an item to friends again. The bookplate of the open book and the label of the open film hide them. |
| Add a friend | Empty card in the address book | Write an address on the card, or paste an invite link. An invite link works one time, for 7 days (P-045). |
| Visit | The door | Go through the door to the room of a friend, and back. |
| New lock | Letter about a new lock | When the lock of the library of a friend changes, the letter shows both keys and asks the user to confirm the new one (P-053). |
| News about friends and the account | Other letters | A used invite, an invite that isn't valid, the first news that friends exist, a new password with a link, and the key of the library. "Put it back" keeps a letter. "Put away" removes it, where its kind allows this. |

What friends see (P-042 to P-044):

- The wishlist wheel, unless the owner hides it.
- The ratings, the dates, and the reviews of the reads. The owner has one switch for each of the three.
- Every book, except the books that the owner hides. A hidden book leaves no gap and no number.
