# The first room, and the order of the rooms

Status: a plan. Only the model of [section 3](#3-what-is-there-and-what-is-missing) is built. It follows P-143, P-151, and P-163: the library asks which room to
create first, a small figure stands for each room, and the figures on the front desk have the order of the rooms.

- Sections 1 and 2 are for the stakeholder.
- Sections 3 to 5 are for the builders.

All sizes are millimeters of the front desk. X = 0 is the card slot.

## 1. What the reader sees and does (with the recommended answers)

### The first sign-in

1. The new reader pushes the filled card into the slot, as today.
2. A card with the question comes up out of the slot: "Which room comes first?"
3. At the right of the desk stands a small oak case with two shelves, "Rooms to open". The figure of the books and the figure of the films stand in it.
   The room behind the desk is dark.
4. The reader takes one figure: a press, or a drag to the brass rail at the left of the card.
5. The card goes down. The figure comes out of the case to the front, goes along the desk, and goes down onto the rail.
6. The shutter of the chosen room comes down: the oak slats for the books, the curtain for the films. Behind it, the room gets ready. Then the shutter goes up.

### Later

| The reader wants | What the reader does | What happens |
|---|---|---|
| A second room | Rings the bell, and takes the other figure out of the case | The figure goes onto the rail, to the right of the last one. The sign to the new room comes down into the view on its two wires. |
| Another order | Takes a figure on the rail, and puts it at another place | The other figure slides along the rail to make space. The signs in the room go up on their wires and come down with the new names. |

### Each case

| Case | What the reader sees |
|---|---|
| The reader has only one room | One figure on the rail, and the other one in the case. No way sign, no column, and no other room. |
| The instance has only the books | No question, no case, and no figure. The books open at once, as today. |
| Both rooms are open | Two figures on the rail. The case isn't on the desk the next time that the reader comes to it. |
| The games | Nothing shows them (P-231), also when the instance has them. |
| The server doesn't answer | The figure goes back to its place, and a slip of paper says why. |
| The reader leaves before the choice | The question comes again at the next sign-in. |
| Another device opened a room | The figure stands on the rail the next time that the reader comes to the desk. |
| Friends | A friend sees a new room at once, but nothing before the reader confirmed the card "What friends see" (P-163, P-170). This is so on the server today. |
| Without WebGL, and with the keyboard | The same question as a list with one button for each room, and two buttons to move a room to the left or to the right |
| Calm motion | The figure is at its new place at once |

An opened room stays open. The server has no call that removes a room, so a figure never goes back into the case.

## 2. Questions for the stakeholder

The pictures show the real desk in a window of 1150 × 650. They are sketches: the figures have the form of the approved pictures, and the fine work comes with the build.

**1. Where do the figures stand, and how large are they?**

| | Choice | For and against |
|---|---|---|
| **A, recommended** | Small, 83 mm wide, beside the reader's card: `a-first`, `a-later`, `a-both` | Always in the view at the desk. The first choice and a second room are the same action. The names have 12 px. The case covers a part of the wishlist cart, and the bottle of ink covers a corner of a figure. A third room needs another arrangement. |
| B | As large as in the approved picture, 138 mm wide, at a place of their own to the right: `b-walk` | More detail, and space for a third room. The reader must walk along the desk, as to the keeper's side, and needs a thing beside the card that leads there. |

**2. How does the first choice look?**

| | Choice | For and against |
|---|---|---|
| **A, recommended** | A card in the slot asks, and the figures stand in the case where the second one stays later: `a-first` | Only one new piece of furniture. The figures never change their size or their place without the reader. |
| B | The large oak case of the approved picture in the middle of the desk: `c-case` | Nearer to the approved picture. The case must come and go, and it covers the card slot. The figures must be larger than the ones on the desk later, or the case has much empty space. |

The brass keys of the approved picture aren't in A and B: the figure is the thing to take, and the desk already has a brass key with another meaning.

**3. What is behind the desk while the reader has no room?**

| | Choice | For and against |
|---|---|---|
| **A, recommended** | A dark room. Then the shutter of the chosen room comes down and goes up. | The change of the room happens behind a real thing. It takes about 2 seconds more. |
| B | The closed oak slats, before and during the choice | Nothing of a room shows before the choice. A reader who chooses the films first sees the shutter of the books. |

**4. Where is the reader after the second room opens?**

| | Choice | For and against |
|---|---|---|
| **A, recommended** | Still at the desk. The new sign comes down on its wires, and its lamp goes on when the room is ready. | The reader sees where the way is, and goes when they want. |
| B | In the new room, behind its shutter | Faster. The reader doesn't learn how to go there. |

## 3. What is there, and what is missing

| Part | There | Missing |
|---|---|---|
| Server | The list of rooms of each account and their order, the calls that open a room and set the order, only for the reader of the session. Friends get the shared rooms in the owner's order. | Nothing. `LIBRARY_OPEN_WINGS` is `books,video` by default, so an account can open the room of the films. |
| Model | `WingsViewModel` opens and orders rooms. New: `order` shows a new order at once, and a room that the reader opens loads its library. | `FIRST_WING_UNTIL_THE_READER_CHOOSES` goes away with the step that shows the choice. Before it, a new reader would have no room. |
| Web app | `useRooms` follows the rooms of the account, and signs hang only where a neighbor is | The rail, the case, the figures, the question, the drag, the change behind the shutter |

**Done:** a way sign hangs on two brass wires, which go up out of the view. When the rooms change while the reader is there, `Engine.setRow` lets the new sign come down on them, and the old one goes up first. At the start and in a prepared room, the signs hang at their places at once. Rejected: the picture rail holds the sign (the film room has none there), hooks on the wall (a reader with one room would see them empty), and a bracket from behind the column (it is outside most windows).

## 4. For the builders

- **Places:** the rail is from X = −352 to −166, and the case from 214 to 340, both behind the slot. The key board (X = 107 to 197, nearer to the reader) stays free. The keeper's
  side at the left isn't touched.
- **Height:** the case is 216 high, and the highest thing on the desk is 90 today (`DESK.standing`). `planDesk` must hide the case below the window in the library view, so the desk makes a longer way.
- **Cost:** in the library view, the desk isn't drawn, so the figures cost nothing there. Each figure is one mesh with one picture for all its colors. The rail joins the
  brass and the wood of the desk. The plan is about 5 draw calls at the desk, without a new shader. This is an estimate: measure the view at the desk before the build.
- **Motion:** the figure goes behind the card slot, after the card is down, and in front of the case. Check the way between the ink, the key board, and the lamp at many places.
- **Order of the rooms:** the engine gets the new row when the server has it (`opened`), and the figures follow `order`.

## 5. Steps

| Step | Content | Needs |
|---|---|---|
| 1. **Done** | The model: the order at once, and the library of a new room. The default of `LIBRARY_OPEN_WINGS`. | – |
| 2 | The figures, the rail, and the case as things of the desk, with their entries in the catalog of elements | Questions 1 and 2 |
| 3 | The first choice, the second room, the page without WebGL, the shutter. In the same step: the end of the constant and the pages of the site about films. **Not done without the two conditions below.** | Questions 3 and 4 |
| 4 | The order of the rooms with the drag and the keyboard | Steps 2 and 3, with the two conditions below |

### Conditions of step 3

No reader can reach these two gaps today, because nothing in the app opens a second room or changes the order. The first step that makes it possible must
close both, with a browser test for each. When another step comes first, the conditions belong to that step.

1. **The press area goes with the sign.** While a way sign comes down (about two seconds), the area that reacts to a press is already at its place on the wall.
   So a press on the empty wall leads to the other room. The place is `hotspot` in `WaySigns.hang`.
2. **Nothing beside the room changes at once.** `StandingRoom.setWays` builds the shorter wall, the column, and the things in front of the longer wall in one
   frame. A very wide window shows this place, so the reader would see a pop, and P-038 doesn't allow one. The way to do it is open, and it needs a sketch.
