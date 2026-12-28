# The light table for posters

Status: the stakeholder chose concept A (P-258 to P-261). The upload, the storage of the parts, and the table for a browser without WebGL are built. The table in the room isn't there yet. A reader gives a film or a series a picture of their own and chooses which part of it shows.

- Sections 1 and 2 are for the stakeholder, with the [answers](#8-answers-of-the-stakeholder).
- Sections 3 to 7 are for the builders.

All sizes are millimeters of the room. X goes to the right, Y goes up, and Z comes to the reader.

## 1. What is decided, and what changed since then

The light table was drawn in the third round of the media rooms, and the stakeholder approved it ("Lgtm!", P-151). [Media rooms](media-rooms.md#the-light-table) has its
form, its motions, and its keys: a cream table with lit glass, a brass window, smoked film over the rest of the picture, and one orange grip. The item beside it shows
the result at once.

Two later decisions took away its purpose and its place:

| Then | Now | What it means |
|---|---|---|
| The window chose the strip of the poster on the band of a can | P-186: the band has no strip | The window now chooses the picture on the lid and on the front of a travel case |
| The table lay in the right half of the cabinet, behind a sliding door | P-228, P-233: this half is the counter of the lift | The table comes up through this lift (P-258) |
| The switch said "Standing" or "Lying" | Nothing shows a different part when an item lies | For a series, the switch says "Poster" or "Front" (P-259) |

Two more facts from the code:

- **The poster on a lid isn't round.** It is a paper label of 84 × 126 on the round lid, with the proportions 2:3. A picture with these proportions fills it completely, so
  only another size of the window changes something there. So the reader can make the window smaller, down to a third (P-260).
- **A large photo from a phone was refused.** The server takes at most 2 MiB. Now the browser makes a picture smaller before it sends it, see [the upload](#5-security-of-the-upload).

## 2. What the reader sees and does

### Three concepts

| | A. The drawn table, on the lift | B. A folding table in the drawer | C. A lantern at the lid |
|---|---|---|---|
| Idea | The approved table comes up through the lift for new things | A small lit glass folds up out of the orange drawer | There is no table: a slide lantern throws the picture onto the lid |
| What moves | The brass window, over a picture that lies still | The picture, behind a window that stands still | The light, over a label that stands still |
| What is cut off | Dark, below smoked film | Dark, below smoked film | Dim, on the metal around the label |
| Size of the part | The ivory ball at the corner of the window | The wheel at the side | The orange ring of the lens |
| Where the result shows | On the lid beside the table | On the lid beside the table | On the lid itself, at its real place |
| Keeps P-151 | Yes, except for the place | The idea, not the form | No |
| Waits for | The lift of the film room | Nothing | Nothing |

**The stakeholder chose A** (P-258). It is the approved table, it shows the whole picture at a large size, and the lift gives it a way in that already exists. B and C stay here
only as the reason.

### The way of concept A

1. The can is open. The reader presses the poster on the lid, or "Move the picture" on the card.
2. The card goes back onto the reel, and the can moves aside. The lid stays.
3. The crank turns, the flaps of the lift open, and the table comes up on its long side.
4. It comes to the reader and makes a quarter turn, until it stands upright beside the lid. The flaps shut.
5. The lamp of the table goes on. The picture slides in through the slot at the left side.
6. The bars and the window go to the part that shows now.
7. The reader pulls the window. The lid shows the new part at once.
8. A press beside the table, or Enter, keeps the part. The lamp goes off, the picture slides out, and the table goes back the same way. The card comes back.

### Each case

| Case | What happens |
|---|---|
| Another picture | A press on "Another picture" on the paper tag opens the file chooser of the device. A file can also be dropped on the glass. The old picture slides out of the slot, and the new one slides in. |
| The picture is too large | The browser makes it smaller before it sends it. The reader sees nothing of this. |
| The file isn't a picture | The slot pushes the paper out again, with one sentence on it. The old picture stays. |
| The server is slow | The new picture lies on the glass at once, and the reader can already move the window. The lid keeps its old picture until the server has the new one. |
| "As it was" | The window goes back to the part that the library chose, and the reader sees it go. |
| No picture yet | The glass is empty and lit. The slot has a paper tab "Add a picture". |
| A series | A switch on the table says "Poster" or "Front" (P-259), see [the front of a standing case](#the-front-of-a-standing-case) |
| A record that the reader can't correct | The part can move, and "Another picture" isn't on the tag. Today, each film and each series is a record by hand of its reader. |
| A new film on its index card | "Glue a picture" on the card stays as it is. The part is chosen later, at the open can. A new picture for a film that the reader already has goes in at the table or on the index card (P-261). |
| A phone | The table is above, and the lid is below it. A finger pulls the window, and two fingers change its size. |
| Keyboard | Arrow keys: 1%. Shift and an arrow key: 10%. Plus and minus: the size. Home: "As it was". Enter: keep. Escape: leave without a change. A screen reader says the place. |
| A browser without WebGL | The same picture, window, and words on a plain page. The window is a control with the same keys. |
| Calm motion | The table is there at once |
| Night | The lit glass is a bright surface, as the paper of the strip. It throws no light into the room. |
| A friend's room | No table. A friend sees the part that the owner chose, as the contract between instances already says. |

## 3. Geometry

| Size | A | B | C |
|---|---|---|---|
| The thing | 200 × 260 × 35, handle 14 | Glass 96 × 144, frame 104 × 154 × 12 | 120 × 70 × 60 with its lens, chimney folded |
| Its place at rest | Below the floor, in the shaft of the lift | In the orange drawer (107 × 46 at its front) | In the orange drawer |
| Its way in | On its long side: 260 wide in the opening of 412 × 192. It is 214 high with its handle, and the platform goes 220 down. So 6 are free. | The drawer must come out about 150. `OPEN_MM` is 86 for all drawers today. | The same as B |
| Largest picture on the glass | 126 × 186 | 96 × 144 | The lid: a circle of 162 |

For A, check in the lift's code before the build:

- The groove in the felt is made for a can. The table needs two feet that stand in it, or a flat edge over it.
- P-233 says that only new things use the lift. The table is a second use, and P-258 permits it.
- The table and a new can can't use the lift at the same time. The table waits until the platform is free, as other things do.

## 4. The part as numbers

**Built:** the storage, the way to the friends, the export, and the function for the rectangle. Nothing shows a part yet.

An item has up to four parts of its picture: `standing_crop` and `lying_crop` for the spine, `poster_crop` for the lid of a can, and `front_crop` for
[the front of a standing case](#the-front-of-a-standing-case). Each of the first three has `left`, `top`, and `height` in
1/10,000 of the picture.

| Rule | Why |
|---|---|
| The parts have the key of their picture (`crops_cover_key`) | The picture is in the catalog service, and the parts are in the library service. Two calls can't be one step. With the key, an old part never applies to a new picture. |
| Friends get a part only while the record has the picture with this key. They never get the key. | The key is a hash of the picture, so it stays on the instance |
| `poster_crop` is only for a film and a series | Only they have a lid. Books get no table now (P-272). |
| `standing_crop` and `lying_crop` stay | The spine of a game shows a part of its cover (P-141). P-186 removed the strip only from the band of a film can. |

**The least size** (P-260). The part of the poster has at least a third of the picture's height, so `height` is at least 3,333. The server refuses a smaller one. The parts for a
spine have no such limit, because the spine of a lying game is much lower than a third of its cover.
### The front of a standing case

The front of a case has four shapes (`pictureOf` in `travelCaseForm.ts`), and it changes when a season comes or when the case folds:

| Case | Picture on its front |
|---|---|
| Folded, for more than 5 cans | 44 × 66, the complete poster of 2:3. It uses the part of the poster, as a lid does. |
| Less than 75 wide | The width × 22 |
| 75 to 170 wide | The width × 60 |
| Wider | 44% of the width × 156 |

A stored part has no width: the shape of the place decides it. If the part is wider than the picture, it gets lower around the same middle. `CoverCrop.partFor` in `shared/domain`
calculates this for the room, the page without WebGL, and the tests.

One rectangle doesn't fit these shapes: their proportions go from about 0.5 to 3.4. So the part for the front has other numbers than the one for the poster:

`CoverCrops.frontOn` and `FrontCrop.partFor` in `shared/domain` have the rules of this section.

| Number | Meaning |
|---|---|
| `middle_x`, `middle_y` | The middle of the part, in 1/10,000 of the width and of the height of the picture |
| `size` | The part of the largest rectangle with these proportions that fits into the picture, from 3,333 to 10,000 |

If the rectangle would leave the picture, it moves back inside. What the front of a standing case shows:

| The reader chose | The front shows |
|---|---|
| Nothing | The part of today (P-252) |
| Only a part for the poster | The part follows it: the largest rectangle around the middle of the chosen part (P-259) |
| A part for the front | That part. A later change of the poster doesn't move it. |

A folded case never uses the part for the front: it shows the poster.

Without a stored part, everything looks as today: the middle of the picture on a lid, and the part from 30% on the front of a standing case. Only a folded case shows the
complete poster (P-252).

## 5. Security of the upload

The checks on the server are strong today: the type from the bytes, at most 2 MiB, 40 megapixels, 100 JPEG scans, no animation, and a new JPEG without metadata.
These points come in addition. They are built, because no answer to a question changes them:

| Point | Change |
|---|---|
| `POST /covers` had no limit for each account (D-M5A-1). With the table, a reader can change a picture as often as they like, and each one stays on the disk. | Built: 60 uploads at once and 2 in a second, and 500 new covers in 24 hours |
| A photo from a phone has its place and its time in its metadata. The server removes them, but they are on the way to it. | Built: the browser draws the picture again before it sends it, with at most 2,000 pixels on the longer side, as JPEG. A browser that can't do this sends the file as it is. |
| A replaced picture stayed on the server | Built: it goes one day after the reader stopped to use it, see [Architecture](architecture.md#when-an-uploaded-picture-goes) |

Each point is a commit of its own, with tests whose names say the rule.

## 6. Costs against the limits

Measured on 2026-12-28 in Firefox with 2,000 items, before the lift, the reading wheel, and the television are in the film room. Each number is the highest one of a frame.
The costs of the table are estimates.

| Budget | Limit | The can opens | Highest with an open can | The table adds | Free after it |
|---|---|---|---|---|---|
| Draw calls | 215 | 173 | 188, while a line is written | About 15 with A, 10 with B, 6 with C | 27 with A at the opening |
| Triangles | 800,000 | 746,323 | 782,353, while a line is written | Less than 5,000 | About 48,000 at the opening |
| Textures | 48 | 47 | 48 | 0, see below | 0 |
| Shaders | 40 | 40 | 40 | 0: the glass is a bright material that the room has | 0 |

- **At rest, the table costs nothing.** The room builds it when it is used, and takes it apart after its way back.
- **Textures are the tight limit, and it stays at 48.** The table brings no texture of its own, see [the shared texture](#the-shared-texture).
- The card is on the reel while the table is there, so the highest frames of the card and of the table never come together.
- The lift, the reading wheel, and the television use draw calls, triangles, and maybe textures too. Measure again when all three are on main, before step 4.

### The shared texture

The glass and the lid show the same picture, so they use one texture: **the poster in the hand**, `CoverPicture.texture` of `HandCan` (the uniform `materials.poster`).
The room has it already while a can is open.

| | Today | With the table |
|---|---|---|
| What the texture has | The picture, cut to the label of 2:3 | The whole picture, in its own proportions |
| What the lid reads | All of it | The chosen part: four numbers in `coverRect`, which `Single.setPicture` sets |
| What the glass reads | | All of it |
| What a move of the window sends | A new drawing of the picture | Four numbers, and no pixels |

- An open can has the whole picture in its texture from its start. So nothing is drawn again when the table comes.
- A small part needs more pixels: a third of the medium image (768 pixels) is only 256 pixels on the lid. The table loads the large image (at most 2,000 pixels) when it
  comes, and draws it into the same texture one time. Measure the bytes of this frame.
- **Words, tag, and switch** are text of the page over the scene, as on the other papers.
- **The smoked film, the bars, and the balls** are plain colors.

Two places need work, because they don't read this texture today:

| Place | Today | Plan |
|---|---|---|
| The sticker of a season | `drawSeasonSticker` draws it into the poster in the hand, so it would lie on the glass too | The table shows the poster of the series. While it is there, the texture has no sticker. Find in step 5 how the sticker stays on the lid. |
| The front of a travel case | It reads its cell in the sheet of all covers (`CoverShelf`) | It reads the poster in the hand while the table is there. After that, its cell gets the new part one time. |

If one of them can't share the texture, the table frees another one first, and the limit doesn't change. The candidates are the picture of the strip of
a series (`StripPicture`) and the print of the leader (`LeaderPicture`). Step 4 must check that the reader doesn't see the one that goes.

## 7. Steps

Each step lands by itself. Steps 1 and 2 are the same for each concept.

1. **The upload.** The limits for each account, and the smaller picture in the browser.
   Tests: the module tests of `gateway` and `catalog`, `:services:common:test`, and the client suites.
2. **The part.** Built: the storage with the key of the picture, the friends' contract, the export, and the function for the rectangle. Open: the lid, the side and the front of a case, the cans
   of the seasons, and the page without WebGL show the stored part.
   Tests of the open part: `filmCard`, `series`, and `objects` in three engines.
3. **The table without WebGL.** Built: the page with the picture, the window, the words, and the keys. It has the complete function, so it isn't an interim state.
   - `LightTableViewModel` in `shared/client` has all rules: the window that stays in the picture, the least size, the front that follows the poster, the upload, and the save. The table in the room uses it too.
   - `web/src/world/films/LightTable.tsx` is the page. It has the place of the card while it is open. A browser loads it only with the first press on the word, see `filmScript.ts`. `lightWindow.ts` changes keys, a pull, and two fingers into a place of the window.
   - The word "Move the picture" is on the page of a film and on the card of a series. Without a picture, the word is "Add a picture".
   - Nothing changes in the library before "Keep it". A new picture that the reader doesn't keep has no owner, and the server deletes it after a day.
   Tests: keyboard, screen reader texts, a phone, a file that isn't a picture, a server that fails.
4. **The table and its way in and out.** With A, after the lift of the film room is on main.
   Tests: `collisions` at many places along the way, the budgets, `headless/stress.test.ts`, and the element `films-light-table` in the catalog with each state and motion.
5. **The picture and the window.** The slot, the window, its size, and the lid that follows.
   Tests: pointer, finger, and keys in three engines, a phone, and night.

Documents that change: `docs/media-rooms.md` (the light table), `docs/media-model.md` (the parts), `docs/media-facts.md` (MF11 and MF27), `docs/architecture.md`, and a page of the site.

## 8. Answers of the stakeholder

| Question | Answer |
|---|---|
| Which concept? | A: the approved table comes up through the lift of the film room (P-258). Not B, a folding table in the drawer, and not C, a lantern. |
| How many parts does a series have? | Two. A switch says "Poster" or "Front". The front follows the poster until the reader moves it (P-259). Without a chosen part, a standing case keeps the part of today (P-252). |
| Can the part get smaller? | Yes, down to a third of the picture, with a second grip (P-260) |
| Where does a reader change the picture of a film that they already have? | At the table and on the index card (P-261) |
| Do books get the table too? | Not now. The cover of a book keeps showing the middle of its picture (P-272). |
| What does a reader see when the server refuses a picture? | One sentence for each reason, at the table and on each index card (P-273) |

## 9. Risks, and what this plan couldn't find out

| Point | What to do |
|---|---|
| The sketches are drawings, not the room. They show a flat table, no real light, and no television on the cabinet. The frames with the lift leave out the open can. | Pictures of the real table go to the stakeholder before step 5 |
| The film room has 48 of 48 textures in some states of the open can (D-F7-1) | The glass and the lid share [one texture](#the-shared-texture). Step 4 starts with it. |
| The large image is drawn one time when the table comes | Measure the bytes. The opening of a can already sends 2.6 MB of textures in one frame. |
| The poster on a board comes from the shared picture of all covers, which has the middle part of 2:3 | Step 2 draws the stored part into it. A can on a board changes only when nobody looks at it or when the reader puts it back (P-119). |
| HEIC photos | Not tested. The file chooser asks only for JPEG, PNG, and WebP. Test on a real phone in step 3. |
