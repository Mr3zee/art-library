# Friends in the room

This note is the design of the objects of friends, visits, and the administration. Steps 1 to 5 and step 8 of the [build steps](#6-build-steps) are built: the address
book, adding a friend, the letters, the room of a friend, the sliding door, and the bookplate. The services and the client API exist, see [Friends and federation](federation.md). Sections 1 and 2 are for the stakeholder, and the rest is for the builders. The IDs in
parentheses point to the [decision log](DECISIONS.md). The logic is the same in each room, and a room can show the friends as another object, see
"Friends in a room" in [Architecture](architecture.md). This note describes the book room. The film room has a television set in place of the address book, see
[A television set for friends](film-friends-set.md).

## 1. The idea in one page

Friends need one small thing in the library view: a brass rack on top of the bookcase, right of the bell "Front desk". An **address book** stands
in it, with the gilded word "Friends". **Letters** stand beside the address book when somebody wrote to you. All other things come only when you
need them, as the front desk does today.

**I add a friend.**

1. You press the address book. It comes to you and opens.
2. You take an empty card and write the address of your friend on it, or you paste an invite link. The card shows the complete address and what
   this person will see. You push it into the book. It stays there in pencil until your friend accepts.
3. Or you take a calling card out of the pocket of the cover. It has an invite link for one person. You copy the link and send it with your own
   messenger. A stub stays in the pocket. When you tear up the stub, the link stops.
4. When somebody asks you, a letter slides down a brass chute into the rack. It has no number and no sound (P-048). You open it, and you accept or
   decline.

**I visit a friend.**

1. You take the card of Kim out of the address book. A wide wooden **sliding door** comes from the right and covers your room. The card goes into
   the brass holder on the door.
2. When Kim's library answers, the bolt opens. The door slides back as far as the library is loaded, and you see the first shelves through the
   gap. A small library opens in one motion. In a large one, you can press the gap and go in earlier.
3. Kim's room has a wallpaper of another color. Kim's name and address stand on the bookcase, in the place of your front desk bell. The edge of the
   sliding door stays visible at the right side. Your duster, your spare labels, your crate, and the letters on your card drawers aren't there.
4. You move the shelves, take a book, open it, and read its library card. You can't change anything.
5. To go home, you pull the edge of the door. It closes, and it opens again on your own room.
6. When a visit isn't possible, the door stays shut, and a note on it has the reason. The four reasons of P-090 are: offline, too large, library
   changed, and checking the key.

**I take something home.** Your **canvas bag** hangs in Kim's room, on the hook of your duster. You drop a book into the bag. The book of Kim goes
back to its shelf, and a copy stays in the bag. At home, the copies go from the bag onto your wishlist cart. From there you put them on a shelf, as
each other book of the cart.

**Why one sliding door.** You rejected a door as the sign for the load, because a high door looks strange in a wide window. A door in the wall has the
same problem, and one more: the room on the screen is about 80 cm high, and no wall is free. This door has no such proportion. It belongs to
your place in front of the room, as the front desk does. It is as wide as each window, wide or narrow, and it slides sideways. The shutter of the
first load goes up, so nobody takes one for the other.

| Object | The alternative | Why not |
|---|---|---|
| Sliding door in front of the room | A door in the wall left of the bookcase, as P-048 describes it | The room must get wider, so all books get smaller, or the camera must first go to another wall. Both rooms are in the picture while the door is open. |
| Letters in the rack | Letters on the floor below a mail slot (P-048) | The door isn't in the library view, so you don't see a letter on its floor. |
| Address book | A board with a brass plate or a key for each friend | It is beautiful with 12 friends. It doesn't work with 0 or 200, and a full address doesn't fit on a plate. |
| Canvas bag | Your own cart rolls along | Your friend's cart stands there too. Two equal carts make it unclear which one is yours. |
| Other wallpaper, name, and edge of the door | The same room with other light | At night, all rooms have the same light. |

## 2. Decisions for the stakeholder

| # | Question | Recommended default | What the alternative costs |
|---|---|---|---|
| 1 | Is the door to a friend one wide sliding door in front of the room, and not a door in the wall? This changes a part of P-048. | Yes | A door in the wall needs a new wall with its own camera place and two rooms in one picture. It is the most expensive part then. |
| 2 | Do letters stand in the rack on the bookcase, and not on the floor? This changes a part of P-048. | Yes | Letters on the floor need the door in the library view. |
| 3 | Do copies go into a canvas bag, and at home from the bag onto your cart? | Yes | Your own cart in the friend's room needs a second cart, and the room has space for only one in a wide window. |
| 4 | Do all friends' rooms have the same second wallpaper? | Yes, a deep blue, until users make own designs in milestone 3 | A color for each friend needs a rule for the color, a check of each color at night, and later a way out when friends have own designs. |
| 5 | Does a book that you hide from friends have a sign on its spine? | No. Only the open book shows it. | A sign on the spine needs space on spines of 6 mm, and each person in front of your screen sees which books you hide. |
| 6 | Does the removal of a friend take effect at once, without the 8 seconds for "take back"? | Yes. The card first shows what happens, and a second pull tears it. | With 8 seconds, the friend can still visit during this time. |
| 7 | Are the switches for friends on a card in the address book, and not in the drawer of the front desk? | Yes | You need the switches when you add a friend. From the drawer, the first friend request must send you to the desk and back. |
| 8 | Does the address book also stand there when the administrator turned off the contact with other instances? | Yes. Friends on the same instance still work in this mode. | To hide it, the app must know if the instance has other users. No call returns this to a user, for good reason: the app has no list of users (P-045). |
| 9 | Is the administration a plain page outside the room, with a small brass key in the desk drawer that opens it? | No: it is a part of the front desk (P-108) | Tables with accounts and test results as room objects cost about as much as all objects for friends, for one person who uses them a few times. |

## 3. Objects

### The parts that exist

The design uses these parts and doesn't replace them:

| Part | Used for |
|---|---|
| `defineObject` in `web/src/world/objects/RoomObject.ts` | The rack, the name card, the bag. The pointer, the keyboard, and the DOM mirror get the same items. |
| `PaperLayer` and `useWholeLines` | All papers in front of the reader |
| `DeskObject`, `planDesk` | The pattern for a thing in the place of the reader. The sliding door follows it. |
| `Engine.setAway`, `Engine.arrange`, `ItemField.forget` | The change of the books in the one bookcase |
| The way of a book out of a drawer (`Actor.emerge`) | The way of a copy out of the bag |

### Places

All numbers come from `room.ts` and `framing.ts` with the tokens of the warm study. The room is 1,369 × 794 mm. The top of the bookcase is at 696 mm.

| Object | In the room (mm) | 1150×650, one view | 820×600, three camera stops | 390×844, three camera stops |
|---|---|---|---|---|
| Address book in the rack | x 535 to 597, y 696 to 778 | x 453 to 503 px, y 13 to 80 px | Stop 1: x 404 to 451 px. Visible at all stops. | Stop 2: x 54 to 100 px, y 173 to 234 px. Not visible at stops 1 and 3. |
| Letters in the rack | x 605 to 693, y 696 to 758 | x 510 to 582 px | Stop 1: x 457 to 524 px. Visible at all stops. | Stop 2: x 106 to 172 px. Not visible at stops 1 and 3. |
| Chute | Above the letters, up to the ceiling | The lowest 36 mm of the wall above the letters | The same | About 250 mm of it is visible. |
| Name card, only in a visit | Near the place of the bell and its card, x 340 to 480 | x 293 to 408 px | Stop 1: x 257 to 363 px | Stop 1: x 254 to 359 px |
| Bag, only in a visit | On the hook of the duster, x 984 to 1096, y 510 to 650 | x 820 to 912 px, y 118 to 232 px | Stop 2: x 606 to 691 px | Stop 3: x 76 to 160 px |
| Edge of the door, only in a visit | In the place of the reader | 26 px at the right edge | The same | The same |

- A target smaller than 44 px gets a larger hotspot.
- On a phone, a letter isn't in the first view. The rack can't be nearer to the middle, because the bell is there. The mirror has the item at each stop.
- With the edge of the door, the camera limit at the right moves by the width of the edge. So the edge covers the wall and not the cart. At the first
  two stops of a phone, it covers an upright of the bookcase.
- The pinned note about a failed load uses a part of the place of the name card. It never comes in a visit, because the door shows the reasons there.
- The open address book has two pages in a window from 700 px. Below, it shows one page, and the other half is outside the window.

### Rack, chute, and letters

A rack of brass wire with two spaces. The chute is a flat brass channel on the wall. Its lower end is above the space for the letters.

| State | What the reader sees |
|---|---|
| No letter | The address book alone |
| 1, 2, or more letters | One, two, or three envelopes. Three is also the picture for 100 letters. No number (P-048). |
| `GET /friends` failed | The address book has a closed clasp. A press on it shows a note: "The address book doesn't open at the moment. Your own library works." |

| Action | Motion |
|---|---|
| A letter arrives while the room is open | The envelope slides out of the chute and falls into the rack. No sound (P-048). |
| Letters are there at the first load | They stand in the rack when the shutter goes up. |
| Press a letter | The first envelope rises out of the rack, comes to the reader, and its flap opens. The sheet slides out. |
| Accept | The reader signs the sheet: the name is written on its line. The sheet becomes a card, and the card goes into the address book. |
| Decline | The sheet goes back into the envelope, and the reader tears the envelope. Both halves sink out of the view. |
| Escape, or a press beside the letter | The sheet and the envelope go the same way back into the rack. Nothing changes. |

The letters come from four sources. The client puts them into one list, the oldest first. The time of a letter is the time of its cause, and it comes
from the server. So each letter has the same place after a reload:

| Letter | Time |
|---|---|
| A `Letter` of the API: a request, "asks again", "invite used" | `Letter.receivedAt` |
| New lock | `NewLock.changedAt`: the time when the own instance got the new key. For a sent request, not before `SentRequest.sentAt`. |
| Invite not valid | `SentRequest.endedAt`: the time of the second check |
| Password link used | `Account.passwordLinkUsedAt` |
| Key of the instance | The later one of its causes: `InstanceKey.currentSince` for a missing backup, and the start of the day `ownKeyRejectedSince` for a refused key. The server gives no time of the day here, because it could show when a user had contact (P-049). |
| Friends exist now | None. It is always the oldest letter: the account got it before it could have a friend. |

At the start, the answers of the server come one after the other. Until all of them are there, the rack takes its order from the times alone. After that,
a letter keeps its place while the page is open, and a new one goes behind the others of its group.

| Letter | Source | Words on the paper | Actions and calls |
|---|---|---|---|
| Friend request | `Letter` with `FRIEND_REQUEST` | The name, the complete address, "asks to be your friend", and "This person will see your library" | "Accept" `acceptLetter`, "Decline" `declineLetter`, "Block" `addBlock` with the address or the domain |
| Request from an address that the user wrote to with an invite link | A `Letter`, and a `SentRequest` with the same address | Also: "You have an invite from this address. Its key isn't confirmed yet, so this letter can be from another person." (P-092) | The same |
| Request with a new key | `Letter.newLock` | "This library has a new lock", with both key IDs in groups of four characters | `acceptLetter` with `offeredKeyId` |
| Asks again | `ASKS_AGAIN` | "Kim is your friend already and asks again. This can be another person with the same address." | The same as for a request. After an acceptance, the old friendship ends. |
| Invite used | `INVITE_USED` | "This person used your invite and is your friend now" | "Put away" `declineLetter`, "Remove this friend" |
| New lock of a friend or of a sent request (P-053) | `Friend.newLock`, `SentRequest.newLock`. The API has no letter for it. | "The library of Kim has a new lock. Ask Kim if this is right", with both key IDs | "It is right" `confirmNewLock` with the shown ID, "Remove this friend" `removeFriend` or `cancelRequest`. The user can't put it away, so it stays in the rack. |
| Invite not valid (P-058, P-093) | `SentRequestState.INVITE_NOT_VALID` | The own envelope comes back with the print "Not valid". "Nothing was sent. Ask for a new invite." | "Put away" `cancelRequest` |
| Friends exist now | `SharingSettings.friendsLetter` | What friends see, and where the card "What friends see" is | `removeFriendsLetter` |
| Password link used (P-079) | `Account.passwordLinkUsedAt` | "Somebody set a new password with a link from your administrator", with the time | `removePasswordLetter` |
| Key of the instance, only for an administrator | `backupConfirmed` is false, or `ownKeyRejected` is true | One sentence, and the name of the guide | Opens the page of the administration |

After `LOCK_CHANGED`, the letter shows the new key ID, and the user must confirm again. After `NOT_FOUND`, the letter is gone at the source, for example
because the sender canceled it. The paper then sinks out of the view.

### Built in step 3

| Part | How it is built |
|---|---|
| Chute | A sheet of brass in three riveted parts, with three pressed ribs and two sides on the back posts of the rack. Four bands hold it at the wall. Each band has two rods, and each rod has a round plate with two screws. It has no front. Its upper end is above each window. |
| Letters in the rack | 8 envelopes, one behind the other. Each one is a little further to the right, so its edge shows. The letters that nobody opened are in front, so the front one shows its shut flap. In each of the two groups, the oldest letter is in front. |
| More than 8 letters | The next envelope stands on the lip of the chute above the rack. The other ones are above the window. When a letter goes away, the others come forward, and the next one comes down. A new letter comes in front of the opened ones: the last of them goes up to the lip first, and the others make space. |
| A letter that nobody opened | It stands flat like the others, and its flap is shut (P-220). After the reader opened it, the flap stands off the paper, and below its whole edge is the dark opening. By night, its edge catches the light. The letter in front of it presses the flap flat, so the front letter shows the difference. |
| "Put it back" | The letter goes behind the others, so the next press takes another one. With more than 9 letters, it goes up the chute, and the next one comes down. |
| Accept | The reader signs. The sheet turns over and is the card of the friend. The address book comes, a leaf turns to the page of the friend, and the card goes into its slits. |
| Decline, block, remove | The first press says what happens. The second one puts the sheet into its envelope and tears it. |
| Block | "Block this address", and then "All of library.example" in place of the one address. The own library has no such choice. |

Departures from the design above:

- The rack shows up to 9 envelopes, not 3. The picture is the same from the ninth letter on, so it still tells no number (P-048).
- A letter that goes back is behind the others. In the same place, the reader could never reach the second letter without an answer to the first one.
- A letter that isn't valid any more goes up the chute at the next rest. When the reader holds it, the sheet stays. It says that there is nothing to answer,
  and "Put away" is its only word. The app can't tell why the letter is gone, so it gives no reason.
- Without a letter, the mirror has no button "Letters", because it would do nothing.
- The letter about a password has the day and not the time. The letter about the key names the guide, because the page of the administration doesn't exist.
- An invite link that isn't valid has no note on the empty card. The own envelope comes back into the rack, as the table says.

When a letter can come or go: nothing moves, no paper is open, the address book is in its rack, and the reader looks at the own library. `Letters.settle`
has this rule, and the engine calls it each time that the room comes to rest. Behind the shutter, all letters are at their places at once.

### Address book

A cloth book with thumb tabs from A to Z. It lies open in front of the reader, on the same plane as the card of the catalog. The pages and the cards
are DOM text on 3D paper.

| Part | Content |
|---|---|
| Pocket in the front cover | Blank calling cards, and the stubs of the own invite links |
| First leaf | The own address, and the card "What friends see". On a small page, this card has two pages. |
| Pages A to Z | One card for each friend, sorted by the display name. Each card has the name and the complete address (T-101). |
| Pencil cards | Sent requests, in the same pages, sorted by the address |
| Last leaf | "Not welcome": the blocked addresses and domains |

| Number of friends | Behavior |
|---|---|
| 0 | It opens at the empty card, with the pocket beside it. |
| 1 | It opens at the page with this card. |
| 12 | One pair of pages. The tabs without a friend are cut away. |
| 200 | About 13 pairs of pages with 16 cards each. A tab turns to its page, and a typed letter jumps to the next name. |
| 500, the limit of the API | About 32 pairs. Only the open pages exist in the DOM. The mirror has one list with all friends. |

| State of a card | Source | Look |
|---|---|---|
| Open | `OPEN` | Ink. No sign tells if the friend is online, because nobody knows it before a visit. |
| Waiting | `WAITING` | Ink, with "Waits for the other library" |
| New lock | `NEW_LOCK` | A corner of the letter in the rack is clipped to the card. A press opens the letter. |
| Paused | `PAUSED` | "Not open at the moment" |
| Not available | `NOT_AVAILABLE` | "This library doesn't know you any more. Remove the card, and ask your friend to do the same. Then one of you adds the other again." |
| Sent | `SENT`, or an unknown value | Pencil, "sent on 24 December, goes away on 23 January" |
| Unknown value | `UNKNOWN` | As for paused |

| Action | Motion | Call |
|---|---|---|
| Open or close the book | It rises out of the rack, comes to the reader, and opens. The same way back. | `getFriends` at each opening |
| Turn pages | The leaves turn. For a far tab, a block of leaves turns as one piece. | None |
| Take a card | It slides out of its slits and lies on the page. | None |
| "Visit" | The book closes around the other cards and goes into the rack. The hand keeps the card for the door. | See [Visit](#sliding-door-and-visit) |
| "Remove" | The card slides half off the page and shows "Kim can't visit you any more. Kim isn't told why." A second pull tears it, and both halves sink. | `removeFriend`, at once and without an undo |
| "Block" | As for "Remove", and the address is written on the last leaf | `addBlock` |
| Strike out a line on the last leaf | A stroke of the pen, and the line fades like dry ink | `removeBlock` |
| Rub out a pencil card | An eraser goes over it, and the card returns to the empty ones. | `cancelRequest`. After `ALREADY_FRIENDS`, the card becomes ink. |

### Built in step 1

The rack, the book, all pages, the removal, the blocks, and the card "What friends see" are built. These parts differ from the design above:

| Design | Built | Why |
|---|---|---|
| The corner of a letter is clipped to the card of a friend with a new lock. | The card has the words "New lock: check with your friend". The card shows both key IDs, and "It is right" confirms the shown one. | The letters are step 3, and a reader must be able to confirm before. |
| The hand keeps the card for the door. | The card goes back into its slits, and the book goes into the rack. Then the door comes. | One motion after the other (P-038). The door has the name of the friend. |
| The blocks go into a list that anybody can lengthen. | "Block" is on the card of a friend. The last leaf only strikes a line out. | An address without a card comes with the letters. |
| A far tab turns a block of leaves. | One leaf turns, and it goes to the far page. | It is the same time for each tab, and it needs no more parts. |
| The leaves bend. | They are flat. | See D-FR1-1. |
| The words of the removal: "Kim can't visit you any more. Kim isn't told why." | "Kim can't visit you any more, and you can't visit Kim. Kim isn't told." | P-109. The end of the friendship counts for both. |

- The page "Only for you" has the hidden items of all rooms (P-189). See [The page "Only for you"](#the-page-only-for-you).
- Typing a letter goes to the next friend with it. The arrow keys turn the pages, and Home and End go to the first and to the last page.

### The page "Only for you"

It comes after the card "What friends see", and only when there are hidden items.

| Part | How it is built |
|---|---|
| Lists | One list for each room of the reader, in the order of the rooms, with the name of the room. The items have the order of the library. |
| Line of an item | Its title. Below it, the authors of a book, the directors and the year of a film, "Series" with the years of its seasons, or the studio and the year of a game |
| Item without people | The word for its kind is in their place, for example "Film, 1999". |
| "Show again" | Friends see the item again. The line stays with a line through its title until the next opening, so a second press hides the item again. |
| Refused change | The line goes back, and the slip says why, with "Try again". |
| Many items | The lists go on at the next pages. The name of the room is there again. Only the open pages are in the HTML. |
| Room that is closed for friends | Its list stays. Its items are still hidden when the reader opens the room for friends again. |
| Room without a hidden item | It has no list. |
| Room whose library isn't loaded | It loads when the address book opens. Until then, its place says "This list isn't written yet." |
| Room that doesn't load | The place says why, with "Try again". The other lists work. |
| Item in the crate | It isn't in the list. Friends never see the crate. |

- **A room that comes late** needs more pages, and the pages behind the lists get other numbers. So its list comes only behind a leaf that turns: at once when the
  reader looks at its place, and else with the next page that the reader turns. No word and no card jumps.
- When the reader looked at the place of a room without a hidden item, the place says "You hide nothing in this room."
- `hiddenItems` in `HiddenItems.kt` chooses the facts of each kind. The page has no code for one kind: the games need nothing new here.

### Empty card and invite links

**Invite in and address.** The empty card has one line: "Address or invite link".

1. The client reads the text with `InviteLink.parse` and `FriendAddress.parse` of `shared/domain`. A text with a mistake gets a pencil note on the
   card. The app never opens the link.
2. The card turns over. The back shows the complete address, which rooms this person will see, and the switches of the card "What friends see".
   When the origin of a link without a domain differs from the own one, the back shows both.
3. The user pushes the card into the book. The call is `sendRequest`, with the `InviteTicket` for a link.
4. The card gets the print "Sent" and lies on its page in pencil. This print is the same in each case (P-046).

These errors come from the own side, so the card can show them: `INVALID_ADDRESS`, `ALREADY_FRIENDS`, `ADDRESS_BLOCKED`,
`FEDERATION_NOT_ALLOWED`, `LOCK_CHANGED`, and `TOO_MANY_REQUESTS` (20 requests in one day).

**Invite out.** A blank calling card has the own name and address.

1. The user pulls a card out of the pocket. Nothing is created yet, so a card can go back.
2. "Write an invite" calls `createInvite`. The link is written on the card, with "Works one time, until 31 December".
3. "Copy" puts the link on the clipboard, and the card gets the print "Copied". Without access to the clipboard, the text is selected.
4. When the card goes away, only its stub returns to the pocket. No call returns the link a second time. The card has this sentence too.

| Stub | Source | Look and action |
|---|---|---|
| Open | `OwnInvite` with `OPEN` | The last 4 characters, the day it was made, and the last day. The user tears it: `revokeInvite`. |
| Used | `USED` | A hole is punched in it. It stays until it expires. |
| Expired | Not in the list any more | The stub isn't there at the next opening of the pocket. |

- With 20 open links, the pocket has no blank card. A line on the pocket gives the reason.
- After `INVITE_USED`, the two halves come together again, and the stub gets its hole.

### Built in step 2

The empty card, the pencil cards with the rubber, and the calling cards are built. These parts differ from the design above:

| Design | Built | Why |
|---|---|---|
| The card gets the print "Sent" and lies on its page. | The card goes back to the empty ones and says "On its way" for at least 1 second. Then one leaf turns to the page with the new pencil card. | The new card moves the cards after it. The reader sees the new places only on a page that a leaf uncovers, so no card jumps (P-038). |
| A rubbed card returns to the empty ones. | It goes back into its slits and stays there without words until the next opening. | The same reason. A torn card also leaves its slits empty. |
| One press rubs a card out. | The first press rubs one stroke, and the card says what will happen. The second press rubs all of it. | P-125 |
| The stubs stay in the pocket. | They are lines above the pocket, and a used one has a punched hole. A press on a line takes the card out. | A stub in the pocket hides its words behind the pocket. 20 stubs don't fit there. |
| "Write an invite", "Copy" | "Write a link", "Copy the link" | The words say what the reader gets. |
| Without a clipboard, the text is selected. | The card shows a field with the complete link, and its text is selected. | The card shows only the short form of the link before. |

- **The same picture for each result** (P-046). The way of the card doesn't depend on the answer: the view model waits for the full second, and the
  leaf always turns, also when the new card is on the open pages. Only an error of the own side brings the card out again, with the reason. After the
  book was closed in this time, the reason is on the card at the next opening.
- **What the other side sees after the rubber.** `cancelRequest` sends `EndFriendship`. A letter that nobody answered disappears there. So a person who
  saw the letter can notice that it is gone. Nobody gets a message about it, and the card says so before the second press.
- **The link** is only in the memory of the view model until the card goes away. The page has its short form. The complete link is on the clipboard
  or in the field for copying, never in an attribute, a log, or the test hook.
- **The boxes** "What friends see" are on the back of each empty card. They are on a blank calling card only until the reader has reviewed them. "Send
  the card" and "Write a link" then also confirm them.
- **Keyboard.** Enter on the empty card gives the line. Enter in the line turns the card over, and the next Enter sends it. The focus goes to the new
  pencil card. Escape goes back one step: the card, then the book.

### Card "What friends see"

A printed form. The reader ticks a box with ink. From the top:

| Part | Content |
|---|---|
| Boxes for the facts | Ratings, dates, reviews, and the wishlist. A reader with films and series, or with games, has a fifth box: "Your progress", with the episodes seen or the hours played (P-162). A book has no progress, so a reader with only books doesn't have this box. |
| Small print | It names what friends always see, and what they never see. See below. |
| "Your rooms" | One box for each room of the reader, in the order of the rooms: "Books: friends see this room" (P-163). A reader with one room has one line, because this reader can close the only room. |
| Question in pencil | Only until the reader confirmed the card one time (P-170) |

- `getSharing` gives the values. A tick for a fact sends all five values with `setSwitches`. A tick for a room calls `setWingShared`.
- **Before the confirmation**, the book opens at this card. The question says what friends see until then: a reader with friends reads "Your friends see empty rooms",
  and a reader without friends reads "Friends see nothing of your library". It has the number of reviews from `reviewCount`.
- **What confirms the card:** "It is right", and each tick for a fact, because both call `setSwitches`. The question says both. "Send the card", "Write a link", and
  "Accept" confirm it too, because these papers have the same boxes. A tick for a room doesn't confirm it.
- The question is the last part of the card. The rubber takes it away after the confirmation, and no other word moves.
- **A tick that goes away** is rubbed out by the rubber of the room, one mark after the other (`inkRubber.ts`). The leaf, the book, and the cards wait for it.
- **A refused tick** goes back in the same way: the rubber takes it away, or the pen writes it again. The slip about a problem says why (`useProblem`), with "Try again". It lies in front of the address book and of a
  letter, and their words have a hole there.
- **A small page** doesn't have space for the complete card. `BookPages` measures the card when the book opens. When it is too high, the small print and the rooms are on
  the next page, and the boxes for the facts and the question stay together.

The small print has these facts:

- The switches are the same for all friends, and with several rooms in all rooms.
- Friends always see the names of the shelves, also of a shelf with only hidden books. With films or games, they also see the kind of each copy, and the store of a game.
- Friends never see private notes.
- A friend can copy the text and the cover of a book that you show (P-091). This closes D-F17-4.
- What a friend saw already can't be taken back.
- Below the rooms: friends see nothing of a closed room, and nobody tells them that it is closed.

**The other papers with the boxes.** The back of the empty card, a blank calling card before the confirmation, and a friend request get their boxes from the same component,
`SharingBoxes`. Their sentence has the same end: "… sees your books, and what has a tick here for all your friends". `seenRooms` chooses its words:

| Rooms of the reader | Words |
|---|---|
| Only one, and it is open | "your books", "your films and series", or "your games" |
| Several, all open | "your rooms" |
| Several, a part of them closed | "your open rooms" |
| No open room | "nothing while all your rooms are closed" |

**Hidden book.** A small bookplate on the title page of the open book, above the line for the format. One side has the print "Friends see this book", and the
other side "Only for me". A press turns it over like a card. The call is `setHidden`. A book on the cart has it too.
The bookplate is there also before the user has a friend, so the user can prepare the library first.

### Built in step 8

The plate is a small printed card of cream paper with an engraved frame. Its picture and its words are printed in the ink of the title page.

| Side | Picture | Print |
|---|---|---|
| Friends see the book | An open book with rays of light | "Friends see this book" |
| Hidden | A shut book with a clasp, in the dark | "Only for me" |

| Part | How it is built |
|---|---|
| Place | In the middle between the title and the line for the format. It is measured one time when the book opens, so the plate doesn't move when the stamps or a reason need more space below it. |
| Press, Enter, or Space | The plate rises, turns over around its vertical middle line, and lies down. It turns on its way when the reader presses again. |
| Refused change | It turns back with the same motion. The slip says why, with "Try again". |
| Private note, ribbon card, and a book that goes back | They wait until the plate lies on its page. A book that goes back makes the plate turn faster. |
| Address book | The page "Only for you" follows without a reload, because both have the same library in the memory. The label of a film does the same. |
| Reader with a screen reader | The name of the button has the print and what a press does. After the turn, the room says the new print. |

| Design | Built | Why |
|---|---|---|
| Above the line for the format | On a small page with a long title, for example "The Hitchhiker's Guide to the Galaxy", the plate is at the head of the page, above the authors. It is flatter there, with its picture beside the words. | There is no space between the title and the format. |
| Nothing about the crate | A book in the crate "Give away" shows the side of its plate, and the plate can't turn. For a screen reader, it says that friends don't see a book in the crate. | The open book is read-only there (P-124), and the server refuses the change. |

- The paper is `Bookplate3D.ts`, the print is `Bookplate.tsx`, and the place and the motion are in `plateShape.ts`.
- The two sides have an own picture each, because the motion shows both.
- Without WebGL, the open book is a plain sheet. The plate has its own place there, below the title page, and it covers no other control.
- A hidden book has no sign on its spine and none on its front cover (P-110).
- A friend's book has no plate: `ReadOnlyPage` shows it only with `hasPlate`, and only the crate sets that.

### Sliding door and visit

The door is one leaf of oak with two rows of panels and a flat rail between them. It has a brass bolt at its left edge and a holder for a card on the rail.

- It is a thing in the place of the reader. Its distance from the camera is fixed, and it is nearer than each lane of a book.
- It is longer than each window, and the panels repeat from its left edge. So a resize creates no texture (T-078). Only the part of the rail over the
  window has the length of the window.
- The rail hangs on flat arms from the beam above the window, and it has two parts. The mounted part carries the edge of the door that stays in the window
  during a visit. Its end, its first arm, and the first wheel are in view, so the edge never hangs on nothing. It comes down before the door comes, and it
  goes up after the door is away. The part over the window is there only while the wheels roll on it, and the wheels wait at the edge until it is there.
  Each part has a collar with a pin at the joint.
- The light on the door is a part of its shader and throws no shadows. So the brass, the card, the note, and the pin have their own soft ones (`softShade.ts`).
- The holder slides along the rail to the middle of the window after a resize.
- The card in the holder has the size of the reader's card at the front desk, at most the window without 28 px. A long address goes on in the next line, and
  `useWholeLines` slides it when it has more lines than the card. It is never cut (T-101).
- At home, the door is outside of the window at the right.

**Before the door closes,** the open book goes back, a book in the hand returns, and the papers and the desk go away. This is the rule of the front desk
today (`isRoomBusy`). So nothing is between the door and the room (P-089).

| Step | What happens | Calls |
|---|---|---|
| 1. Close | The rail comes down, and the door slides in from the right. The card goes into the holder. | `firstPage`, sent at the press on "Visit" |
| 2. Wait | The bolt is shut. After 2 seconds without an answer, the card shows "Waiting for an answer" in pencil. | A page can take 35 seconds. |
| 3. Change | Behind the door, the bookcase gets the books of the friend, and the room gets the other wallpaper. | None |
| 4. Open | The bolt slides back. The door opens by the loaded share: (`firstItem` + the items of the page) / `itemCount`. An empty library counts as loaded. | `nextPage` until `nextPage` is absent |
| 5. Enter | At the full share, only the edge of the door is left. With a press on the gap, the door opens completely at once. | None |

- The door moves only when a page arrives, and it never goes back during one load. So the picture shows the real progress. Between two pages, the room
  draws no frame.
- The gap starts at the left, where the first shelves are. The pages come in the order of the shelves, so these shelves are complete first.
- After an early entry, the lever stops at the last complete board. Its brass plate shows "500 of 2,000 books" until all pages are there. The books
  of the friend's cart come last. Its boards travel in when they are there.
- When the library changes during the load, the door slides shut and opens again, at most 3 times. After an early entry, the shelves travel up and
  the new ones come, as for a change of the reader today.

**The room of a friend:**

| Thing | At home | In a visit |
|---|---|---|
| Wallpaper and panel | Green | Blue. Only the colors of two materials change. |
| On the bookcase | Rack, bell, card "Front desk" | A standing card with the name and the complete address (T-101) |
| Shelves, lever, labels | Can be changed | The lever works. A label is only a print. |
| Books | Drag to a place | A book can go into the hand, into the bag, or back. It can't get another place. |
| Open book | Library card with a free line, stamp, ribbon, private note | The library card with its lines only. No free line, no stamp, no corner of a note, no bookplate. The ribbon can't move. |
| Cart with the sign "Wishlist" | Own cart | The friend's cart, with each thing on the friend's tray (P-243). When `cartItemCount` is `null`, no cart stands there. |
| Drawers of the card catalog | Letters | The fronts without letters. They don't open. |
| Duster, spare labels, crate | There | Not there. The bag hangs on the hook of the duster. |
| Lamp | The cord switches the light and loads the library | The same: it asks for a newer version of the visit |
| Edge of the door | Not there | 26 px at the right, with a brass handle |

**Leaving.** A pull on the handle, or Escape when nothing else is open. The door closes, the card leaves the holder, the own room returns behind the door,
and the door opens. The own library is in memory, so this never waits. A running request is canceled first, because an account has only 2 places for pages. A press
on the wall doesn't leave: it is too easy to do by accident.

**When a visit doesn't work,** a paper is pinned to the closed door. "Take the card back" goes home.

| Error code | Text on the paper | More |
|---|---|---|
| `FRIEND_OFFLINE` | "Nobody answers. The library of Kim is offline at the moment." | "Knock again" |
| `FRIEND_LIBRARY_TOO_LARGE` | "This library is too large for a visit." | |
| `FRIEND_LIBRARY_CHANGED` | "This library is changing at the moment. Try again in a few minutes." | "Knock again" |
| `FRIEND_LOCK_CHECK` | "The lock of this library is being checked. Try again later." | "Knock again" |
| `FRIEND_PAUSED` | "This library isn't open at the moment." | Load the friends again |
| `NOT_FRIENDS` | "This library doesn't know you any more." | Load the friends again. The card shows what to do. |
| `FRIEND_INCOMPATIBLE` | "The two libraries have versions that don't fit. One of them needs an update." | |
| `SERVICE_UNAVAILABLE`, or no network | "Your own library can't reach other libraries at the moment." | "Knock again" |

The four states of P-090 are the first four rows. "Knock again" is a press on the door, and the bolt shakes one time.

**During a visit,** `VisitRefresh` has the times: a request each 5 minutes and at each focus of the window, one more try after 30 seconds, and the end after 6 minutes
without a confirmation. When the room must close, an open book goes back first, the door closes, and the paper has the reason. The user takes the
card back and is at home. Nothing on the way depends on the reason.

**What the web app has now** (package FW4). The stakeholder confirmed the door and the blue room. They exist, without the bag. These parts differ from
the text above:

| Part | In the app | Reason |
|---|---|---|
| Entrance | `?visit=<address or its first part>` in the demo, and `window.visitFriend(name)`. | The address book doesn't exist yet. |
| Number of the loaded books | In pencil on the name card, and in the status of the mirror. Not on the plate of the lever. | The plate is too small for the words. |
| A change of the library after an early entry | The door closes and opens again. | The same picture as before the entry. No shelf moves in front of the reader. |
| Card of the friend | It is in the holder when the door comes, and it stays there on the way home. | The hand that moves it belongs to the address book. |
| Duster in the hand | It hangs on its hook before the door closes. | A visit has no duster. |
| Name card | One folded sheet with typewriter letters (P-204). It is as wide and as high as its texts need, up to 236 x 88 mm, with letters of 15 mm and more. | The words of a visit have at least 11 px in a window of 820x600. |
| Edge of the door in a visit | 28 px, and the last place of the camera is 21 px further to the right. | The way home covers nothing of the cart. |
| Holder after a resize | It is at its new place at once. | The size of the window changes the camera at the same moment. |

| Part | Files in `web/src/world/visit/` |
|---|---|
| The start of a visit | `entrance.ts` |
| The logic of a visit, without any door | `useVisit.ts`, `passage.ts`, `useVisitManners.ts` |
| The door | `SlidingDoor.ts`, `useSlidingDoor.ts`, `doorPlan.ts`, `doorParts.ts`, `DoorPapers.tsx`, `door.css`, and `materials/doorMaterials.ts` |
| The room of a friend | `friendRoom.ts`, `ReadOnlyPage.tsx`, `NameCard.ts`, `useNameCard.ts`, `fitText.ts` |

Behind the shut door, no frame may get long:

- `SpineAtlas` gets its final size for the fullest boards when the first page arrives. So a later page doesn't draw all titles again.
- One sheet of titles and 8 covers go to the graphics card in each frame, see `isPaintedInFrame` in `ItemField.ts`.
- The mirror gets its rows in parts of about 100 books. The door waits until all rows are there, so the reader never has a part of the mirror.
- `CoverShelf.drop` lets the graphics card empty the cells of the friend's covers.

Another transition gets `goal` from `useVisit` and calls `onPlace`. The library in the room changes only while the place is `shut`.

### Bag and copy

A canvas bag with two handles and a paper tag: "For my wishlist". It is flat when it is empty, and it gets wider with the first three copies.

| Action | Motion | Call |
|---|---|---|
| Drop a book into the bag, or press "A copy for me" on the slip in the pocket of the open book | The book goes down behind the front of the bag and waits there for the answer. It comes out and returns to its shelf. The copy stays, and its upper end is visible. | `WishlistCopy.copy` |
| An answer takes more than 3 seconds | The book returns to its shelf. The copy rises from the bottom of the bag later. | The same call |
| Press a copy in the bag | The copy comes out of the bag and goes away. There is no time limit. The server refuses it when the copy isn't new anymore. | `CopyViewModel.takeBack` |
| Go home with copies | The own room opens. The bag comes up in front of the reader. The books fly from it onto the cart, one by one, and the bag sinks. More than 10 books fly up to 3 times faster, as from a drawer. | None. The copies are on the cart of the server already. |

| Result | The tag of the bag shows |
|---|---|
| `Added` | "For my wishlist" |
| `Added` with `isCoverMissing` | "Copied without its cover" |
| `AlreadyInLibrary` | "You have this book" |
| `SourceNotAvailable` | "Try again later" |
| `NotPlaced` | "Try again". The next try loads the own library and calls only `place`. |

- The copy goes to the wishlist only (P-047). The user moves it to a shelf at home. A direct way to a shelf needs a change of `WishlistCopy` and of P-047.
- When the page is loaded again during a visit, the copies are on the cart, and no bag comes.

### Contact with other instances is off

The mode `OFF` (P-094) and the switch of one account both give `otherInstancesAllowed = false`. Friends on the same instance still work. So the objects stay:

| Object | Difference |
|---|---|
| Empty card | The line says "Name of a reader of this library". Under it: "This library has no contact with other libraries." |
| Cards of friends on other instances | "Not open at the moment" (`PAUSED`) |
| Calling card | "Only for readers of this library" |
| Letters | No difference |

The room names no mode and no administrator, because the user can't tell which one it is.

### Night, keyboard, and mirror

**Night** (P-104, P-105): the lamp of the reader stays as it is during a visit. The rack, the chute, the bag, and the name card are things of the room and sink to
its level. The door, the address book, the letters, and their texts are in front of the reader and keep a contrast of at least 4.5. The edge of the
door catches the moonlight on its brass handle, so a visit is visible at night too.

| Object | Keyboard | DOM mirror |
|---|---|---|
| Address book | Enter opens it. The arrow keys turn pages, a letter jumps, Tab goes through the cards. | Button "Address book", then a list with the name, the address, and the state |
| Letters | Enter opens the first one | Button "Letters" with "a letter waits" or "no letter". An arrival is announced politely, without a number. |
| A card, a letter, a stub | Enter for each word on the paper | One button for each word. The name starts with the word and says what happens, for example "Remove: Kim can't visit you any more". |
| Sliding door | Escape goes home | A status: "Kim's library is opening, 500 of 2,000 books". Then a heading "Library of Kim, kim@b.example" above the lists, and the button "Go home". |
| Bag | "A copy for me" on the open book | The same button, and a status with the result |

- Without WebGL, the mirror is the page. The heading of the visit is then the only difference between the two libraries, so it must be visible at all times.
- With reduced motion, the door and the papers fade, as the shutter does.

## 4. The administrator

The administration is a set of objects at the keeper's side of the front desk (P-108). [The administration in the room](admin-room.md) has the design.

| Part | Place | Reason |
|---|---|---|
| Brass key with the tag "Keeper's side" | On the front desk beside the reader's card, only for an account with the role `ADMINISTRATOR` | The way in is a world object. The gateway checks the role, not the key. |
| Letter about the key of the instance | In the rack, only for an administrator | A missing backup must be visible without a visit to the keeper's side. |
| Invites for new readers | On the reader's card, as today | It exists already. |
| Accounts | The ledger and the sealed envelope | See [The ledger "Readers"](admin-room.md#the-ledger-readers). |
| Mode, lists, known instances, self-test | The signal box | See [The signal box "Other libraries"](admin-room.md#the-signal-box-other-libraries). |
| Key, backup, rotation | The key cabinet | See [The key cabinet](admin-room.md#the-key-cabinet). |
| `new-identity`, `accept-key`, `cancel-rotation` | Only commands on the server | The room shows the name of the guide. |
| New password with a link | A card at the front desk | It must work without a session and without WebGL. |
| Invite link opened in a browser | The page `/invite` | It only says: "Open your own library and paste this link there." |

Rules for the objects:

- **Order for a new domain:** backup, self-test, mode, self-test again.
- **Self-test:** `NOT_CHECKED` and `PRIVATE_ADDRESS` never look like a success. The mode is next to the report. `outsideCommand` has a copy button.
- **Warnings on the tag of the brass key:** `backupConfirmed` is false, `ownKeyRejected`, and a problem in `proxy`.
- **Rotation:** `finishKeyRotation` needs a confirmation, because a wrong document stops all contact.
- **Accounts:** the user name, the state, the end of an open password link, and the switch for other instances. No books, no friends, and no numbers of them
  (P-052, P-079). A deletion needs the typed user name. The own account has no actions.
- **Password link:** the envelope shows it one time.

Rules for the card "New password":

- The app reads the code from the part after `#` and removes it from the address bar at once.
- Each link without an effect gets the same text: "This link doesn't work any more. Ask your administrator for a new one."
- The success leads to the front desk. The link starts no session.

## 5. What a friend must never see or infer

The services enforce these rules. The room must not break them. Each line is a check for the review of a step.

**The person who sends a request (P-046):**

- [ ] After "Sent", the card is the same for an unknown address, a decline, a block, an account that is off, and a request that nobody read.
- [ ] The motion of the card doesn't depend on the time of the answer. It has one fixed length, and the result comes from the own side only.
- [ ] No text says "not delivered", "not found", "seen", or "try again" for a sent request.
- [ ] The notice "Not valid" comes only from `INVITE_NOT_VALID`, never from an own guess of the client.
- [ ] A link with a used, revoked, or expired code shows "Sent".
- [ ] The app never checks an address while the user types. No suggestion comes from the server (P-045).

**A former friend:**

- [ ] The removal, the block, and the deletion of an account look the same: the card is gone, or it shows the text for "not available".
- [ ] No letter tells the end of a friendship.
- [ ] When a room closes during a visit, the door closes with the same motion and in the same time for each reason.

**A visitor:**

- [ ] No text says "hidden". A missing rating, date, or review is an empty place, because the client can't tell the reason. A cart that isn't there is the
  only visible choice of the owner.
- [ ] No gap, no number, and no empty board for a hidden book on a shelf. The boards come from the visible books only. On the wheel of the wishlist, a hidden book leaves the same gap as a book
  that the friend took away (P-243).
- [ ] Private notes: no corner in the pocket, no element in the DOM, and no word in the mirror.
- [ ] No friends, no visitors, and no number of friends of the owner (P-010).

**The owner and other people:**

- [ ] The owner sees no sign of a visit, and the visitor's app has no list or date of the last visits (P-049).
- [ ] The own instance shows no "last seen", no "online", and no order by the last contact.
- [ ] A copy on the cart has no name of the friend. Its place in the bag isn't stored.
- [ ] Names from others are text only, always with the complete address, and with the domain in A-label form (T-101).
- [ ] The room asks only for covers near the view, because the friend's instance sees each request for a cover.
- [ ] The page keeps nothing of a visit after its end: no storage of the browser, no cache in the scene. Covers on the graphics card are dropped with the books.
- [ ] Telemetry and errors have no address, no friend ID, and no code of an invite. The test hook doesn't show the link.

## 6. Build steps

| Step | Content | API | Tests | Needs |
|---|---|---|---|---|
| 1. Address book. **Done**, see [Built in step 1](#built-in-step-1). | The rack with the book, the pages with 0, 1, 12, 200, and 500 friends, all states of a card, the removal, the last leaf with the blocks, the card "What friends see" | `FriendsApi.getFriends`, `removeFriend`, `addBlock`, `removeBlock`. `SharingApi.getSharing`, `setSwitches` | View models. The book in 3 windows, collisions with the note and the bell, the mirror with 500 friends. | Nothing |
| 2. Empty card and calling cards. **Done**, see [Built in step 2](#built-in-step-2). | Address, invite link in, invite link out, stubs, pencil cards | `sendRequest`, `cancelRequest`, `createInvite`, `revokeInvite` | Each error code. The same picture and the same time for each result of a request. The link is never in the test hook. | 1 |
| 3. Letters. **Done**, see [Built in step 3](#built-in-step-3). | The chute, the envelopes, all kinds of letters, the time of the requests | `acceptLetter`, `declineLetter`, `confirmNewLock`, `cancelRequest`, `removeFriendsLetter`, `removePasswordLetter` | Each row of the table of letters. No number and no sound. `LOCK_CHANGED`. | 1 |
| 4. Room of a friend. **Done.** | The view model of a visit, the read-only bookcase and book, the other wallpaper, the name card. A demo address opens the room directly, without the door. | `VisitApi.visit` | No action of the own room is possible. No private note in the DOM. A friend with 2,000 books. | Nothing |
| 5. Sliding door. **Done** | The door, the progress, the notes with the reasons, going home, `VisitRefresh` | `VisitApi.visit`, `getFriends` | Each error code, slow pages, a change during the load, the end during a visit, a sign-out during a visit, collisions, zero frames between two pages | 1, 4 |
| 6. Bag and copy | The bag, the slip in the pocket, the way home onto the cart, the way out of the bag | `WishlistCopy`, `VisitApi.copyCover`, `LibraryApi` | Each `CopyResult`. The end of the friendship during a copy. 1, 3, and 30 copies. | 5 |
| 7. Early entry and large libraries | Entry through the gap, the limit of the lever, the number on its plate, cost with two libraries of 2,000 books | `VisitApi.firstPage`, `nextPage` | A library of 20,000 books with slow pages. The rows don't move when a page arrives. Memory after 20 visits. | 5 |
| 8. Bookplate. **Done**, see [Built in step 8](#built-in-step-8). | The hidden book in the open book | `SharingApi.setHidden` | The undo, the cart, a friend's view without the book | Nothing. Best after 1, because the card there explains it. |
| 9. The administration | The steps of [The administration in the room](admin-room.md#7-build-steps), and the page `/invite` | `FederationAdminApi`, `AccountAdminApi`, `AuthApi.usePasswordLink` | Each outcome of the self-test, another role, no WebGL, no session, the code isn't in the address bar | Question 9 |

What can run in parallel:

- Steps 1, 4, 8, and 9 start at the same time. Steps 1 and 4 both need the new options of `createInMemoryGateway`, so one small commit on `main` adds them
  first.
- Steps 2 and 3 run at the same time after step 1.
- Step 5 runs next to 2 and 3. Steps 6 and 7 follow it. They both change the visit view model, so step 6 merges first.

After step 1, the user sees the own friends and decides what they see. After steps 2 and 3, friendships work completely. After step 5, visits work.

In the [roadmap](roadmap.md), steps 1 to 3 and 8 are F5, steps 4 to 7 are F7, and step 9 is the web part of F11, F12, and A1.

### What is missing

All HTTP routes for this design exist. The view models of steps 1 to 8 and their exports to TypeScript exist too, see
[Friends in the client](architecture.md#friends-in-the-client). These parts are missing:

| Missing | Step | Detail |
|---|---|---|
| A letter tells no wrong key of a link | 3 | The client can compare the address with the sent requests. The contract has no field for the key (D-F17-5). |
| View models of the administration | 9 | Step 1 of [The administration in the room](admin-room.md#7-build-steps) |
| Pages of accounts | 9 | One answer has all accounts (D-A1-1). It is enough for a self-hosted instance. |
| The owner sees no limit | Later | An owner with a library above a sharing limit gets no notice (D-024). The card "What friends see" is the place for it. |

## 7. Risks and cost

**One room, not two.** The scene has one bookcase, one text atlas, and one cover texture. The books change only behind the closed door. So a visit adds no second set
of furniture, lights, or shadows.

The sizes below come from the code. The values with "estimate" aren't measured.

| Cost | Size | Rule |
|---|---|---|
| Text atlas (`SpineAtlas`) | One texture, 4,096 px wide and 1,024 to 4,096 px high: about 21 to 85 MiB with its small versions | Shared. The own texts are painted again at home, behind the door. |
| Covers (`CoverShelf`) | One texture of 2,048 × 2,048 px: about 21 MiB with its small versions | Shared. It must drop the covers of a friend at the end of a visit. This function doesn't exist. |
| Wallpaper | No new texture. The relief is the same, and the color is a value of the material. | No new material for a visit. A change of the number of lights or of a shader feature compiles again. |
| Door, rack, bag | The existing wood, brass, and cloth. One new cloth relief at most. | Below 10 draw calls together (estimate) |
| Books near the view | At most 1,024 instances, as today | No change for 2,000 + 2,000 books |
| Memory for 2,000 + 2,000 books | A few MB for each library (estimate) | Only the data stay. Actors exist only for books near the view. |
| Largest visit | `VisitLimits` allows 64 million characters and 200 for each item, so about 130 MB in the browser | A hostile friend can cause this. Step 7 measures it. |

| Risk | Answer |
|---|---|
| The door covers the whole window, and wood over the full window costs pixels | It hides the room. Behind the closed door, the engine doesn't draw the books. |
| A frame gets long when the books change behind the door | The door opens only after the first boards have their texts. The door stands still during this work. |
| A friend's page arrives during the motion of a shelf | The new boards are added below the last complete one. No visible book moves. |
| The user takes a friend's room for the own one | Four signs, of which three don't depend on color: the name card, the edge of the door, and the missing tools |
| Two empty rooms look equal: a new user visits a new friend | The same signs. The empty state of the friend's room has no hint to add a book. |
| The rack makes the top of the bookcase too full | The pinned note, the bell, and the rack have separate places. Step 1 shows them together in one picture. |
| The first letter isn't in the first view of a phone | Accepted. The user moves to the second bay often, and a request waits for 30 days. |

**A slow graphics card** draws the same picture as a fast one (P-123), so no motion, shadow, or bend gets simpler there.
