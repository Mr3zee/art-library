# The administration in the room

Status: [steps 1 and 2](#7-build-steps) and the server part of step 7 are built: the view models, the rules of the server, and the way in with the brass key. The
ledger of step 3 is built. Of step 4, the envelope and the card "New password" are built. The corner of the envelope behind the strip and the seal that cracks
after 1 hour are open.
The design follows P-108: the administration is a set of objects in the room, not a plain page. It replaces section 4 of [Friends in the room](friends-room.md#4-the-administrator).

- Sections 1 and 2 are for the stakeholder.
- Sections 3 to 9 are for the builders and for the security review.

The IDs in parentheses point to the [decision log](DECISIONS.md).

## 1. The idea in one page

Your card at the front desk already has the stamp "Keeps the keys". Now the keys are there too. When an administrator is at the desk, a **brass key**
hangs beside the card, with its paper tag. You press the key, and you walk along the desk to its left end. This is the **keeper's side**. Five objects stand there:

1. **The ledger "Readers".** Each reader has one paper strip in the ledger. You pull a strip out to act on it. You turn it over to its gray side
   "Off", and the reader can't sign in. You tear it, and the account is gone.
2. **The sealed envelope.** It carries a link for a new password. You copy the link, and the envelope gets a wax seal with the time "until 15:40".
   After 1 hour, the seal is broken and the envelope is empty.
3. **The signal box "Other libraries".** A lever has three positions: no library, listed libraries, all libraries. A crank starts a real test of
   the connection. Ten lamps show the ten results, and a printed strip says what to do next.
4. **The key cabinet.** The key of your library hangs in it. Beside it is the place for the copy that you keep outside of the house. The place is
   empty until you confirm your backup.
5. **The sign "New readers".** It says who can register. Behind it leans a card with the facts of this library.

**Nobody else sees any of this.** Another reader has an empty desk: no key, no locked cabinet, and no word for a screen reader. The server refuses
each call from another account. The room only decides what it draws.

**One rule for each serious step.** The first motion shows what will happen, in plain words. The second motion does it. Escape, or a press
beside the object, goes back. This is the rule of the crate and of a friend's card (P-109, P-116).

| Object | The alternative | Why not |
|---|---|---|
| The keeper's side of the front desk | A locked cabinet in the library view | It needs space on a wall that has none, and each reader wonders what is in it. |
| The brass key on the desk | A second drawer below the first one | The drawer is 53 mm high and as wide as the narrow window. A ledger and ten lamps don't fit. |
| The ledger with strips | A box with one card for each reader | A box shows one card at a time. The ledger shows about 20 readers at once, with their states. |
| The sealed envelope | A line with the link in the ledger | The link is a secret that the server shows one time. An envelope closes, and a line stays open. |
| The signal box | A telephone switchboard with one cable for each known library | A cable looks like a live connection. The app must not show when a friend visits (P-049). |
| The key cabinet | A safe with a number lock | A lock suggests a protection that isn't there. The key file is on the server. |
| The sign "New readers" | A turnstile at the desk | It is a large object for a choice that you make one time. |

**What stays outside the room.** Three repairs of the key need a person with access to the server, and they stay commands there: `new-identity`,
`accept-key`, and `cancel-rotation`. The room shows the name of the guide. The backup itself is also a command.

## 2. Decisions for the stakeholder

| # | Question | Recommended default | What the alternative costs |
|---|---|---|---|
| 1 | Is the keeper's side invisible for other readers, or a locked thing that they can see? | **Invisible.** Nothing is in the room, and nothing is in the page. | A locked cabinet makes each reader curious, and it helps nobody. |
| 2 | Is it a part of the front desk, reached with a key that lies on the desk? | **Yes** | A cabinet in the library view is nearer, but it takes space from the books each day for a few uses in a year. |
| 3 | Can only an account that is off be deleted? | **Yes, and the server enforces it.** A deletion then has a stop before it: off is reversible, and deleted isn't. | Without it, two motions in one minute remove all books of another person for good. |
| 4 | Does the administrator write the own password again before a deletion, a password link, and a new key? | **Not now. Yes before the first instance is on the internet** (P-120). It is one line on the paper and one check on the server. | Without it, a person at your open browser can take over each account with a password link. With it now, each action takes longer at home. |
| 5 | Can the sign "New readers" change who can register? Before, it was a setting on the server, and a change needed a restart. | **Yes.** The server and the view model have it. | Without it, you need the server to stop unwanted registrations. |
| 6 | Can an administrator give the keys to a second reader? Today only the first account is an administrator, and nothing can change it. | **Yes, in a later package.** It also solves the forgotten password of the only administrator (D-A1-4). | Without it, a person who forgets this password needs a new command on the server. |
| 7 | Does a password link open the front desk with a card "New password", in place of a plain page? | **Yes.** It is the same card as for a registration. Without WebGL, the same card is on a plain ground. | A plain page is a second look to build and to keep. |

## 3. What exists

All HTTP routes and view models for this design exist, except the ones in [What is missing](#8-what-is-missing). No web part exists for them, except the letter about the key
and the invite code.

| Function | Route | Client API | In-memory gateway | View model |
|---|---|---|---|---|
| List of accounts: names, role, state, day of registration, end of the open password link | `GET /admin/accounts` | `AccountAdminApi.getAccounts` | Yes | `ReadersViewModel` |
| End a look into the ledger: the accounts of the list aren't new any more | `PUT /admin/accounts/seen` | `markSeen` | Yes | `ReadersViewModel` |
| Turn an account off or on | `PUT /admin/accounts/{id}/state` | `setState` | Yes | `ReadersViewModel` |
| Delete an account | `DELETE /admin/accounts/{id}` | `delete` | Yes | `ReadersViewModel` |
| Make or cancel a password link | `POST`, `DELETE /admin/accounts/{id}/password-link` | `createPasswordLink`, `cancelPasswordLink` | Yes | `PasswordLinkViewModel` |
| Use a password link | `POST /auth/password-link` | `AuthApi.usePasswordLink` | Yes | **Missing**, and the web app has no path `/password` |
| Mode, key, rules, known instances, state of the proxy | `GET /admin/federation` | `FederationAdminApi.getSettings` | Yes | `AdministrationStore.settings`, for `BrassKeyViewModel`, `SignalBoxViewModel`, `KeyCabinetViewModel`, `NewReadersViewModel`, and `LettersViewModel` |
| Change the mode | `PUT /admin/federation/mode` | `setMode` | Yes | `SignalBoxViewModel` |
| Block list and allowlist | `POST /admin/federation/rules`, `DELETE …/rules/{id}` | `addRule`, `removeRule` | Yes | `SignalBoxViewModel` |
| Contact with other instances for one account | `GET`, `PUT /admin/federation/accounts` | `getAccounts`, `setAccountEnabled` | Yes | `ReadersViewModel` |
| New key, finish a rotation, confirm the backup | `POST …/key/rotation`, `POST …/key/rotation/finish`, `PUT …/key/backup` | `rotateKey`, `finishKeyRotation`, `confirmKeyBackup` | Yes | `KeyCabinetViewModel` |
| Self-test | `POST /admin/federation/self-test` | `runSelfTest` | Yes | `SignalBoxViewModel` |
| Name of the library and registration mode | `GET /instance` | `AuthApi` | Yes | `ReaderCardViewModel`, `NewReadersViewModel` |
| Change who can register | `PUT /admin/registration` | `AccountAdminApi.setRegistrationMode` | Yes | `NewReadersViewModel` |
| Open invites for new readers, and the end of one | `GET /admin/invites`, `DELETE /admin/invites/{id}` | `getInvites`, `cancelInvite` | Yes | `OpenInvitesViewModel` |
| Invite code for one new reader | `POST /auth/invites` | `AuthApi` | Yes | `ReaderCardViewModel`. It is on the reader's card. |
| Letter about a used password link, for the user | `DELETE /auth/password-letter` | `AuthApi` | Yes | `LettersViewModel` |
| Letter about the key, for the administrator: no backup, or a key that other instances reject | `GET /admin/federation` | – | Yes | `LettersViewModel` (`MailLetter.InstanceKey`) |
| Version of the app | None. The build sets `VITE_APP_VERSION`. | – | – | `DrawerList.tsx` shows it. |

**Rules of the server that the objects must show correctly:**

| Rule | Effect on the design |
|---|---|
| No route changes the own account | The own strip is glued to its page. |
| "Off" ends all sessions at once and cancels an open password link | The words on the strip say it before the second motion. |
| A sign-in to an account that is off gets the same answer as a wrong password | The app doesn't tell the reader. The strip reminds the administrator to do it. |
| A deleted user name is reserved, and `library` has only its hash | The ledger can't list deleted names, so it has no stamp "deleted". The strip is gone. |
| `unfinishedDeletions` is only a number | A torn corner on the last page: "1 deletion is still being finished." |
| The server shows a password link one time | After the envelope closes, nobody can read the link again. |
| A password link works for 1 hour (T-147) | The seal takes its time from `expiresAt`. |
| Only an account that is off can be deleted | The word "Delete" is only on a gray strip. |
| Only the user learns that a link was used, and nobody can clear the time | When the envelope is gone, the ledger doesn't say if the link was used, canceled, or too old. |
| No answer has the books or friends of an account, or a number of them (P-052, P-079) | No object has a place for such a number. |
| `NOT_CHECKED` and `PRIVATE_ADDRESS` are never a success | These lamps stay dark and have a paper flap. |
| The self-test returns all results in one answer, after up to 30 seconds. At most 5 tests run in 10 minutes. | The lamps can't show the progress of the real test. They light up when the answer is there. |

## 4. The place

### The keeper's side

The front desk is a thing in the place of the reader (`DeskObject`). Its board goes from 1,800 mm left of the card slot to 1,500 mm right of it. The keeper's side is
the part of the same board from about 600 mm to 1,200 mm left of the slot.

**Motion.** The reader walks along the desk:

1. The reader's card goes down into the desk, and an open drawer closes. This is the rule for each step from the card today.
2. The desk slides to the right by 900 mm. The camera goes left by 135 mm more, at most to the end of the wall. So the room behind the desk
   moves a little, as it does for a person who takes two steps. The vertical way of the desk uses the same method today (`sitDown`).
3. The objects are on the board already. Nothing appears.

| Question | Answer |
|---|---|
| Does something pass through something else (P-089)? | No. All things of the desk move together. The bell on the bookcase and its card are behind the desk. |
| Does the board end in a wide window? | No. At 3,440 × 1,440, the view needs about 600 mm to each side of its middle, and the board has 900 mm there. |
| Is it visible in the usual desk view? | In a window that is much wider than high, the right end of the keeper's side is at the edge. Only an administrator sees it, so this is fine. |
| Does it cost frames in the library view? | No. The desk isn't drawn there. |

### The brass key

- It is on the desk top right of the card, nearer to the reader. An old key of 60 mm hangs on a brass hook, with its bow up. The hook is on the **key board**: a small wooden
  frame of 90 × 82 mm with green felt. It stands in a groove of a wooden foot and leans back a little. A key that lies flat is only a line, because the reader sees the desk top almost from the side.
- Its paper tag hangs beside it, on a knotted string over a pin: "Keeper's side". The tag stays on the board, so its words never turn away.
- There is one board, and it runs on a **brass rail** on the desk top. A brass shoe below its foot is around the bead of the rail. The rail is in front of the pen, the ink, and the
  card slot, and it has a stop at each end. The left stop is at the keeper's side, and the right one is outside of each view. The rail is a part of each desk, also for a reader
  without the role, so it doesn't appear at a sign-in. It says nothing about the role.
- A **cord** pulls the board. It goes from a ring on the shoe above the rail to a small brass pulley at the left stop, and there it goes down. A weight behind the desk pulls it, so the
  cord is always taut. Nobody sees the weight. Beside the card, a **catch** holds the board: a brass tooth that a spring lifts out of the desk top. Each desk has the cord, the pulley, and
  the catch too. Without a board, the empty hook of the cord waits at the pulley.
- On the walk, the board runs along with the reader. First the tooth of the catch goes down, and then the weight pulls: the board gets a little faster on its way, and it stops softly at
  the stop. On the way back, the reader pulls the board and the weight with an even speed. The shoe goes over the tooth, and the tooth comes up behind it with a click. The key and the tag
  swing on their hooks.
- It is there when the account has the role `ADMINISTRATOR`. It arrives after the sign-in: it runs in on the rail from the right, from outside of the view, so it doesn't appear abruptly (P-038). It leaves on the same way.
  The hook of the cord goes to the board first, and it comes back to the pulley when the board is gone.
  The key is first, and the card waits for it. When the role comes while a card is up, the key waits for the next card. While nobody sees the desk, the key goes to its place at once.
  When the board leaves, the card comes up again as soon as the board is outside of the view.
- A press starts the walk. At the keeper's side, a press on the key leads back.
- When something needs attention, the tag has a red edge and another word. The room has no sign for it in the library view, except the letter about the key.

| Tag | Cause |
|---|---|
| "Keeper's side" | Nothing to do |
| "No copy of the key" | `backupConfirmed` is false |
| "Key refused" | `ownKeyRejected` |
| "Look at the proxy" | `proxy` has a problem |

`BrassKeyViewModel` has the order. The first cause in the order "Key refused", "No copy of the key", "Look at the proxy" wins.

### The objects on the board

All sizes are proposals. The builder checks them in the room.

| Object | Size (mm) | Place on the board |
|---|---|---|
| Sign "New readers" with the card of the library behind it | Three sides of 94 × 56, on an arm of brass | Left, at the back, behind the rack with the envelopes. The card is 92 × 54, so the sign turns above it. |
| Signal box | 240 × 170, 90 deep | Middle, at the back |
| Key cabinet | 140 × 190, 60 deep | Right, at the back |
| Ledger, closed | 200 × 260 × 24 | Middle, at the front, on a low sloped stand, because the reader sees the board from the front |
| Rack with blank envelopes, sealing wax, and stamp | 120 × 60 | Right, at the front. It stands at the left, because the right has no space, see [the open points](keeper-side.md#the-place-of-the-rack-with-the-blank-envelopes). |
| Key board with the brass key | 90 × 82 | Right end, at the front |

Each object is a place to start from. A press brings the ledger, an envelope, or a printed strip in front of the reader, as a book comes from its shelf. The signal box and the
key cabinet stay where they are, and the reader comes nearer: the desk moves toward the reader until the object fills the window without 28 px at each side.

| Window | What the reader sees of the keeper's side |
|---|---|
| 1150×650 | About 680 mm of the board: all objects |
| 820×600 | About 490 mm: two stops, with the signal box at both |
| 390×844 | About 230 mm: three stops. This size isn't a target now (P-111). Beside the card, only the edge of the key board is in the window. A press on it works. |

The arrow keys and the drag on the board go from stop to stop. `keeperPlan.ts` computes the stops from the size of the window. The first stop always shows the key.

### Why invisible, and not locked

- A reader can't do anything with a locked thing. It only makes a question, and the answer is "not for you".
- Invisible is also simpler to check: the code of the keeper's side doesn't run for another reader, so a mistake in one object can't show it.
- It isn't a secret that an instance has an administrator. The first card of a new library says "Its reader keeps the keys". So invisible is a matter of
  a calm room and not of protection. The protection is on the server only.

## 5. The objects in detail

Words in quotes are the texts for the first version. Paper texts have at least 11 px, and the texts at the desk have at least 12 px today (`LEAST_TEXT_PX`).

### The ledger "Readers"

A cloth book with two pages. Each page has slits, and in each pair of slits is a paper strip, as in an old index of a library. The strip has the user
name in the first line, the display name in the second line, and the day of the registration at the right.

| Number of readers | Behavior |
|---|---|
| 1 | One strip, the own one, glued to the page. Below it, in pencil: "Invite a reader on your own card." |
| Up to 20 | One pair of pages, at most 10 strips on each page |
| 200 | 10 pairs of pages. A typed letter jumps to the next user name with this letter. |
| Thousands | One answer has all accounts (D-A1-1). It works, but nobody made it for this number. |

The strips are in the order of the user names (P-306). The slits are there so that a strip can go between two others. The day "since" stays on each strip. In a
window below 700 px, one page is visible at a time.

- **The order comes from the client**, from `ReadersViewModel`, so each client has the same one. The answer of the server keeps its order, the oldest account
  first. With an `ORDER BY` for names, the order would depend on the collation of the database of each instance.
- **The rule:** a user name has only `a` to `z`, digits, `_`, and `-` (`validateUserName`). So no other script and no upper case can come, and the order is
  the one of the character codes: `-`, digits, `_`, and then `a` to `z`. All names without a letter at their start are together at the front.
- The tabs and the typed letter use the same first character. A name in another script is a display name, and nothing is sorted by it.

**The thumb index tabs (P-298).** They stand out of the edge of the leaves, as at the address book.

| Question | Answer |
|---|---|
| Which letters have a tab? | Only the letters that have a reader. All names that start with a digit or a sign have one tab, "#". |
| What does a press do? | The ledger opens at the page with the first strip of the letter, and this strip gets the focus. It is one turn of one leaf, also over many pages. |
| Where is a tab? | On the leaf of its first strip. The tabs of the pages before this one are at the left edge, and the others are at the right edge. A tab goes over with its leaf. |
| And with one page? | In a narrow window, the turned pages are outside of the view. So all tabs are at the edge of the page that lies, also those of the turned pages (P-314). The leaf turns without them. |
| Where are the open invites? | Their slips start on a page of their own after the last reader (P-313). While the ledger is open, they stay on this page, also when a reader is deleted. Their own tab is the lowest one, from brown paper, with the word "Invites". It isn't there without an open invite. |
| What if the edge is too short? | In a low window, a tab stands for the letters up to the next one, as at the address book. No tab is lower than its letter. |
| What do the tabs do while a strip is in the hand? | They stay where they are and take no press, as the other strips. First, the strip goes back. |
| What if the list changes while the ledger is open? | The tabs follow the strips. |
| What about the closed ledger? | Its boards go over the tabs, so the cover is 8 mm wider. The ledger stays in the middle of its stand. |
| How many draw calls? | None more. The tabs are in the paper mesh of their page, and they bend with the leaf. |
| The keyboard | A typed letter goes to the next name with this letter, as before. The Tab key reaches the tabs after the strips of the page. |
| Without the 3D scene | The tabs are buttons at the edge of the plain page, with the same places. |

**Who is new?** A reader is new when the account came after this administrator last looked into the ledger (P-312).

- The strip says "New" below its day, at the place of the word "Off". With both, it says "New, Off". Only the line that the pen strikes through has no "New".
- The first page has the words "3 new" beside the title. Each press goes to the next new reader, and after the last one to the first one again.
- The marks stay during one complete look, also after a change of an account. When the ledger is shut and back on its stand, the app calls
  `PUT /admin/accounts/seen`. The next look has no old marks. When the call fails, the marks are there one more time.
- The call sends the time of the list that the keeper saw, `listedAt`. So a reader who registers after that list stays new. The server refuses a time
  in the future. A time before the stored one changes nothing.
- `library` stores this time for each administrator, in `account.accounts_seen_at`. So two administrators have their own marks, and all devices of
  one administrator have the same ones. Before the first look, all other accounts are new.

**States of a strip:**

| State | Source | Look |
|---|---|---|
| Active | `ACTIVE` | White strip, ink |
| Off | `OFF` | The gray side of the strip, with the printed word "Off" |
| Unknown | `UNKNOWN` | White strip with a pencil question mark. No action. |
| Own account | The ID of the session | Glued. The stamp "Keeps the keys". |
| Open password link | `passwordLinkExpiresAt` | The end of a sealed envelope sticks out of the slit at the outer edge of the page. The strip says "link until 15:40". |
| No contact with other libraries | `AccountFederation.enabled` is false | An empty tick box "Other libraries" at the right end. The box is there only when the instance has a domain. |

**The envelope at a strip:**

- It sticks out at the outer edge of the page, so at the left end of a strip on a left page. At the fold, the paper bends.
- Its time is on the strip, at the place of the word "Off". Between the strip and the edge of the page are only 10 mm, too little for words that a person can
  read. The two words never meet, because "Turn off" also cancels the link.
- Before the hand takes the strip, the envelope slides behind it. When the strip is back in its slits, the envelope slides out again.

**Actions.** A press on a strip, or a pull, takes it out of its slits. A strip is a longer sheet, folded into five panels, and only the first
panel is visible in the slits. The strip lies down on the opposite page, unfolds there, and shows its words. It folds before it goes back. In a narrow window with
one page, it lies on this page.

| Action | First motion | Words that appear | Second motion | Call |
|---|---|---|---|---|
| Turn off | "Turn off" lifts the right lower corner of the sheet, so its gray side is visible | "ann can't sign in, and all open sessions end now. Friends find a closed door. Nothing is lost. The app doesn't tell ann the reason, so tell them yourself." | The strip folds and turns over. It slides back with its gray side up. | `setState(OFF)` |
| Turn on | One motion: "Turn on" | Before the press: "ann can't sign in now. After “Turn on”, the old password works again." | – | `setState(ACTIVE)` |
| Other libraries | One motion: the tick box | Under the box: "Friendships of ann with other libraries pause. None ends." | – | `setAccountEnabled` |
| New password | "New password" brings a blank envelope from below. The open ledger hides the rack. | See [The sealed envelope](#the-sealed-envelope) | | |
| Delete, only on a gray strip (question 3) | "Delete" pulls the strip out to the edge of the page. A tear of 10 mm starts at its upper edge. | "All books, reads, reviews, notes, and friendships of ann are gone for good. Nobody can bring them back. No new reader can ever have the name ann." | The strip tears into two halves, and both sink below the desk. The strips below move up. The first strip of the next page goes through its slit and comes out at the end of this page. | `delete` |

- Each second motion has its own words on the paper: "Turn ann off", "Delete ann for good". So no word is only "Yes".
- The second motion starts only after the first animation ends. A double click counts one time, as at the trapdoor of the crate.
- The motion of the second step starts after the answer of the server. Until then, the strip stays in its position. So the ledger never shows a state that the
  server doesn't have.
- With an unknown result, the ledger loads again and shows the state of the server. The app never sends a deletion a second time by itself.
- The answer `CONFLICT` for the own account can't happen, because the own strip has no actions. When it happens in two tabs, the ledger loads again.
- The strip follows the server also when another tab changed the account: it turns over, or it tears.
- An old backup still has a deleted account, see [Backup](backup.md).

**The slips of the open invites (P-249).** After the strip of the last reader, each open invite has a slip in the next slits. A slip is shorter than a
strip. It says "Open invite", its last day, and who made it. It never has the code, because the server has only a hash of it.

| Action | First motion | Words that appear | Second motion | Call |
|---|---|---|---|---|
| Cancel an invite | A press on the slip pulls it out. It unfolds on the opposite page, and a first tear is at its upper edge. | "Cancel this invite, and its code lets nobody in. You can make a new one on your own card." | "Cancel this invite" tears the slip. The slips below move up. | `cancelInvite` |

- "Put back" and Escape put the slip back without a change.
- The slip also tears when somebody used the invite before the second motion, because the server doesn't have it any more.
- The slips of all administrators are there, and each administrator can cancel each of them.
- When the invites don't load, the ledger opens without them, and a line in pencil says so.

### The sealed envelope

| Step | Motion | Words | Call |
|---|---|---|---|
| 1. First motion | A blank sheet slides out of the envelope. Nothing is made yet. | "This link sets a new password for ann. Its holder can then read the books and the private notes of ann. Give it to ann only." When a link is open: "The link from before stops working." | None |
| 2. Second motion: "Write the link" | A pen writes the link on the sheet | "It works one time, until 15:40. This library can't show it again." | `createPasswordLink` |
| 3. "Copy" | The sheet gets the print "Copied". Without access to the clipboard, the text is selected. | "Send it yourself, for example with your own messenger." | None |
| 4. Close: "Seal it", Escape, or a press beside it | The sheet slides back, and the flap closes. The stick melts a drop of wax on it, and the stamp presses the wax. The envelope goes behind the strip of ann. | Below the seal: "until 15:40" | None |
| Cancel later | First motion, "Cancel the link": the envelope comes out from behind the strip. Second motion, "Tear the envelope": it tears through its seal, and both halves fall. | "Tear the envelope, and nobody can set a new password with its link." | `cancelPasswordLink` |
| After 1 hour | The seal breaks on the envelope where it sticks out beside the strip. The flap opens and shows the dark, empty inside, and the envelope goes into its slit. Then a pen line goes through "link until 15:40" on the strip (P-295). Nothing comes in front of the work of the administrator. | On the strip in the hand: "The link for ann is too old now." | `getAccounts` |

- The sheet lies on the page opposite to the strip. In a window without the space for that, it covers the complete strip. So it never cuts a word of the strip in half.
- While the envelope is in the hand, the pointer and the keyboard don't reach the strip or the pages. Only before the second motion of "Cancel later", the strip
  has its two words "Tear the envelope" and "Put back".
- Step 4 with Escape before "Copy" loses the link. So Escape first shows "You didn't copy the link yet", and the second Escape closes. This is the only
  place with two Escapes, because the server can't show the link again.
- When the page is open at the end of the hour, one timer asks the server again (`useOldLinks`). No countdown runs, so the room draws no frames at rest.
  - The clock of the computer can be wrong. So a link is too old only when its time is over **and** the server doesn't have it any more. When the server still has
    it, the ledger asks one more time after 1 minute.
  - A computer that slept has a late timer. So the ledger also looks at the time when the reader comes back to the page.
  - A link that somebody used earlier is gone too, but it isn't too old. The envelope only goes behind its strip then, with a whole seal and without a line of the pen.
  - With calm motion, the same parts run two times as fast. A screen reader hears one sentence. The page without the 3D scene shows the struck time at once.
- When nobody looks, the ledger shows the strip without an envelope at its next opening.
- The clock of the browser can be wrong. The seal is only a picture. The server decides if the link works.
- **The link is a secret.** It is only in the state of the view model while the sheet is open. It isn't in the test hook, the announcements, the
  `aria-label`, the storage of the browser, or an error. The text on the sheet is a normal text that a screen reader can read when the user goes to it.

**The other end of the link** (question 7) is **done**: `/password#code=…` opens the app at the front desk.

1. `passwordLink.ts` reads the code, and removes it from the address bar and from the history of the tab before the page draws anything.
2. The shutter opens at the desk. A blank card stands in the slot: "New password", with one line for the password.
3. A push into the slot sends it (`usePasswordLink`). The reader's card then comes for the sign-in and says that the password is set. The link starts no session.
4. Each link without an effect gets the same words: "This link isn't valid any more. Ask your administrator for a new one." When the first answer got lost, the card
   says that the link perhaps set the password already.
5. Another reader can be signed in in this browser. The card "New password" comes in front, and the other session stays as it is.
6. Escape and "Put this card away" take the card away. A link that nobody used still works after that. After a reload of the page, the reader opens the link again.

### The signal box "Other libraries"

A wooden box with a front of brass, as in a railway station. From the left: the lever, ten lamps in two rows, and the crank. At its lower edge are three slots for
papers.

- The closed ledger lies in front of the box and hides everything below 87 mm. So the box stands on a base of oak, and its brass face is above the ledger. The box
  is 256 mm wide, 214 mm high, and 84 mm deep (`boxPlan.ts`).
- The words on the face are too small to read from the desk. A press on the box brings the desk to the reader until the box fills the window. The words have at least
  12 pixels then, also in a window of 667×375. Escape and a press into the room beside the box bring the desk back.
- The box is four draw calls: the face, the brass that moves, the lenses, and the papers. Its wood and its brass that never move are in the meshes of the ledger's stand.

**The lever** has three positions, engraved on the brass:

| Position | Mode | Words after the first motion |
|---|---|---|
| "None" | `OFF` | "No other library reaches this one. Friendships with other libraries pause, and none ends. Friends inside this library still visit each other." |
| "Listed" | `ALLOWLIST` | "Only the libraries on your list reach this one. Friendships with all others pause." With an empty list: "Your list is empty, so no library reaches this one." |
| "All" | `OPEN` | "The readers of each other library can send friend requests. The libraries on your block list can't." |

1. First motion: a press on a position, or a pull at the lever, opens the brass guard over the lever. A paper slip beside the lever has the words: a tag on the box has no space for them. The lever stands between two positions.
2. Second motion: the lever goes to its new position with a clack, and the guard closes. The call is `setMode`. The lever moves after the answer.
3. Escape: the lever goes back, and the guard closes.

**The lamps.** A lamp is a colored glass lens with an engraved word below it:

| Lamp | Check |
|---|---|
| "Address" | `DNS` |
| "Document" | `DOCUMENT` |
| "Certificate" | `CERTIFICATE` |
| "HTTP/2" | `HTTP2` |
| "Signed call" | `SIGNED_CALL` |
| "Inner doors" | `INTERNAL_PORT_CLOSED` |
| "Callers" | `SOURCE_ADDRESS` |
| "Clock" | `CLOCK` |
| "CAA record" | `CAA_RECORD` |
| "Web app" | `WEB_APP_PRIVATE` |

A flap is a small paper in a window below its lamp. It falls down with the result.

| Outcome | Lens | Second sign, for people who don't see the color |
|---|---|---|
| No test since the page opened | Dark | The empty holder |
| `OK` | Green light | A round flap: "Good" |
| `WARNING` | Yellow light | A flap with one corner: "Look" |
| `FAILED` | Red light | A square flap: "Fault" |
| `NOT_CHECKED` | Dark | A paper flap: "Not seen" |
| `PRIVATE_ADDRESS` | Dark | A paper flap: "Only inside" |
| `UNKNOWN`, or a check that the app doesn't know | Dark | A paper flap: "Update". An unknown check has only a line on the strip. |

**The test:**

1. The reader turns the crank. The flaps fall back, and all lamps go dark.
2. A small brass wheel turns while the server works. It is the only thing that moves. After 10 seconds, a strip comes out of the slot:
   "Up to 30 seconds".
3. With the answer, and after the crank stops, the lamps light up from the left to the right, 120 ms apart. This order is a motion and not a progress, so nothing says "step 3 of 10".
4. The box prints a strip. It has the mode in its first line, and one entry for each lamp that isn't green: the name, what it means, and what to do. The last
   entry has `outsideCommand` with "Copy". The strip comes in front of the reader with a press.

- One test is one motion. It destroys nothing.
- `TOO_MANY_REQUESTS`: the slip says "The box needs a rest. Try again in 10 minutes." The crank turns first, because only the server knows the limit.
- The results stay until the page closes. The server doesn't keep them. After a change of the mode, all lamps go dark, because the old results aren't true any more.
- In the mode `OFF`, the lamp "Document" shows "Not seen" (`MODE_OFF`). The strip says: "Move the lever, then test again."
- In the mode `OFF`, "Signed call" can be green. So the strip always starts with the mode: "The lever is at None. No library reaches this one, also with green lamps."
- The API has 28 reasons and `UNKNOWN`. The table in [Run an instance](run-an-instance.md#6-test-the-connection) has texts for the most common ones. The builder writes the others from the comments of `SelfTestReason`.
- A lamp is a glass that shines (an emissive color). It isn't a light source, because another number of lights compiles all materials again.

**The lists.** The face has three slots at its lower edge. The ends of two papers always hang out of the outer ones. The middle slot is for the printed strip.

| Paper | Content | Actions |
|---|---|---|
| "Block and allow", at the left | Two columns: "Blocked" and "Allowed" | A free line with a pen: `b.example`, or `*.b.example`. A press on a line strikes it out, and the paper closes its place. Calls: `addRule`, `removeRule`. |
| "Known libraries", at the right. Its end says "Known". | One line for each known instance: the domain, "Answers" or "Doesn't answer", the last error with its day, a new lock | "Block" writes the domain into the list "Blocked" |

- A press on the end of a paper brings it in front of the reader, and its slot is empty for this time. "Put back" and Escape bring it back.
- A long list scrolls on its paper.
- A line that the server refuses keeps its text, and the reason stands below it: no domain, the own domain, or two full lists.
- "Known libraries" has this sentence in small print: "On a small instance, this list is a hint for friendships." The list has no time and no number (P-049, P-052).
- The list "Blocked" says what an entry does: "Friendships with a blocked library pause, and none ends." It is reversible, so it takes one motion.
- The list "Allowed" has the note "This list counts only with the lever at Listed."
- Without a domain, no list hangs out of the box. When the cloth comes down, all papers go into the box, and they come out when it is gone.
- The papers are in the draw call of the flaps.

**No domain.** A pin locks the guard of the lever, and a small tag on its ring says "No address yet". A press on the lever or on the crank brings the slip with all words:
"This library has no address of its own, so no other library can reach it. To change that, set FEDERATION_DOMAIN on the server. The guide is Run an instance." The crank
doesn't turn. This is the state of each instance today that stays at home (P-120), so it must look calm and not broken.

**The order for a new domain.** Before the first test, a strip with the words "1 of 4 steps" hangs out of the middle slot. After a test, the steps are at the end of
its strip:

1. "Keep a copy of the key" (`backupConfirmed`)
2. "Test the connection" (a report exists on this page, and no lamp is red)
3. "Move the lever" (the mode isn't `OFF`)
4. "Test again" (a report exists after the change, and no lamp is red)

A step that is done has a tick, and the next open one has a small arrow. The lever also works without the first ticks, because the server allows it.

The page forgets the tests when it closes. So an instance with a copy of its key and an open lever has no steps until a test on this page.

### The key cabinet

A narrow wall cabinet with a glass door, which stands on the desk. It opens when the reader comes near.

**The motions of the keys.** The library makes its keys itself, so a steel key comes out of a slot in the base, behind the sill, and an old one goes down into it. The copy is
outside of the house, so the hand of the keeper brings the brass key from above, and it takes it away there. A key never changes its tag in the view: the old one goes first,
and then the new one comes. The first motion of an action holds the key in front of its hook. The copy and the document move only while the door stands wide open.

**The document.** The hand takes the folded sheet out of the door and up, and the open sheet comes from there.

**The cloth.** The cabinet and the signal box stand too near to each other for two cloths, and both have the same cause. So one cloth covers both. It waits until the door is shut.

| Part | Look | Source |
|---|---|---|
| Hook "In use" | A steel key with a tag: the key ID in groups of four characters | `InstanceKey.id` |
| Hook "Copy" | Without a backup: only the painted outline of a key. With one: a second key of brass on a red cord. | `backupConfirmed` |
| Hook "Next" | Empty and without a label, except during a rotation: a key with the tag "Waits for its document" | `rotationWaits`, `nextKeyId` |
| Folded sheet in the door | The document of this library, with "Copy" | `document` |

| Action | First motion | Words that appear | Second motion | Call |
|---|---|---|---|---|
| Confirm the copy | A press on the outline | "Run backup.sh on the server. Its last line must say that the backup is complete. Without a copy, a broken disk ends all friendships with other libraries." | "I have the copy" hangs the brass key on the hook | `confirmKeyBackup(id)` |
| New key | "Make a new key" takes the key off its hook | "Do this when somebody else can have your key. All friends must load the new key, and the old backup is useless then. Make a new backup after it." | "Make the new key": the old key goes into the slot of the cabinet, and a new one comes out. The hook "Copy" is empty again. | `rotateKey(id)` |
| Finish a rotation that waits | A press on the hook "Next" | "The app can't load your document. Look at it from another network first. When it doesn't have the new key, all contact with other libraries stops." | "The document has the new key" | `finishKeyRotation(nextKeyId)` |

- A key that isn't the current one gives `CONFLICT`. The cabinet loads again and shows the key that is there now. So two tabs make no second key.
- `rotateKey` can fail for several causes with the code `CONFLICT`. `ApiError.reason` tells them apart. See the
  [reasons](architecture.md#reasons-of-a-refusal).
- `ownKeyRejected`: the key in use has a red tag: "All known libraries refuse this key. Maybe it is from an old backup. The guide is Repair the key."
- While a new key waits, the key in use takes no press, because the server makes no second new key.
- No motion destroys the key by itself. The rotation deletes the old key on the server, so it has two motions.

**The letter in the rack** exists already in the view model. Its action opens the front desk, walks to the keeper's side, and opens the cabinet. The letter goes away with its cause.

### The sign "New readers" and the card of the library

| Mode | Words on the sign |
|---|---|
| `OPEN` | "New readers: everybody" |
| `INVITE` | "New readers: with an invite" |
| `CLOSED` | "New readers: nobody now" |

- The sign is a hollow body of wood with three equal sides, and each side has a paper with one mode (P-251). It hangs on a short chain from an arm of brass. The arm stands on
  the desk with a round foot.
- A press on the left or the right half of the sign brings that side to the front, so each of the two other modes is one turn away.
- The first motion turns the sign by a sixth of a circle. It stops with an edge to the reader, with the old mode on one side and the new mode on the other side. A paper slip
  beside the sign says what the new mode does. Nothing is sent.
- The second motion, "Turn the sign", sends the change. The sign turns by another sixth after the server confirms it. "Turn it back" and Escape turn it back.
- When the answer gets lost, the app asks the server for the mode, and the sign shows that mode. It doesn't send the change again.
- For "everybody", the slip says: "Each person who reaches this page can make an account. One source can make 20 accounts each day." (P-065) The number is in `NewReadersState.accountsEachDay`.
- The change has its effect at once. The accounts and the open invites stay. An invite works again when the mode is `INVITE` again and it didn't expire.
- A person without an account sees the mode at the front desk. The blank card "New reader" has a line "Invite" only with the mode `INVITE`. With `CLOSED`, there is no
  blank card, and the reader's card says "No new readers here."
- The invite code stays on the reader's card. An invite works one time, for 7 days.

**The card of the library** leans in a small block of oak behind the sign. The name and the address are large enough to read on the desk. A press brings the card to the reader: up
behind the sign, over its brass arm, and then in front of the signal box and the ledger. It has two words, "Copy" for the own address and "Put back". Escape puts it back too:

| Line | Source |
|---|---|
| Name of the library | `InstanceInfo.name` |
| The end of each address, for example `@books.example.org`. Without a domain, this line, the next one, and "Copy" aren't there. | `FederationSettings.domain` |
| Small print: "Your address: ann@books.example.org", the complete address of the administrator. "Copy" takes it (P-297). | `Account.userName` and the domain |
| Endpoint and its number | `endpoint`, `endpointsVersion` |
| Version of the app | `VITE_APP_VERSION`, as in the drawer. No check for a new version (P-080). |
| Proxy | `proxy`: "All readers behind your proxy share one limit for wrong passwords. Set GATEWAY_TRUSTED_PROXIES." or "Your proxy doesn't name its callers." |

### When something fails

| Case | What the reader sees |
|---|---|
| `getAccounts` of the accounts fails | The ledger stays closed. A paper on it: "The ledger doesn't open at the moment. Try again later." |
| `federation` isn't available (503) | The signal box and the cabinet are covered with a cloth. A paper is pinned on it: "The contact service doesn't answer." From near, a slip has "Try again", and the cloth goes up with the first answer. The ledger works, without the tick boxes. |
| 403 `FORBIDDEN` for any call | The role changed. The keeper's side drops its data, and the desk slides back. The key is gone. |
| 401, the end of the session | The same way back, then the front desk for the sign-in, as today |
| A sign-out | The key and the keeper's side are gone before the blank card comes. The next reader of this computer sees an empty desk. |

### Night, keyboard, and mirror

**Night** (P-104, P-105): the lamp of the desk lights the keeper's side too. The wood and the brass sink to the level of the room. Each paper that is in front of the reader has a
contrast of at least 4.5. The engraved words on the brass use the ink of the plate in the drawer. The ten lamps are a little brighter than the brass, and they light nothing around them.

| Object | Keyboard | DOM mirror |
|---|---|---|
| Brass key | Enter | Button "Keeper's side. No copy of the key." |
| Keeper's side | Tab goes through the objects. Escape goes back to the card. | A group "Keeper's side" |
| Ledger | Enter opens it. The arrow keys go through the strips, and a letter jumps. | A list "Readers, 14". Each strip is a button: "ann, Ann Lee, since 3 May 2026, off, password link until 15:40". |
| Strip | Enter for each word. The name of the button starts with the word: "Delete: all books of ann are gone for good". | A group with the buttons. After the first motion, the text is announced, and the focus goes to the second button. |
| Lever | A slider with three values. An arrow key moves it to "between", and Enter confirms. | `role="slider"`, "None", then "Listed, not confirmed yet. Enter confirms." |
| Crank | Enter | Button "Test the connection", and a status: "9 good, 1 to look at" |
| Signal box | Enter comes near, and Escape goes back. | Button "Signal box “Other libraries”", then a group "Other libraries" |
| Lamps | Not in the tab order | A list: "Certificate: Good" |
| Key cabinet | Enter on each hook | Buttons with the state and the key ID |
| Card of the library | Enter takes it, and Escape puts it back. | Button "Take the card of the library “Home”", then a group with the lines and two buttons |
| Sign | Enter on one half, then Enter on "Turn the sign". Escape turns it back. | Two buttons: "New readers: with an invite. Turn the sign to “New readers: nobody now”". The slip is a group with its words and two buttons. |

- A held key counts one time. Delete does nothing on a strip: no key starts a deletion by accident.
- Without WebGL, the papers and lists of the mirror are the page, as at the front desk today.
- With reduced motion, the walk is a fade at the same place, and the two motions stay two steps.

## 6. The structure of the code, for the security review

**The rule:** the room shows what the API allows. No check in the client protects anything. When the complete code of the keeper's side runs for another reader, they see
empty objects and the answer 403.

```
shared/client/.../client/admin/          the only package with administration code
  AdministrationStore.kt                 the last answers of the two APIs; empty without the role
  AdministrationViewModel.kt             the base of the view models; forgets its state with the store
  AdministrationProblem.kt               the code and the reason of an error; an unknown result
  TwoSteps.kt                            the two motions of each action that needs them
  BrassKeyViewModel.kt                   the tag of the brass key
  ReadersViewModel.kt                    the ledger
  PasswordLinkViewModel.kt               the envelope; the only file that holds a link
  SignalBoxViewModel.kt                  the mode, the lists, the self-test
  SelfTestLamps.kt                       the light of each lamp
  KeyCabinetViewModel.kt                 the key
  NewReadersViewModel.kt                 the sign "New readers" and the card of the library
shared/client/.../js/admin/              the exports of the view models, without logic
web/src/world/keeper/                    the only folder with objects of the administration
  index.ts                               the only import from outside; loads the rest for an administrator
  useKeeper.tsx                          the role, the facts for the tag, the keys of the keyboard
  keeperRoom.ts                          all that loads with `import()`
  KeeperSide.ts, BrassKey.ts, KeyBoard.ts, Ledger.ts, Envelope.ts, SignalBox.ts, KeyCabinet.ts, NewReadersSign.ts
  papers/                                the words
  words.ts                               all texts of the keeper's side in one place
```

- **Small files.** One file for one object, at most about 250 lines. The two-motion step is one shared part, `TwoSteps` in `shared/client`, with its own test. No object builds its own.
- **One way in.** ESLint allows the import of `world/keeper` only in `World.tsx`, and the import of the admin view models only in `world/keeper`.
- **Loaded for an administrator only.** `index.ts` loads the folder with `import()` when the role is `ADMINISTRATOR`. This is for the size of the page and for the review. It isn't a protection:
  each person can load the file.
- **One store.** `LettersViewModel` reads the settings from `AdministrationStore` too. So a confirmed backup removes the letter at once.
- **No optimistic change.** Each view model shows an answer of the server and never a guess.
- **Secrets.** `PasswordLinkViewModel` clears the link when the sheet closes, at a sign-out, and at a change of the reader.

**Where each check is:**

| Check | Place on the server | Test that exists |
|---|---|---|
| Session and role, for accounts | `withAdministrator` in the gateway, and `requireAdministrator` in `library` in the transaction of the change | `AccountAdminRoutesTest`, `AdministrationTest` |
| Session and role, for the contact with other instances | Only `withAdministrator` in the gateway. `federation` doesn't know the roles. | `FederationAdminRoutesTest` |
| A request of another site | The gateway | `BrowserProtectionTest` |
| Not the own account | `Administration.change` | `AdministrationTest` |
| No link for an account that is off | `createPasswordLink` | `AdministrationTest` |
| Only an account that is off can be deleted (question 3) | `Administration.delete`, in the transaction of the deletion | `AdministrationTest`, `AccountAdminApiSuite` |
| Who can change the registration mode | `withAdministrator` in the gateway, and `requireAdministrator` in `library` in the transaction of the change | `RegistrationAdminRoutesTest`, `AdministrationTest`, `AccountAdminApiSuite` |
| Who can register | `Accounts`, with the mode from the database in the transaction of the registration | `AdministrationTest`, `AccountServiceTest` |
| Current key for each action on the key | `federation` | `InstanceKeyTest` |
| Limits of the self-test, and its fixed target | `federation` | `SelfTestTest` |

**What another reader can learn, and what is acceptable:**

| Thing | Acceptable? |
|---|---|
| The texts and the shapes of the keeper's side are in the files of the web app | Yes. The project is public, so they are no secret. |
| The routes `/admin/…` exist, and they answer 403 | Yes. The answer is the same for each route and each body. |
| The registration mode | Yes. `GET /instance` returns it to everybody, because the card needs it. |
| The role of another account, the list of accounts, a domain in a list, the state of the key | **No.** No answer to another reader has them today. This stays so. |
| An element, a label, or an announcement of the keeper's side in the page of another reader | **No.** A browser test checks it. |
| Data of the keeper's side after a sign-out on the same computer | **No.** The store is empty before the card for the next reader comes. |

**Review of step 1.** Read the files in this order. Each one has its invariant in its doc comment.

| # | File | Invariant | Test |
|---|---|---|---|
| 1 | `library/account/Administration.kt` | `administer` checks the role in the transaction of each change. `delete` refuses an account that is on. | `AdministrationTest` |
| 2 | `library/account/Registration.kt`, then `createAccount` in `Accounts.kt` | The database has the only value of the mode. The variable sets only the first one. A registration and a change of the mode never run at the same time. | `AdministrationTest` |
| 3 | `gateway/admin/RegistrationAdminRoutes.kt` | The route is inside `withAdministrator`, and another account gets the same 403 as for each other route. | `RegistrationAdminRoutesTest` |
| 4 | `common/RefusalReason.kt` | A reason is one of a fixed list, so no text of a service or of another instance goes to the browser through it. | `InstanceKeyTest`, `FederationAdminRoutesTest` |
| 5 | `client/admin/AdministrationStore.kt`, and `setState` in `client/session/SessionStore.kt` | No call without the role. Empty before the next reader is on the screen. A late answer goes to nobody. | `AdministrationStoreTest` |
| 6 | `client/admin/AdministrationViewModel.kt`, `TwoSteps.kt` | A view model forgets its state with the store. A second motion without a first one does nothing, and a double one counts one time. | `TwoStepsTest`, `AdministrationStoreTest` |
| 7 | `client/admin/PasswordLinkViewModel.kt` | It is the only file that holds a link. The link goes away with the sheet, the session, and the reader. | `PasswordLinkViewModelTest` |
| 8 | `client/admin/ReadersViewModel.kt` | The own account has no action. Only an account that is off has "Delete". | `ReadersViewModelTest` |
| 9 | `client/admin/SelfTestLamps.kt`, `SignalBoxViewModel.kt` | A check that didn't run is never good. After a change of the mode, all lamps are dark. | `SignalBoxViewModelTest` |
| 10 | `KeyCabinetViewModel.kt`, `NewReadersViewModel.kt`, `BrassKeyViewModel.kt` | Each action names the key or the mode that the administrator saw. | The test of each one |
| 11 | `client/js/admin/` | Only names and numbers. No rule. | – |

**Order for the next reviews.** After step 3 (accounts) and step 4 (links), and again after step 6 (keys). For each part, the review reads one view model, one object, and the rows above.

## 7. Build steps

Each step is for one agent. "Size" compares the steps with each other: S, M, or L.

| Step | Content | API and server | Tests | After | Size |
|---|---|---|---|---|---|
| 1. View models. **Done**, see [Review of step 1](#6-the-structure-of-the-code-for-the-security-review). | `AdministrationStore` and the view models with their exports. The options of the demo address: a domain, 1, 12, and 200 readers, each outcome of the self-test. The rule of question 3. | `DELETE /admin/accounts/{id}` refuses an active account. The rotation gets reason codes. | `commonTest` for each action, each error, an unknown result, a change of the role, a sign-out with an open link. The conformance suites of the two gateways. | – | M |
| 2. The way in. **Done.** | The brass key with its board, the walk along the desk, the stops in narrow windows, the lint rule. The facts for the tag are in `BrassKeyViewModel`. | None | Another reader: no element, no mesh, no request to `/admin`. The end of the session at the keeper's side. Collisions, both lamp states, zero frames at rest, the budgets of a frame. | – (parallel with 1) | L |
| 3. The ledger | The strips, off and on, other libraries, delete | `getAccounts`, `setState`, `setAccountEnabled`, `delete` | 1, 20, and 200 readers. A double click deletes nothing. The own strip has no action. Two tabs. | 1, 2 | L |
| 4. The envelope and the card "New password". Both are **done**, without the corner behind the strip and the end of the hour. | Both ends of the link | `createPasswordLink`, `cancelPasswordLink`, `usePasswordLink` | The link is in no hook, announcement, storage, or address bar. The end of the hour with the clock of the test. The user story in `web/e2e`: the administrator makes a link, and the reader uses it. | 3 | M |
| 5. The signal box | The lever, the lamps, the test, the strip with the reasons, the two rolls, the card with the four lines | `setMode`, `addRule`, `removeRule`, `runSelfTest` | Each outcome and each reason has a text. `NOT_CHECKED` is never green. No domain. `federation` isn't available. | 1, 2. Parallel with 3. | L |
| 6. The key cabinet. **Done.** | The hooks, the document, the letter that leads here | `confirmKeyBackup`, `rotateKey`, `finishKeyRotation` | `CONFLICT` in two tabs. A rotation that waits. The letter goes away with its cause. | 1, 2. Parallel with 3 to 5. The letter needs step 3 of [Friends in the room](friends-room.md#6-build-steps). | M |
| 7. The sign and the card of the library. **Done.** | The sign on its arm with its two motions, and the card behind it. | `PUT /admin/registration`, with `NewReadersViewModel`. The mode is in the database of `library`, and `REGISTRATION_MODE` sets only the first value. | Each mode. The words of "Everybody". Two tabs. `federation` isn't available: the card has only the name. | 2 | M |

- Steps 1 and 2 start at the same time. After them, 3, 5, 6, and 7 are independent, because each one has its own files.
- After step 4, an instance at home has all that it needs (P-120): it has no domain, so steps 5 and 6 show only their locked state.
- Until its step, an object isn't on the board. An object without a function is worse than an empty place, so the desk is empty there after step 2, except for the key board.
- The guides `run-an-instance.md` and `backup.md` have `curl` commands for the mode, the self-test, and the backup. Steps 5 and 6 replace them in the same commit.

## 8. What is missing

| Missing | Needed for | Detail |
|---|---|---|
| A second administrator | Question 6 | Only the first registration gives the role. The text "Another administrator can change it" describes a case that can't happen. |
| The own password again before a dangerous call | Question 4 | A field in three requests, with the limit of attempts of the change of a password |
| The time of the last self-test | Not needed | The lamps are dark after each load of the page. |

## 9. Risks

| Risk | What the design does |
|---|---|
| **An administrator deletes the wrong reader** | The account must be off first. The name is in the words and on the button. Two motions. The first motion moves the strip away from the list, so the words of the second motion are never above another strip. |
| **A person at an open browser of the administrator** | Question 4. Until then, the rule for each shared computer: take the card out of the desk. |
| **A password link in wrong hands** | One time, 1 hour, "off" cancels it, and the user gets a letter that nobody can hide completely. The words on the sheet say who may have it. |
| **Green lamps with a closed instance** | The strip starts with the mode. After a change of the mode, all lamps are dark. |
| **The administrator confirms a backup that doesn't exist** | The app can't check it. The words name the script and its last line. |
| **The desk needs more draw calls and textures** | The room has at most 195 draw calls and 40 textures. The objects of the keeper's side use the materials of the desk, and one shared sheet for all engraved words. They exist only after the first walk. Step 2 measures it. |
| **The walk along the desk looks wrong, because the room hardly moves** | Build it first in step 2 and show it to the stakeholder before the objects are ready |
| **The room has five new objects for one person** | Steps 2 to 4 give the most value. Steps 5 to 7 can wait until an instance has a domain. |
