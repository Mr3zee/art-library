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
| `stress.test.ts` | The short form in `pnpm test`. `pnpm test:stress` is the long form with a fixed list of seeds, and `tools/verify.sh --nightly` runs it. |

A failure names the library, the seed, and the round. `node headless/run.ts 2000 7 4` plays the rounds 0 to 3 of seed 7 again. A last number of `0` plays without pauses.
