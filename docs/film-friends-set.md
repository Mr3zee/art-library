# The television for friends in the film room

Status: steps 1 and 2 are built. Of step 3, the letters and the opened letters on the server (P-263) are built. It follows P-238, P-246, P-247, and P-248, on the wall of P-245: in the film room, a walnut television and a rack of film
cartridges replace the book "Friends".

- Section 1 is for the stakeholder, with the [questions](#8-questions-for-the-stakeholder).
- Sections 2 to 7 are for the builders.
- The functions come from [Friends in the room](friends-room.md). This plan changes their form in the film room and no rule.

All sizes are millimeters of the room. X goes to the right, Y goes up, and Z comes to the reader. Z = 0 is the front of the cabinet. "Today" is commit `03df33a1`.

**Terms**

| Term | Meaning |
|---|---|
| Set | The walnut television with its glass, slot, reel window, lamp, and knob |
| Rack | The open holder beside the set, with ten places. Its closed half is behind them. |
| Row | The cartridges that stand in the ten places |
| Cartridge | A small case of home-movie film. Its narrow side has a name, and its broad side has the words. |
| Letter | Each piece of news that waits for the reader. A request is one kind of letter. |
| Near view | The camera stands close to the set and the rack, as it does for the ring of old labels (P-217) |

**Sources:** "read" is read in the code. "Counted" is counted in Node with the builders of the code. "Sketch" is a size of the approved sketches. Each other number is an estimate.

## 1. What the reader sees and does

The sketches are the second round: `2-cartridge.png`, `2-holders.png` (H1), `2-motion.png`, `2-functions.png`, and `2-space.png`. The wall is `wall-3.png`.

### At rest

- The set stands on the cabinet, and its glass is dark. The rack stands at its right, and then comes the loudspeaker.
- The first cartridge is always "You". The last one is always "+ New". The eight places between them are for letters and friends.
- The names look at the reader. A short name just reads. For a long name, or on a phone, press the row: the view goes near.
- With more than eight letters and friends, a thumb wheel or a typed letter moves the row. The cartridge at one end steps back into the closed half, and the next one
  steps out at the other end. A small plate says which letters of the alphabet are in front.

### A visit (`2-motion.png`)

1. The reader takes a cartridge. It comes near and turns its broad side: the name, the complete address, "Visit", "Remove", "Block".
2. "Visit": the cartridge turns back, goes to the slot, and goes in until it clicks. A reader can also pull a cartridge from the row straight into the slot.
3. The lamp lights, the reel turns behind its round window, and a line stands on the glass. The film runs as long as the friend's library needs.
4. The picture gets warm and shows a blue room with the friend's name. It is the same room for each friend.
5. The view goes back, and the sliding door comes, as today.
6. After the visit, the picture shrinks to a dot, the lamp goes out, and the slot pushes the cartridge out. It goes back to its own place, which stayed empty.

### A friend who can't be reached

The glass shows snow and the reason, for example "Nobody answers". The door doesn't come. The cartridge comes halfway out of the slot. A push is "Knock again". A press
on its empty place in the row puts it back.

### A request (`2-functions.png`)

1. The slot pushes out a gray cartridge without a name, with a coral band. It goes to the place after "You" and stands a little forward.
2. The reader takes it. Its label has the name, the address, "asks to be your friend", and "Accept", "Decline", "Block".
3. **Accept:** the band comes off, the name appears in ink, and the cartridge goes to its place in the alphabet.
4. **Decline:** the first pull draws out some film, and the label says "Nobody is told. Pull again, and the request is gone." The second pull draws out all of it, and the
   cartridge and its film sink out of the view.
5. When the reader answers in another room or on another device, the gray cartridge goes back into the slot.

A reader who puts the request back without an answer finds it level with the others, behind the unopened ones (P-244).

### Everything else

| The reader wants to | At the set |
|---|---|
| Add a friend by address | Take "+ New", write the address on its label, press "Send". The cartridge goes into the row, with its name in pencil. |
| Take a sent request back | Take the pencil cartridge. The rubber takes the writing off in two presses, and the blank goes back to "+ New". |
| Invite somebody with a link | Take "+ New" and press "Invite". The blank goes into a paper mailer with a link for one person. |
| Take an open invite back | Take its mailer from the row. Two pulls, as for "Remove". |
| Remove or block a friend | Two pulls draw the film out, as for "Decline". The row closes the gap. |
| See the own address | Take "You". "Copy the address" is on its label. |
| Choose what friends see, see hidden things, unblock somebody | Take "You" and pull out its folded leaflet. It has "What friends see", "Only for you", and "Not welcome". |
| Read another letter, for example a friend's new lock | A gray cartridge from the slot. See [the form of the letters](#the-form-of-the-letters-p-262-p-288). |

### Special cases

| Case | What happens |
|---|---|
| No friends yet | "You", eight empty places, "+ New" |
| The friends don't load | "You" and "+ New" stand there. A press on the row shows the slip of today: the friends don't come at the moment, and the own library works. "Try again" is on it. |
| Contact with other libraries is off | "+ New" says it on its label, with the text of today |
| A letter arrives while a cartridge is in the slot or in the hand | It waits inside the set until the slot is free and the hand is empty |
| Several letters arrive | One after the other, each with its complete way |
| Night | The names keep the contrast of P-105. The glass, the lamp, and the reel window are dark at rest. |
| Calm motion | Each thing is at its end at once. The words are the same. |
| Narrow window | The set, the row, and the loudspeaker are together in the middle stop. The near view goes along the row. |
| Very wide window | About 98 are visible above the cabinet, and the set is 92 high (sketch) |
| A friend's room | The set and the rack aren't there, as the rack and the book today |
| Sounds on | The click of the slot has a sound during a visit. A letter that arrives has none (P-048). |
| No WebGL | The page of the book room, see [below](#keyboard-screen-reader-and-the-page-without-webgl) |

## 2. The mechanism and its real sizes

### Places

| Part | Size (width × height × depth) | Place | Source |
|---|---|---|---|
| Set | 172 × 92 × 122, with feet of 8 | X 492 to 664, Z −146 to −24 | Sketch |
| Glass | 88 × 65 | X 504 to 592 | Sketch |
| Slot | 15.6 × 54 | Its middle is at X 613 | Sketch |
| Gap | 8 | | Sketch |
| Rack | 167 × 66 × 142 | X 672 to 839, Z −166 to −24 | Sketch |
| Places of the row | 10, each 15.6 from the next | The first middle is at X 685 | Sketch |
| Closed half | 167 × 60 × 74 | Z −166 to −92 | Sketch |
| Cartridge | 14.2 × 52 × 62 | Its lower edge is 7 above the cabinet | Sketch |
| Loudspeaker | 84 wide | Its middle goes from X 889 to X 898 | Read, sketch |

- The cabinet goes from X 18 to X 967, and its top is at Y 696 (counted). The wall is at Z −262.
- **The loudspeaker moves 9 to the right.** The code has its middle 78 from the right end of the cabinet. The sketches have 69. Without this, the gap to the rack is 8 in place of 17.
- **The broad side is 62 × 52.** The sketches draw the cartridge in the hand with 74 × 54. Build 62 × 52, because a thing never changes its form. Measure first that the longest
  address (the complete one, T-101) fits below the name.

### The set

| Part | Motion | What drives it |
|---|---|---|
| Slot with a dark felt lip | The lip gives way when a cartridge goes in | The cartridge |
| Spring behind the slot | Pushes a cartridge out by 7, by half of its depth, or completely | A catch that opens |
| Reel behind the round window | Turns while a cartridge is in | A motor. It stops when the friend's room is open, because the door then hides it. |
| Lamp | Lights and goes out | The click |
| Knob | Turns by 80 degrees with the click, and back | The same shaft as the catch |
| Glass | Dark, line, warm picture, dot, snow | The tube |

- The cartridge is 62 deep, and the set is 122 deep. So a cartridge is completely in the set, with its name level with the panel.
- **A gray cartridge comes from inside.** Nobody can see how the next one comes into the slot. The code has the waiting place in `LETTER_WAITS` of `friendsSetPlan.ts`.
- The glass changes only during a visit. The reel and the snow stop when nobody waits: after 10 seconds, the snow is a still picture. The rule "a room at rest draws no frame" stays.

### The rack and its loop

- The row and the closed half are two lanes. In the wall between them are two openings, at the second and at the ninth place. They are 15 wide and dark.
- One step to the left: the cartridge at the second place steps back through its opening. The seven others move one place to the left. The next cartridge steps forward through the opening at the ninth place.
- A step to the right is the mirror of this. "You" and "+ New" never move.
- In the closed half, a cartridge gets another name only at the four middle places. No line from the eye reaches them through the openings. A unit test proves this for each window of `framing.test.ts`.
- So 20 bodies are enough for 500 friends, the limit of today.
- A far jump runs at most 16 steps, each faster than the one before. The friends between them change unseen in the closed half. This is the rule of the reading wheels.
- With eight or fewer letters and friends, nothing moves, and the thumb wheel is stiff.

**The order of the row:** "You", unopened letters (oldest first), opened letters, friends and sent requests by name, open invites (newest first), "+ New".

### The names

| Name | Size of the type | At 1440 × 900, scale 0.95 | Near view, scale 3.4 |
|---|---|---|---|
| Up to 6 characters | 9 | 8.5 px | 30 px |
| 10 characters | 5.4 | 5 px | 18 px |
| 16 characters | 3.4 | 3 px | 11 px |
| 17 to 32 characters, in two lines | 3.4 and more | 3 px | 11 px and more |
| 33 to 60 characters | 3.4 | 3 px | 11 px, with "…" at the end of a word |

- These are calculations with the formula of the sketch. A display name has at most 60 characters (read).
- The name of a cartridge in the row is a help and not the only source. The complete name and address are always on the broad side, in each hint, and in each text for a screen reader.
- Two friends with the same name differ by the case color and by the address on the broad side. The color is never the only sign.

### The near view

- Reuse the near view of `CameraRig` and the calculation of `planNearView` in `objects/ringPlan.ts`: scale 2.65 to 3.4, and the camera moves along when the window is too small.
- At 1440 × 900, the complete set and rack are visible. At 390 × 844, about six cartridges are visible, and the camera goes along the row.
- A press on the row or the set goes near. Escape or a press beside them goes back.
- The desk isn't in the scene in a near view. `scale/views.spec.ts` needs the way in and out (read in `docs/architecture.md`).

### What nothing may touch

- A cartridge leaves the row to the front: first 7 forward, then up by 12 over the front edge of the rack, then to the hand.
- The way to the slot is in front of the row, at Z −10 or more. The slot opens to the front, so nothing crosses the glass.
- A pulled film hangs in front of the cabinet and never reaches the lever or the first board.
- The visit's door comes only after the view is back.

## 3. Each function of today, and its form at the set

The functions are read in `friends-room.md`, `docs/product.md`, `web/src/world/friends/`, `web/src/world/objects/AddressBook.ts`, and the view models of `shared/client`.

"Same words" means that the React paper of today gets another sheet, and the text keys stay.

| Function today | At the set | Reused | New |
|---|---|---|---|
| Rack, book, letters of the alphabet | Rack, loop, plate, thumb wheel | `sortNameOf`, `findByLetter` | `FriendsSet`, `rackPlan` |
| Card of a friend: name, complete address, "Visit" | Broad side | The words of `FriendCard`, `speakCard`, `stateOf` | Sheet for the broad side |
| "Waits for the other library", "Not open at the moment", "Not available" | A line on the broad side. The narrow side has a gray label in place of a pale one. | Texts | – |
| New lock: both key IDs, "It is right" | On the folded sheet, because two key IDs don't fit on the broad side | `LetterWords` | Folded sheet |
| Sent request in pencil, with its days | Pencil label. The days are on the broad side. | `InkRubber`, `RubberPaper` | – |
| Empty card: address or invite link, the check with rooms and foreign origin | "+ New" and its broad side | `EmptyCard`, with its fixed time of at least 1 s and one picture for each result | Sheet |
| Errors on the own side | The same line below the address | Texts | – |
| Calling card: write a link, copy it, the field when the clipboard fails, shown once | Paper mailer | `CallingCard`, `InvitesViewModel` | Mailer |
| Up to 20 open links, a used one, two pulls to take back | Mailers in the row. A used one has a punched hole. | `InvitesViewModel` | – |
| Own address, "Copy the address" | "You" | `PocketPage` words | – |
| "What friends see", with its question until the reader confirms (P-170) | First page of the leaflet. Until the answer, the leaflet stands out of "You" by 7. | `SharingCard`, `SharingBoxes`, `SharingViewModel` | Leaflet |
| "Only for you", for all rooms, with late and failed rooms | Second page of the leaflet | `HiddenPage` | – |
| "Not welcome", strike out a line | Third page | The page of `BookPages`, taken out into its own file | – |
| "Block this address", "All of (domain)" | Words of a request | `LetterWords` | – |
| Remove, block, decline: two pulls | Film that is drawn out | `RubberTool` rules for two pulls; `leaderGeometry.ts` and `leaderPath.ts` for the strip | `DrawnFilm` |
| Clasped book when the friends don't load | Slip at the row | `ClaspSlip` | Its place |
| Contact is off | Text on "+ New" | Texts | – |
| Keys: letter, arrows, Home, End, Enter, Escape | The same | `useKeys` | – |
| Demo parameters `friends`, `contact`, `friendsFail`, `hidden` | The same | All | – |
| Visit: the door shows the wait and the reason | The set shows them until the first answer | `VisitViewModel` | See the next part |

### The visit

- **Today (read in `visit/useVisit.ts`):** the door slides shut as soon as the phase isn't `HOME`. So it comes before the answer, and the reason of a refusal is a paper on the shut door.
- **At the set:** the door waits for `hasAnswer`, the first page of the friend's library. A refusal before that is snow on the glass.
- The rule is a value of the room description: `friends.waitsAt: 'door' | 'set'`. The book room keeps `door`.
- A page can take 35 seconds (read). The film runs that long. Escape during the wait calls `cancel`, and the cartridge comes out.
- A visit that fails after the door is open uses the paper on the door, as today. The set isn't in the view then.
- The reasons are the codes of today: `FRIEND_OFFLINE`, `FRIEND_LIBRARY_TOO_LARGE`, `FRIEND_LIBRARY_CHANGED`, `FRIEND_LOCK_CHECK`, `FRIEND_PAUSED`, `NOT_FRIENDS`, `FRIEND_INCOMPATIBLE`, `SERVICE_UNAVAILABLE`.
  The glass has the short text, and the broad side of the half-pushed cartridge has the complete one.

### Keyboard, screen reader, and the page without WebGL

| Key | At the set |
|---|---|
| Tab | One stop for the set and the rack: a `GroupItem` in `describe`. Its first item is the cartridge that had the focus last. |
| Left, Right, Home, End | From cartridge to cartridge. The row moves when the next one is in the closed half. |
| A letter | The first friend with this letter |
| Enter | Takes the cartridge. Its words are buttons in a dialog, and "Visit" has the focus. |
| Escape | One step back: the question, the leaflet, the cartridge, the near view |

- The mirror has **all** friends as a list and not only the ten in the row. Each button says the name, the complete address, and the state.
- **Without WebGL, the film room uses the page of the book room** (`BookPages`, with its plain layout). `OpenBook`, `BookPages`, `OpenLetter`, and `ClaspSlip` take `engine: null` today (read), so each function
  is there without new code. There is no object to look at, so the button says "Friends" and not "Address book". This one page is the accessible way in all rooms.
- `filmRoom` has no `addressBook` body any more, so the button must come from the friends logic and not from a 3D object. Step 1 does this.
- The letters have a button of their own in the lists of both rooms, with the words of the book room. In the film room, the near view has the letters in its row, and the lists have no near view.
- The search for "without WebGL" in the browser tests found none for the friends. Step 1 adds one for each function in the table above.

## 4. Letters in every room (P-246)

### What the code does today (read)

| Layer | What it knows about rooms |
|---|---|
| `federation`: requests, new locks, invites | Nothing. A request belongs to the account. |
| `library`: the letter about friends, the time of the new password | Nothing. Both belong to the account. |
| `gateway`: `GET /friends`, sharing, account, settings | Nothing. It passes them on. |
| `LettersViewModel` | Nothing. One view model for the page builds one list from these answers. |
| `World.tsx` and `useLetters` | **Here is the only difference:** `hasRack` is true when the room has the role `letters`. The film room has none, so nothing shows the letters. |

### What follows

- Except for the [opened letters](#opened-letters-on-the-server-p-263), **no server change, no contract change, and no change of a view model is needed** for the arrival, for an answer, or for "gone in the other rooms". One answer changes `FriendsStore` once, and all rooms read the same store.
- **No change between instances is needed.** The other instance never learns that a reader has rooms with letters, and it must not. A test keeps this: the messages of `artlibrary.federation.v1` don't change.
- Another device sees an answer at its next question to the server: at sign-in, when the page gets the focus, and every 5 minutes.
- "Opened" is in the list of the account on the server (P-263), so it is the same in both rooms, after a reload, and on each device.

### The rule for future rooms

`RoomDescription` gets a field `friends` without a default. A room without a friends' object, or without a form for its letters, doesn't compile.

```ts
/** The object for friends of a room, and how news of the account comes to it. */
export interface FriendsDescription {
  /** The 3D parts: the rack with the book and its letters, or the set with its cartridges. */
  readonly objects: FriendsObjects
  /** The papers in the hand. They load late. */
  readonly papers: LateScript<FriendsPapers>
  /** Where the reader waits for the first answer of a friend's library. */
  readonly waitsAt: 'door' | 'set'
}
```

`FriendsObjects` has the calls that the logic needs: `show(row)`, `arrive(letter)`, `take(id)`, `putBack(id)`, `accept(id)`, `drawOut(id, share)`, `takeIn(id)`, and `isStill`.

### All letters

| Letter | Can the reader put it away? | Words at the set |
|---|---|---|
| Request | Accept, decline, block | Broad side |
| Request with a new lock, or from somebody who is a friend already | The same | Folded sheet |
| New lock of a friend or of a sent request | No. "It is right" or "Remove". | Folded sheet with both key IDs |
| An invite was used | Yes, or "Remove this friend" | Broad side |
| An invite isn't valid | Yes | Broad side |
| Friends exist (the first friend, "What friends see") | After the answer | Leaflet of `SharingCard` |
| A new password was set with a link | Yes | Broad side |
| Key of the instance, only for an administrator | No, it leads to the key cabinet | Broad side |
| A kind that this version doesn't know | Yes | Broad side, with the general text |

### The form of the letters (P-262, P-288, P-296, P-301)

The stakeholder chose this form and these words from a sketch on pictures of the built set.

| Letter | In the row | Printed word |
|---|---|---|
| Request | A coral paper band around the gray case | None |
| New lock | A white paper band around the gray case | New lock |
| An invite was used | The same | Invite used |
| An invite isn't valid | The same | Not valid |
| Friends exist | The same | Friends |
| A new password | The same | Password |
| Key of the instance | The same | Key |
| A kind that this version doesn't know | The same | Letter |

- An unopened letter stands forward, and an opened one is level.
- The case is a dark gray, `#6f6a60`, and not the lighter gray of the sketch (P-301). In the light at the hand, the gray of the sketch, the white band, and the label were one cream.
- The band is a little narrower than the front of the case, so the gray shows at both edges (P-296). It is also free of the edges of the broad sides, and the label throws a narrow shadow on it. The coral band has the same form, because at night the bands of two requests also looked like one strip.
- The band goes around the case and not only over the top of the label. In the light of the lamp, a white stripe on a cream label is almost invisible.
- The folded sheet has the form and the motion of the leaflet of "You". Only the two letters with key IDs have it. Its answers are on the sheet, below the two locks.
- Both sheets have three leaves. A sheet leaves its case folded, and unfolds in the hand when it is clear of the case. On its way back, it folds first. It unfolds in 0.6 seconds (`foldPlan.ts`). With calm motion, it is flat at once, as each thing of the set.
- `friends.letter.exist.text` names "the address book beside this rack". The film room gets its own words for this letter, about the leaflet of "You".

### Opened letters on the server (P-263)

The server keeps which letters the reader opened (`readIds` in `LettersViewModel`), for all devices of the account and for all rooms.

**Which service keeps the list**

The letters come from two services: `federation` has the requests, the new locks, and the invites. `library` has the letter about friends and the time of the new password. The letter about the key comes from the settings of the instance.

| Option | For it | Against it |
|---|---|---|
| **A list in `library` (chosen)** | One table and one place for all kinds of letters. `federation` doesn't change at all, so no message, no row of a friendship, and no time of an answer can tell a sender that a letter was opened. | `library` doesn't know when a letter ends. The app must say it. |
| A mark on each letter, in both services | The mark goes away with its letter, in the same transaction. | Three kinds of rows in two services. The rows of a friendship are the ones that the rules of secrecy are about (P-046), so each of these rules needs a new proof. |

**The table** in `library`, in a new migration:

```sql
-- The letters that the reader of an account opened. The apps make the IDs, and this service doesn't know what they mean.
CREATE TABLE opened_letter (
    account_id uuid        NOT NULL REFERENCES account ON DELETE CASCADE,
    letter_id  text        NOT NULL CHECK (letter_id ~ '^[A-Za-z0-9:.-]{1,100}$'),
    opened_at  timestamptz NOT NULL,
    PRIMARY KEY (account_id, letter_id)
);
```

`letter_id` is `MailLetter.id`. It has a random ID, the ID of an offered key, or a time. It has no name and no address. A lock that changes again has a new ID, so it is an unopened letter again.

**The calls**

| Call of the app | Call of `AccountService` | What it does |
|---|---|---|
| `GET /api/v1/auth/opened-letters` | `GetOpenedLetters` | Returns the IDs of the account |
| `POST /api/v1/auth/opened-letters` with `opened` and `gone`, two lists of IDs | `ChangeOpenedLetters` | Adds `opened`, deletes `gone`, and returns the new list. An ID that is there already, or isn't there, is no error. |

The account always comes from the session and never from the request.

One call has at most 100 IDs, in both lists together. The app sends the other ones with its next question.

**Why the calls are at `/auth` and not at `/library`:** the list belongs to the account. A library is one room (`?wing=`), it has a revision for the synchronization, and friends can see it. A letter hangs in each room, and it can be about the password or the instance. So the calls are beside `DELETE /auth/password-letter`, which puts such a letter away, and `AccountService` has them. The routes at `/auth` accept a body of at most 16 KiB. That limit protects the sign-in, so it stays, and 100 IDs of the greatest length fit into it.

**What the reader sees**

| Case | Result |
|---|---|
| The reader opens a letter | It counts as opened at once. The app sends the ID in the background. |
| The call fails | Nobody sees an error, because the letter itself is safe. The app sends the ID again with its next question to the server. After a reload before that, the letter is unopened again. |
| A reload, or a second device | The app shows the letters only after it has the list. So no letter stands forward first and then goes back. In both rooms, an opened letter is level with the others and behind the unopened ones (P-244). |
| A second device is open at that time | It sees the change at its next question: when the page gets the focus, and every 5 minutes. A letter in the hand stays there. |
| The list doesn't load | The letters come, and all of them are unopened, as today |
| The first start after the update | All letters are unopened one time |

**When an ID goes away**

| Cause | What happens |
|---|---|
| The reader answers the letter or puts it away | The letter isn't in the lists of the services any more. The app sends its ID as `gone`. |
| The sender takes the request back, the sender is removed or blocked, or the request expires | The same, at the next question of any device |
| The account is deleted | The database deletes its rows with the account |
| No app asks any more, or an app has a fault | An account has at most 1,000 rows. The oldest one goes away first, and its letter is unopened again. |

An app must not delete the ID of a letter that it only doesn't know yet, for example one that another device opened a moment ago. So each question has an order: first the list of opened IDs, then the letters. Each letter of the list was there before the list was
read, so when the letters come after it and all sources answered, a missing letter is really gone. When one source failed, the app sends no `gone`.

**Refusals**

| Case | Status | Code and reason |
|---|---|---|
| No session | 401 | As for each other call of the account |
| An ID with another form | 400 | `WRONG_FORMAT` or `TOO_LONG`, with the new `ValueName.LETTER_ID` and the limit |
| More than 100 IDs in both lists together | 400 | `OUT_OF_RANGE`, with `ValueName.LETTER_COUNT` and the limit |

No refusal says that a letter doesn't exist: the service doesn't know the letters. So the call can't tell anybody which IDs are real.

**The rules of privacy, each with a named test.** They are commits of their own, before the app uses the calls.

| Rule | Test |
|---|---|
| Only the account gets its list. Another account of the instance, an administrator, and a friend don't. | `noOtherAccountGetsTheOpenedLetters` |
| A call changes only the list of its own session, also with the ID of a letter of another account | `aCallChangesOnlyTheListOfItsSession` |
| The sender of a request gets the same bytes in each answer, whether the letter is unopened or opened | `theSenderOfARequestCannotSeeThatItWasOpened` |
| No message goes to another instance when a reader opens a letter, and the contract `artlibrary.federation.v1` has no field for it | `anOpenedLetterSendsNothingToAnotherInstance` |
| No ID of a letter is in a log, a trace, or a metric | `noTelemetryHasTheIdOfALetter` |
| The rows go away with the account | `theOpenedLettersGoWithTheAccount` |

`ExportCompletenessTest` gets the reason "a hint of the app" for the table, as `friends_letter` has it: the letters belong to this instance, so the export doesn't have the list.

**The order of the work**

1. The table, the two calls, and the refusals, with the tests of `library` and `gateway`.
2. The rules of privacy: one commit, only tests.
3. `LettersViewModel`: the list comes first, then the letters. `LettersState.isComplete` also waits for the list. The memory gateway of the tests gets the same calls and passes the same suite.
4. Browser tests in both rooms: a reload, and a second device.

## 5. What changes in the product

### New

| File | Content |
|---|---|
| `web/src/world/rooms/films/FriendsSet.ts` | The set, the rack, the cartridges, and their motions |
| `web/src/world/rooms/films/friendsSetPlan.ts` | Places, ways, the near view. No three.js, so Node tests it. |
| `web/src/world/friends/rackPlan.ts` | The order of the row, the steps of the loop, the letter plate, the far jump |
| `web/src/world/rooms/films/DrawnFilm.ts` | The strip that a pull draws out |
| `web/src/world/rooms/films/set/` | The papers: `CartridgeInHand`, `OwnCartridge`, `Leaflet`, `SetSlip`. The late script is `SetPapers`. |
| `web/src/world/friends/useFriends.ts` | The logic without a form: what the reader holds, a visit, a letter, the focus |

### Changed

| File | Change |
|---|---|
| `friends/useAddressBook.ts`, `friends/useLetters.ts` | Their logic goes to `useFriends`. The form of the book room stays. |
| `objects/roles.ts`, `rooms/RoomDescription.ts` | The roles `friendsRack`, `addressBook`, and `letters` become `friends` |
| `rooms/films/filmRoom.ts`, `rooms/films/layout.ts` | The set in place of the rack and the book, also in `fixings` and in `visit.hidden` |
| `rooms/films/SpeakerObject.ts` | `FROM_RIGHT_MM` 78 becomes 69 |
| `visit/useVisit.ts` | `waitsAt` |
| `Engine.ts` | `addressBook.peek`, the label of the book, and the near view go through `friends` |
| `World.tsx`, with Escape and Enter | One `friends` in place of the book and the letters |
| `friends/BookPages.tsx` | The page "Not welcome" becomes a file of its own, for both forms |
| `sound/recipes.ts` | One sound `cartridge` for the click |
| `scripts/sharedParts.ts`, `chunks.test.ts` | A shared part for the papers that both forms use |

### What goes away

- In the film room: `friendsRack`, `addressBook`, and the label "Friends" of the book in the picture of the bell card.
- `FriendsRack` without a chute: the parameter `hasChute`, and the object `friendsRack`. Only `letterRack` stays.
- `hasRack` in `useLetters`.
- The book room loses nothing.

### Texts, documents, site

- New texts below `friends.set.*`, with `.spoken` for a screen reader, in `shared/messages/en-US.json` and `notes.json`. The word "address book" leaves each text that both rooms use.
- `docs/friends-room.md`: a section with a link to this plan. `docs/architecture.md`: the field `friends`. `docs/product.md` (the coordinator): the table of the objects for friends.
- `site/content/use/friends.md`: a part "The television" with its picture. `site/objects.json`: the new elements.

### The catalog of elements

`web/catalog/list/friends.ts` gets these, and `docs/visual-audit.md` gets a row for each. The stakeholder reviews them.

| Element | States | Motions |
|---|---|---|
| `films-friends-set` | Dark, line, warm picture, snow, by day and at night | Push in, warm up, push out, snow, "Knock again" |
| `films-friends-rack` | 0, 3, and 40 friends, the longest names | One step, a far jump, a typed letter |
| `films-cartridge` | Friend, sent, not available, request, You, New, in each of the eight colors | Taken, turned, put back |
| `films-cartridge-film` | First pull, second pull | Both pulls, "Put it back" |
| `films-friends-leaflet` | Three pages | It unfolds, a page turns, it goes in |
| `films-friends-mailer` | Open, used | The blank goes in |
| `films-letter-cartridge` | Each kind of letter | It arrives, it is answered elsewhere |

`friends-address-book` and `friends-rack` lose their pictures of the film room.

## 6. Costs against the limits

### What the book and the rack free

Counted with the builders of the code, without a chute. The number of calls is read from the meshes that are visible while the book is shut.

| Part | Draw calls at rest | Triangles | Calls in each shadow picture | Triangles in each shadow picture |
|---|---|---|---|---|
| Rack | 1 | 2,960 | 1 | 432 |
| Shut book: cloth, tabs, pages, label, its sheet | 5 | 3,648 | 1 | 48 |
| **Sum** | **6** | **6,608** | **2** | **480** |

### What the set may cost

| Part of the set | Draw calls | Triangles (estimate) | Casts a shadow |
|---|---|---|---|
| Walnut: the set, the rack, the closed half | 1 | 900 | Yes, as plain boxes |
| Brass and dark parts: panel, feet, slot, window, reel, knob, lamp, thumb wheel | 1 | 2,600 | No, the walnut covers it |
| Glass with its picture | 1 | 200 | No |
| Cases of the cartridges, instanced | 1 | 10 × 110 | Yes, as boxes |
| Labels, plates, and bands, instanced, with one picture for all texts | 1 | 100 | No |
| **Sum** | **5** | **4,900** | **2** |

Built, the set has 10,500 triangles. The rims, the frames, and the knob need them: in the near view on a screen with two pixels for one, their outlines are 0.2 to 0.5 pixels away from a true circle, and with three quarters of the parts they would be 0.4 to 0.9 pixels away. The triangles that look to the wall are left out.

| Part | Triangles |
|---|---|
| Brass: the rims around the openings 1,100, the two holders of the plates 730, the panel with its screws 770, the feet 350, the dark parts inside 290 | 3,240 |
| 17 cartridges, 174 each: 116 of them are the front with its two openings | 2,960 |
| Walnut: the bent case 880, the boards of the rack 590 | 1,470 |
| Ivory frame, glass and lens, knob, thumb wheel, reel | 2,830 |

| Limit | Today | With the set |
|---|---|---|
| Room at rest: 160 calls | 159 | 158 |
| Frame of the lamp: 215 calls | 214 | 213 |
| Triangles: 900,000 | About 789,000 | About 787,000 |
| Shaders: 40 | 40 | 40. Use the forms of the materials that the room has. The glass is the risk: if it needs a new shader, use the paint of the leader of an open can. |
| Pictures: 48 | Not found | +1 for the texts and the glass. The cloth of the book may go away. Measure it. |
| Upload in one frame: 4.2 MB of pictures | – | One picture of 1024 × 512 has 2.1 MB. It loads behind the curtain. A new name writes only its own part. |
| Scripts | `filmRoom` 135.9 kB, `BookPages` 77.2 kB (limits) | About +12 kB in `filmRoom`, and a late script of about 15 kB |

The numbers 159, 214, and 789,000 are from the coordinator. The lift adds about 3 calls at rest and the reading wheel gives back about 1, so **the set must not cost a call more than it frees**.

Three rules keep this:

1. At rest, the reel and the knob are a part of the brass mesh. During a visit, they are drawn as two own meshes, and the brass mesh leaves them out.
2. The cartridges in the closed half are drawn only while the row moves.
3. The papers and the film in the hand are up to 3 more calls. A swing of the lamp that still goes on ends first. Then the view goes near, where the lamp isn't visible.

## 7. Steps

The set doesn't depend on the lift or the reading wheel. But the pictures of the sketches have the wall of P-245 and the wider room of the wheel. So build it after the wheel of the film room, and measure
the names there: they are about 5 percent smaller than today.

### Step 1: Friends without a form

`useFriends`, the field `friends` in `RoomDescription`, the button "Friends" without a 3D body, and the shared script. The book room and the film room look and work as today.

- **Unit tests:** `letterOrder` as today, the logic of `useFriends` with a form that only records its calls.
- **Browser, three engines:** `friends`, `friends-letters`, `letters`, `visit`, `rooms` without a change. New: each function of the friends without WebGL, in both rooms.
- **Budgets:** `chunks.test.ts`. No draw call changes.

### Step 2: The set replaces the book in the film room

All of sections 1 to 3 except the letters: the set, the rack, the loop, the near view, the visit with its film and snow, "+ New", the mailer, "You" with its leaflet, the pencil, two pulls, and the sound. The book and its
rack leave the film room in the same step, so no function is there twice and none is missing. The film room has no letters before this step and none after it.

It is one merge. Build it in this order on its branch: plan and still parts, row and near view, papers, visit, pulls.

- **Unit tests:** `friendsSetPlan` (each way is free, the slot and the closed half hold a cartridge, no line of sight reaches a change of names), `rackPlan` (order, one step, a far jump, 0, 8, 9, and 500 friends, Cyrillic names, two equal names).
- **Browser, three engines:** a new spec `friends-set` for each row of the table in section 3; `visit` with an answer after 0, 3, and 35 seconds and with each error code; `views` with the near view; `rooms` (the reader changes the room during each motion).
- **Contrast and words:** `legible` and `contrast` for a name of 3, 10, 16, 32, and 60 characters, by day and at night, at 1440 × 900 and 390 × 844.
- **Collisions:** a visit, a step of the row, both pulls, the leaflet, and a cartridge in the hand while the lever moves.
- **Budgets:** `filmRoom` (160 at rest), `budgets` with the lamp, a visit, and a far jump. No frame in 10 seconds at rest, also with snow on the glass.
- **Catalog:** all elements above except `films-letter-cartridge`.

### Step 3: Letters in every room

The gray cartridge, each kind of letter, the arrival, "answered elsewhere", and the order of P-244. The part for letters in `FriendsDescription` loses its "optional" mark, so the rule holds for each future room.

- **Shared tests:** one answer removes the letter from the only list; no message to another instance has a room.
- **Browser, three engines:** `letters` and `friends-letters` in both rooms with the same cases; an answer in the book room and then a change to the film room, and the other way; an answer on another device; a letter that comes during a visit, in the near view, and while a
  cartridge is in the slot; nine letters.
- **Catalog:** `films-letter-cartridge`.

Each step also updates the texts, the documents, the site, and the rows of `docs/visual-audit.md`.

## 8. Questions for the stakeholder

All four have an answer: 1 is A (P-262), 2 is B (P-263), 3 is A (P-264), and 4 is A (P-265).

**1. How do the other letters look in the film room?** The sketches show only a request. Other letters are longer, for example two key IDs of a new lock.

| Option | What it costs |
|---|---|
| A (recommended). The same gray cartridge, with a white band and one printed word, for example "New lock". A short text is on its broad side, and a long one is on a folded sheet inside. | One more sketch before step 3 |
| B. A newsreel: the reader pushes the cartridge into the slot, and the words stand on the glass. | One more action for each letter. The glass is small, so long letters need several pictures. |
| C. A small flat film tin with a paper inside. | A second form, a second motion, and about 1 more draw call |

**2. Does the app remember which letters you opened?** Today a reload forgets it, and another device doesn't know it. The letters themselves stay.

| Option | What it costs |
|---|---|
| A (recommended). As today: after a reload, an unanswered letter stands forward again. | Nothing |
| B. The server remembers it for all devices. | A new table and a new call. The letters come from two services, so one of them must keep a list of IDs. |

**3. What does a press on a cartridge do in the usual view?**

| Option | What it costs |
|---|---|
| A (recommended). The view goes near. The next press takes a cartridge. | One more press for a visit. The reader can read each name before the choice. |
| B. The cartridge comes to the hand at once. The near view needs a press on the set or on the plate "Friends". | A cartridge is about 14 pixels wide, so a wrong one is easy to take, most of all with a finger. |

**4. A letter comes while the row shows other friends, for example K to S. What moves?** This happens only with more than eight letters and friends.

| Option | What it costs |
|---|---|
| A (recommended). The row turns to its start, and the gray cartridge goes to the place after "You", as in P-248. | The row moves without the reader. It waits until the reader's hand and the near view are free. |
| B. The gray cartridge stays half out of the slot until the reader takes it. | No visit is possible before the reader takes it, because the slot isn't free. |

## 9. Risks, and what this plan couldn't find out

| Point | What to do |
|---|---|
| The film room has almost no free draw call | Build the still parts first and measure them with `BUDGET_LOG=1`, before the papers |
| The glass may need its own shader, and 40 of 40 are in use | Try it in the first days of step 2 |
| Nobody measured how many pictures the film room uses of its 48 | The same run |
| The broad side is 62 × 52 and not 74 × 54 as in the sketch | Set the longest address and the longest words of each language first |
| The openings in the closed half are visible while the row has empty places | A unit test for the lines of sight, and a look near |
| Snow that moves draws frames | It stops after 10 seconds |
| The set on the other wall of P-245 and with the wheel wasn't checked in the room | `collisions` and the widest window, 2560 × 1100 |
| Nothing was run for this plan except the counts in Node | Step 1 starts with the existing browser tests |
