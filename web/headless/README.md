# The room without a browser

`HeadlessRoom.ts` builds the real room in Node: the view models of the Kotlin client, the engine, the pointer, and the collision check. It draws nothing. Its time goes on only when a test says so, so each run gives the same result.

| File | Content |
| --- | --- |
| `fakeBrowser.ts` | The parts of a browser that the room needs, and a clock for all timers. |
| `HeadlessRoom.ts` | The room with the same connections as in `World.tsx`. The slip covers the whole window, so no book avoids it by luck. |
| `play.ts` | Plays random rounds. The actions come from `../scale/stress.ts`, which the browser test uses too. |
| `run.ts` | Long runs: `node headless/run.ts 2000 1-20 12` plays 12 rounds for each of the seeds 1 to 20 with 2,000 books. |
| `seeds.ts`, `seeds.test.ts` | Rounds that failed before, each with the rule that keeps it clean now. `pnpm test` plays all of them. |
| `readers.test.ts`, `labels.test.ts`, `list.test.ts` | One directed case each: another reader, a label in the hand, a long list. |
| `rest.test.ts`, `stacks.test.ts` | Changes of the library whose places can't be in the view together, a lying book on its way onto a stack, and one that the server takes back from it. |
| `crossing.test.ts` | A book of the reader that lands on a far tray of the wheel while things of a full tray go to the next one. |
| `collisionCheck.test.ts` | What the collision check must see: the round form of the wheel, thin papers, and a thing that goes through another one between two samples. |
| `checkSees.test.ts` | Each solid thing that the room draws is in the collision check: in the library, at the desk, on the keeper's side, during a visit, and on the way to another room. |
| `floor.test.ts` | A book that swings in the hand near the floor. |
| `crateTag.test.ts` | The turn of the crate's tag and the books that go over the edge of the crate. |
| `stress.test.ts`, `stressAtOnce.test.ts` | The short form in `pnpm test`, with and without pauses. Each one plays all its seeds and lists each failure at the end. `pnpm test:stress` is the long form with a fixed list of seeds, and `tools/verify.sh --nightly` runs it. |
| `heldStress.test.ts` | The furniture and another device move at random while the hand has an item, a label, an old label, or the duster. It has the same short and long forms. |
| `oldLabelInHand.test.ts` | An old label in the hand and on its way back: what waits for it, and how it passes the lift and the floor. |

A failure names the library, the seed, and the round. `node headless/run.ts 2000 7 4` plays the rounds 0 to 3 of seed 7 again. A last number of `0` plays without pauses.
