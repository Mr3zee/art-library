# The first room, and the order of the rooms

Status: a plan. The model of [section 2](#2-what-is-there-and-what-is-missing), the way signs, and the dark room behind the desk are built. It follows P-143, P-151, and P-163: the library asks
which room to create first, a small figure stands for each room, and the figures on the front desk have the order of the rooms. P-254, P-256, P-257, and P-274 to P-280 decide how it looks.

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

### One figure at a time on a phone (P-280)

- **How the reader learns that there is a second figure:** the edge of its base is always in the view, and the strip of the question names both rooms: "Books or films: which room do you want to open first?"
- **With a finger:** a swipe along the desk goes to the next figure. A press on the edge of the second base goes there too.
- **With the keyboard:** each figure is a button. The arrow keys and Tab go from one to the next, and the desk moves until the figure with the focus is in the view.
- **With a screen reader:** the question names a group with one button for each room. Both buttons are always there, also the one of the figure outside the view.

### Each case

| Case | What the reader sees |
|---|---|
| The reader has only one room | Its figure, and the figure of the other room with a paper tag "Not open yet". No way sign on the wall, no column, and no other room. |
| The instance has only the books | No question, no figure, and no sign "Rooms". The books open at once, as today. |
| Both rooms are open | Two figures without a tag |
| The games | Nothing shows them (P-231), also when the instance has them. |
| The server doesn't answer | The figure goes back to its place, and a slip of paper says why. |
| The reader leaves before the choice | The question comes again at the next sign-in. |
| Another device opened a room | The tag is gone the next time that the reader comes to the figures. |
| Friends | A friend sees a new room at once, but nothing before the reader confirmed the card "What friends see" (P-163, P-170). This is so on the server today. |
| Without WebGL, and with the keyboard | The same question as a list with one button for each room, and two buttons to move a room to the left or to the right |
| Calm motion | The figures are at their new places at once |

An opened room stays open. The server has no call that removes a room.

## 2. What is there, and what is missing

| Part | There | Missing |
|---|---|---|
| Server | The list of rooms of each account and their order, the calls that open a room and set the order, only for the reader of the session. Friends get the shared rooms in the owner's order. | Nothing. `LIBRARY_OPEN_WINGS` is `books,video` by default, so an account can open the room of the films. |
| Model | `WingsViewModel` opens and orders rooms. New: `order` shows a new order at once, and a room that the reader opens loads its library. | `FIRST_WING_UNTIL_THE_READER_CHOOSES` goes away with the step that shows the choice. Before it, a new reader would have no room. |
| Web app | `useRooms` follows the rooms of the account, and signs hang only where a neighbor is | The figures, their lamp, the sign on the desk, the question, the drag, the change behind the shutter |

**Done:** a way sign hangs on two brass wires, which go up out of the view. When the rooms change while the reader is there, `Engine.setRow` lets the new sign come down on them, and the old one goes up first. At the start and in a prepared room, the signs hang at their places at once. Rejected: the picture rail holds the sign (the film room has none there), hooks on the wall (a reader with one room would see them empty), and a bracket from behind the column (it is outside most windows).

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
- **The way of the figures** is from Z = -96 to -12, behind the slot, the ink, the pen, and the rail. Each base is 152 wide, 80 deep, and 26 high, and the middles are 160 apart. No card is
  up while the figures stand in the middle, or it would hide them.
- **The lamp near the figures** is the light of the desk. It goes there with the walk, so the room keeps its number of lights.
- **The key board of the keeper** (Z = 118) would hide a part of the figures. For the first choice, it comes only when the figures are gone.
- **The sign "Rooms"** stands at the back of the desk, behind the way of the figures. It lies flat until the figures have their place, and then it stands up.
- **Height:** the highest thing beside the card is the sign. `DESK.standing` must include it, so the library view hides it below the window. The figures are outside of each view at the card.
- **Order of the rooms:** the engine gets the new row when the server has it (`opened`), and the figures follow `order`.
- **The sketch code** is `web/sketches/desk7.js`. No file of the product imports it, and step 2 deletes it.

### 3.1 Draw calls

Measured in the app of today with 2,000 books, at 1150 × 650 and at 1920 × 1080. Each value is the most in one frame, and both windows have the same values.

| Motion | Book room (limit 210) | Film room (limit 215) |
|---|---|---|
| The desk comes | 190 | 199 |
| The walk to the figures' place | 187 | 194 |
| The walk to the keeper's side | 185 | 194 |

The shade is not in these values. It adds 1 draw call while the reader is at the desk, and none in the library. The other new things aren't built, so their costs are estimates:

- The figures: 5 draw calls. These are one for each figure, the two bases together, the printed papers, and the soft shadows.
- The sign on the desk: 2 draw calls.
- So the walk to the figures needs about 195 in the book room and 202 in the film room, and the desk with the sign about 193 and 202.
- No figure throws a real shadow or needs a new shader. Each figure is one mesh with one picture for all its colors.

## 4. Steps

| Step | Content | Needs |
|---|---|---|
| 1. **Done** | The model: the order at once, and the library of a new room. The default of `LIBRARY_OPEN_WINGS`. | – |
| 2 | The figures, their lamp, the sign, and the walk to them as things of the desk, with their entries in the catalog of elements | – |
| 3 | The first choice, the second room, the page without WebGL, the shutter. In the same step: the end of the constant and the pages of the site about films. **Not done without the two conditions below.** | Step 2 |
| 4 | The order of the rooms with the drag and the keyboard | Steps 2 and 3, with the two conditions below |

### Conditions of step 3

No reader can reach these two gaps today, because nothing in the app opens a second room or changes the order. The first step that makes it possible must
close both, with a browser test for each. When another step comes first, the conditions belong to that step.

1. **The press area goes with the sign.** While a way sign comes down (about two seconds), the area that reacts to a press is already at its place on the wall.
   So a press on the empty wall leads to the other room. The place is `hotspot` in `WaySigns.hang`.
2. **Nothing beside the room changes at once.** `StandingRoom.setWays` builds the shorter wall, the column, and the things in front of the longer wall in one
   frame. A very wide window shows this place, so the reader would see a pop, and P-038 doesn't allow one. The way to do it is open, and it needs a sketch.
