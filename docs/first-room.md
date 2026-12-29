# The first room, and the order of the rooms

Status: all steps of [section 4](#4-steps) are built. The design follows P-143, P-151, and P-163: the library asks
which room to create first, a small figure stands for each room, and the figures on the front desk have the order of the rooms. P-254, P-256, P-257, P-274 to P-280, P-285, P-287, P-292, P-293, and P-299 decide how it looks and what it does.

- Section 1 is for the stakeholder.
- Sections 2 to 4 are for the builders.

All sizes are millimeters of the front desk. X = 0 is the card slot, and a larger X is more to the right.

## 1. What is decided

| Decision | What it says |
|---|---|
| P-254 | The figures are 138 mm wide. They stand at a place of their own at the right of the front desk, and they stand out from what is behind them. |
| P-256 | While the reader has no room, the room behind the desk is dark. After the choice, the shutter of the chosen room comes down, the room gets ready, and the shutter goes up. |
| P-257 | After a second room opens, the reader is still at the desk. The way sign comes down on its wires, and its lamp goes on when the room is ready. |
| P-274 | The figures stand free on high dark bases, with a lamp near them. |
| P-275 | The room behind the desk gets darker in the same way in every view at the desk. |
| P-276 | A small green sign "Rooms" with an arrow leads to the figures. It stands at the right of the reader's card, and on a phone above the card. |
| P-277 | There is no case. For the first choice, the figures on their bases come along the desk to the middle, and then they go back to their place at the right. |
| P-278 | At night, the room behind the desk doesn't get darker. The darker room of P-275 is for the day. |
| P-279 | The question of the first choice stands on a strip of paper that leans at the two bases. It comes and goes with the figures. |
| P-280 | A phone shows one large figure at a time. A swipe or the arrow keys go to the next one, also for the first choice. |
| P-285 | A second room or a new order changes the wall behind the desk. The shutter of the room comes down behind the desk and the figures, the wall changes behind it, and the shutter goes up. Then the way sign comes down. |
| P-287 | A press on the figure of an own room brings it to the middle of the view, and nothing more. A drag on a figure changes the order of the rooms. |
| P-292 | After the first choice, the figures go home, the desk goes down, and the reader stands in the chosen room. |
| P-293 | During the question, the reader can choose a room or sign out with the card. All other things of the desk stay shut. The question comes again at the next sign-in. |
| P-294 | A room can also open while the reader is in the library, for example on another device. The shutter of the room comes down there too, and the wall changes behind it. |

### The way out during the question (P-293)

- **In the room:** only the upper edge of the reader's card stands out of the slot, below the question, with the words "Sign out". The reader pulls the card out or presses its edge. The figures then go out of
  the view, and the card for the next sign-in comes up.
- **With the keyboard, with a screen reader, and without WebGL:** a button "Sign out" after the buttons of the two rooms. It comes from the same list as the buttons of the rooms, `describeRooms`, so
  the three ways can't have different rules.
- **When the server refuses:** the card goes back into the slot, and a slip of paper at the desk says why.
- **Rejected:** a whole card in the slot. The card is 200 wide and stands in front of the strip, so it would hide the question and a half of each figure.

### One figure at a time on a phone (P-280)

- **How the reader learns that there is a second figure:** the edge of its base is always in the view, and the strip of the question names both rooms: "Books or films: which room do you want to open first?"
- **With a finger:** a swipe along the desk goes to the next figure. A press on the edge of the second base goes there too.
- **With the keyboard:** each figure is a button. The arrow keys and Tab go from one to the next, and the desk moves until the figure with the focus is in the view.
- **With a screen reader:** the question names a group with one button for each room. Both buttons are always there, also the one of the figure outside the view.

### Each case

| Case | What the reader sees |
|---|---|
| The reader has only one room | Its figure, and the figure of the other room with a paper tag "Not open yet". No way sign on the wall, no column, and no other room. |
| The instance has only one room | No question, no figure, and no sign "Rooms". The app opens this room at the first sign-in. |
| Both rooms are open | Two figures without a tag |
| The games | Nothing shows them (P-231), also when the instance has them. |
| The server doesn't answer | The figure goes back to its place, and a slip of paper says why. |
| The reader leaves or signs out before the choice | No room opens. The question comes again at the next sign-in. |
| Another device opened a room | The tag is gone the next time that the reader comes to the figures. |
| Friends | A friend sees a new room at once, but nothing before the reader confirmed the card "What friends see" (P-163, P-170). This is so on the server today. |
| Without WebGL, and with the keyboard | The same question as a list with one button for each room, and a button after each open room that moves it to the left or to the right |
| Calm motion | The figures are at their places at once, also after a new order, and a slip "Not open yet" is gone at once. The shutter doesn't move: it fades in and out at its place in 0.16 seconds each. The wall still changes only while the shutter hides it completely (P-311). |

An opened room stays open. The server has no call that removes a room.

## 2. What is there, and what is missing

| Part | There | Missing |
|---|---|---|
| Server | The list of rooms of each account and their order, the calls that open a room and set the order, only for the reader of the session. Friends get the shared rooms in the owner's order. | Nothing. `LIBRARY_OPEN_WINGS` is `books,video` by default, so an account can open the room of the films. |
| Model | `WingsViewModel` opens and orders rooms. New: `order` shows a new order at once, and a room that the reader opens loads its library. | Nothing. `SessionStore.accessTo` opens a room without a question only when it is the only one of the instance that has a room in the app. |
| Web app | `useRooms` follows the rooms of the account, and signs hang only where a neighbor is | Nothing. A phone has no gesture for the order (P-299). |

**Done:** a way sign hangs on two brass wires, which go up out of the view. Each wire ends in a ring around a pin at the end of the sign. To show its reason, the sign comes near with its wires and turns on the two pins, so it never leaves them. When the rooms change while the reader is there, the old sign goes away behind the shutter of the room, and `Engine.setRow` lets the new one come down when the shutter is up again. At the start and in a prepared room, the signs hang at their places at once. Rejected: the picture rail holds the sign (the film room has none there), hooks on the wall (a reader with one room would see them empty), and a bracket from behind the column (it is outside most windows).

## 3. For the builders

- **The dark room (P-275) is built, and it is one thing for all views at the desk.** The shade behind an open book, `Engine.veil`, now also gets dark with
  `CameraRig.deskShare`. This value has the motion of the camera that brings the desk up. So nothing starts at once, and a reader who turns around gets the light back from there.
  - The shade stands behind the desk, so it changes no pixel of the desk or of the things on it. They need no mark for it. `uOwnLight` stays necessary for the night.
  - The lamp and the light of the environment stay as they are, so brass keeps its reflections.
  - The strength is the design token `light.desk-dim`, multiplied by the light of day: 1 - `LampObject.night`. So there is no shade at night. When the lamp of the room goes on or off while the reader is
    at the desk, the shade comes or goes with this light, and nothing jumps.
  - Don't make the room dark a second time in a view at the desk.
- **Places:** the figures' place is X = 760, and the keeper's side is X = -900. The card slot is between them, so the way from one end to the other goes past the card. The
  desk is long enough: its rail ends at 1,400, and a window of 3440 × 1440 shows up to 1,291 there.
- **The way of the figures** is from Z = -95 to -15, behind the slot, the ink, the pen, and the rail. Each base is 152 wide, 80 deep, and 35 high, and the middles are 160 apart. No card is
  up while the figures stand in the middle, or it would hide them. Only the edge of the card stands 11 out of the slot, and the strip has no words below 13.4.
- **The lamp near the figures** is the light of the desk. It goes there with the walk, so the room keeps its number of lights.
- **The key board of the keeper** (Z = 118) would hide a part of the figures. For the first choice, it comes only when the figures are gone.
- **The sign "Rooms"** stands at the back of the desk, behind the way of the figures. It lies flat until the figures have their place, and then it stands up.
- **Height:** the highest thing beside the card is the sign. `DESK.standing` must include it, so the library view hides it below the window. The figures are outside of each view at the card.
- **Order of the rooms:** the engine gets the new row when the server has it (`opened`), and the figures follow `order`. So the shutter comes down after the hand let go.
- **The figures change their places in one motion (`FigureRow`).** The figure in the hand first comes 88 to the front. Only there it passes the other one, which goes to the free place. It goes back into the row when both are
  at their places. So no figure goes through another one. The drag, the keyboard, another device, and an order that the server refuses all have this motion.
  - Only the figures of open rooms move, and only when the reader has two of them. A closed room is always the last one.
  - The rule is enough for two figures. A third figure needs a new one for an order from another device.
  - The button of the keyboard keeps its name after a move, so it keeps the focus.
- **The shutter (`RoomShutter`, `ShutterRun`) is one thing for the first choice, a second room, and a new order.** It hangs in front of the furthest thing in the plan of the room, and in front of the
  shade of the desk, or the shade would make it dark a second time. The wall changes only while it is completely down. The view ends behind a closed shutter, so the hidden room costs no draw call.
- **In the library, the shutter waits for the reader (`Engine.canCover`, P-294).** It comes down when the room is at rest, and nothing is open, in the hand, or turned over. During its way, the room
  takes no press and keeps none, and the lift with new books waits. At the desk, it waits only until no book flies in front of the shelves, because the desk stays in front of it. A page that starts has its own shutter, so no second one comes.
- **The card of a password link comes before the question** (the phase `waits` in `useFirstRoom`). The room behind it is dark already.
  When the link was for another person, the card of the reader doesn't come before the question. So "The new password is set." stands in pencil on the strip below the question, in place of the line about the other room (P-317).
  On the page without WebGL, it is below the heading of the list. The short strip of a narrow window has no line for it.
- **A room from another device** comes when the reader looks at the page again, as the other changes do (`WingsStore.catchUp`). Without an answer, the reader keeps the rooms and sees no problem.

### 3.1 Draw calls

Measured in the app of today with 2,000 books, at 1150 × 650 and at 1920 × 1080. Each value is the most in one frame, and both windows have the same values.

| Motion | Book room (limit 210) | Film room (limit 215) |
|---|---|---|
| The desk comes | 190 | 199 |
| The walk to the figures' place | 187 | 194 |
| The walk to the keeper's side | 185 | 194 |

The shade is not in these values. It adds 1 draw call while the reader is at the desk, and none in the library.

Measured in the app with the figures, the shutter, and the sign, with 240 books. The windows are 1150 × 650, 390 × 844, and 5120 × 1440:

| Motion | Most draw calls | Most triangles |
|---|---|---|
| The shutter for a second room | 170 | 594,000 |
| The first choice, from the question to the library | 187 | 487,830 |
| A sign-out during the question, and the next sign-in | 147 | – |

- The figures: 4 draw calls for both together. These are the wood, the brass, the paint with all words, and the soft shadows. The strip with the question is 1 more, only during the first choice.
- The sign on the desk: 2 draw calls.
- No figure throws a real shadow or needs a new shader. The parts of all figures with the same material are one mesh, because metal, the grain of wood, and a picture are values of a complete material. After the first change of the order, each figure is drawn apart from the same buffers, which needs 4 draw calls more. The next time that the desk comes up, it is one mesh again.

## 4. Steps

| Step | Content | Needs |
|---|---|---|
| 1. **Done** | The model: the order at once, and the library of a new room. The default of `LIBRARY_OPEN_WINGS`. | – |
| 2. **Done** | The figures, their lamp, the sign, and the walk to them as things of the desk, with their entries in the catalog of elements | – |
| 3. **Done** | The first choice, the second room, the page without WebGL, the shutter, and the pages of the site about films | Step 2 |
| 4. **Done** | The order of the rooms with the drag and the keyboard | Steps 2 and 3 |

### Two rules for each change of the wall

1. **The press area goes with the sign.** While a way sign comes down, a press on the empty wall does nothing. `WaySigns.hotspotOf` gives the place of the sign as it is now, and nothing before the
   sign hangs.
2. **Nothing beside the room changes at once.** `StandingRoom.setWays` builds the shorter wall, the column, and the things in front of the longer wall in one frame. A very wide window shows this
   place, so the shutter of the room is completely down then (P-285).
