# Web app

The shelf scene of Art Library. [Development](../README.md#web-app) has the first steps, and
[Architecture](../docs/architecture.md#designs) describes the design tokens and the scene.

## Gateway

`VITE_GATEWAY` selects the gateway when the dev server or the build starts:

| Value | Gateway | Default for |
|---|---|---|
| `demo` | Demo data in memory. The data is lost when the page closes. | `pnpm dev` |
| `http` | The gateway on the origin of the page | `pnpm build` |

To build the app with demo data, run `VITE_GATEWAY=demo pnpm build`.

With demo data, the parameter `books` of the address creates a large library with difficult books, for example
`http://localhost:5173/?books=2000`.

Other parameters start the demo at the front desk:

| Parameter | Shows |
|---|---|
| `?signedOut=1` | The front desk without a session. The hint on the card has the demo account. |
| `?firstRun=1` | A new library without accounts |
| `?bar=slats` | The light between the slats of the shutter shows the progress of the load. Without it, a knob on the rail does. |
| `?room=films` | The page starts in the room of the films, and not in the last room of the browser. With `&books=2000`, it has 2,000 films. |
| `?hold=3000` | The load takes at least 3 seconds: a third for the scripts, and the rest for the library. |
| `?http=1` | No demo data: the page asks its own server, as a real build does. |
| `?signedOut=1&registration=INVITE` | A library that needs an invite code. `CLOSED` accepts no new readers. |

## Checks

| Command | Checks |
|---|---|
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript |
| `pnpm site:shoot` | Takes the pictures of the documentation website again, and says which ones changed: `site/images`. With names, it takes only these: `pnpm site:shoot rating cart`. |
| `pnpm catalog:shoot` | No check: takes the pictures of each element of the world, alone. With IDs, it takes only these. `pnpm catalog:page` makes a page of them. See "The catalog of the elements" in `docs/architecture.md`. |
| `pnpm test:quick` | The most important tests of the room in one browser, Firefox by default. With names of specs, it runs all tests of these specs: `pnpm test:quick papers editing`. `--browser=webkit` selects another browser. |
| `pnpm test:budgets` | The draw calls and the triangles of a frame in both rooms, in WebKit, see `scale/counts.ts`. `tools/verify.sh --only budgets` runs it before a merge. |
| `pnpm test:merge` | All tests of the room in Firefox, and in WebKit and Chromium the ones that depend on the browser engine, see `scale/engines.ts`. `tools/verify.sh` runs it after a merge. |
| `pnpm test:names` | Checks that each title in `scale/engines.ts`, `scale/notInCi.ts`, and `scale/counts.ts` is the start of a test. It starts no browser. `tools/verify.sh --only web` runs it. |
| `pnpm test:scale` | The room with 2,000 difficult books, in Firefox, WebKit, and Chromium: the places of the books, the inputs, the budgets, and no frames at rest. It makes no sound. Run `pnpm exec playwright install` one time first. For one browser, add `--project=firefox`. |
| `pnpm test:scale:full` | The same with all sizes of the window and each stop of the shelves. The CI doesn't run it. In a pull request, the CI runs only a part of `pnpm test:scale`: the tests without the tag `@nightly`, in Chromium. |
| `pnpm test:repeat <spec> -g <title>` | The same tests 10 times, or `--times <n>`. It prints how often each test passed. Use it for a new test and for a test that failed one time. |
| `pnpm look [URL] --out FILE.png` | No check: a picture of the room at rest. `--help` shows the options. |
| `pnpm frames` | No check: the times of the frames of each motion. It waits for other heavy runs, and it refuses when the load of the machine is high. |
| `pnpm test` | The default design, the bounds of the tokens, the contrast of the spines, and that the code has no visual values outside of the tokens |

A run of the browser tests prints its failures, one line for each skipped or flaky test, and its counts. `REPORTER=list` prints one line
for each test. The CI and `tools/verify.sh` print each test, because they read these lines.

### Browsers without a window

No command opens a browser window. `launchOptions` in `scripts/browserArgs.ts` has the options for all tests and scripts, and a script starts
its browser with `launch` of `scale/silent.ts`. `noWindows.test.ts` fails for each other way. To watch a test, a person sets `SHOW_BROWSER=1`.

All three engines draw with the graphics card without a window. Measured on an Apple M4 Max with macOS 27.3 and Playwright 1.66.1, with 2,000
books, 1150×650, and a scale of 2:

| Engine | Graphics card without a window | Frames of a motion without and with a window | Pixels that differ from the ones with a window |
|---|---|---|---|
| Firefox 162 | Yes, ANGLE with Metal | The rate of the screen in both: 8 ms, or 16.7 ms when the screen has 60 frames in a second | 0.6%, only at the edges of letters |
| WebKit 27.2 | Yes, "Apple GPU" | 17 ms and 17 ms | None |
| Chromium 161 | Yes, ANGLE with Metal | 16.7 ms and 8.4 ms | None |

Without a window, Chromium draws at most 60 frames in a second, also on a screen with 120. So the time between two frames can't show a cost
below 16.7 ms there: read the times of the script and of the graphics card in the table of `pnpm frames`.

### How the browser tests run

- `scripts/scale.ts` runs them in two parts. The tests with the tag `@alone` measure how fast the room is, and they run first, one after the
  other. All others run at the same time: up to 6, and in the CI a half of the processors. `SCALE_WORKERS` changes the number. A run gets this many
  slots or fewer from the budget of the machine, see "The budget of test workers" below.
- In all commands except `pnpm test:scale`, the page has a clock of its own, see `scale/clock.ts`. While something moves, the frames come up
  to four times as fast as on a screen, and each one is 1/60 s for the page. So a test is faster, and a slow frame is no long step.
  An action of the test, for example a click, comes at a later time of the page than with the real clock. So a second action during a motion
  can meet another moment of it.
  `SCALE_SPEED=1` gives the real clock. A test with `slowFrames` needs it too: `test.use({ clock: 'real' })`. The CI and
  `tools/ci-like.sh` have the real clock for all tests except the ones with `test.use({ clock: 'counted' })`. These compare times or steps of a
  motion, so each frame must have the same time for the page there too. A test that holds the clock with `holdClock` needs it as well. A `pass` of more than a minute also needs this clock, because the real one
  waits for the real time. Without it, the test fails at once, with each command.
- A test that measures a time says "not measured" when it misses its limit on a busy machine, see `scale/measure.ts`.
- Each run serves the app on its own free port for both parts. `SCALE_PORT` sets a fixed port. `SCALE_URL` uses a server that runs already.
- `scripts/builtApp.ts` keeps the built apps in the temporary directory of the machine. A run builds the app only when no worktree built the
  same code before.
- At the end, the run prints each failed test with its place, its time, and its first error lines, and the slowest tests.
- The CI has no graphics card: Chromium computes each pixel with the processor (SwiftShader). At the start, `scale/speed.ts`
  measures the time of one frame of a motion there, and the limits of the waits have a number of these frames. In the CI, a
  failed test keeps a trace, and the run has the traces as the artifacts `room-test-traces-<part>`.
- The CI runs no test about the look of the room, because no person sees the picture of the lowest quality (P-122). `scale/notInCi.ts` has the list
  with the reasons. A new test that reads pixels, colors, or shadows, or that counts the frames or the draw calls of a level of quality, belongs there.
- `tools/ci-like.sh` runs the tests as the CI does, in a Linux container with two processors.
- The CI job `room` has 14 runners, and each one runs one part of the tests: `pnpm test:scale --project=chromium --shard=1/14`. There,
  `scripts/ciParts.ts` makes the parts, not Playwright: each part needs about the same time.
  - `scale/ciTimes.json` has the time of each test on a runner of usual speed. A new test without a time counts as the average of its file, so
    new tests go to all parts.
  - `pnpm test:names` says how long a part needs. It fails when the longest part doesn't fit into the time limit of the job on the slowest
    runner. Then add parts: to `matrix.part` and to `--shard` in `.github/workflows/ci.yml` and in `branch.yml`. GitHub runs at most 20 jobs at the same time, and the
    other jobs of a push need 6 of them.
  - `gh run view <run> --log > run.log` and `pnpm test:times run.log` add the times of a run. Do it when many tests have no time.
- The runners are not equally fast. In 30 jobs of four runs, the slowest one needed 1.65 times as long as a usual one for the same tests, and
  the fastest one 0.6 times.
- A part took from 1.5 to 2.5 times as long on a runner as in the container of `tools/ci-like.sh` on an Apple M4 Max.
- Without a graphics card, the frames of a collision check have all motions and no pixels, because the check reads the places
  only.
- `pnpm test:scale` waits until no other heavy run uses the machine, see `tools/heavy-run.sh`.
- There are no retries. A test that fails sometimes is a failure: find the cause with `pnpm test:repeat`.
- The stress test plays random actions and fails on each contact. `pnpm test:quick stress` is the short form, and
  `pnpm test:scale:full` has the long one. `STRESS_SEEDS=1-10 STRESS_ROUNDS=10 pnpm test:quick stress --browser chromium`
  plays other seeds. `headless/README.md` describes the same test without a browser, which is faster.

### The budget of test workers

All worktrees on one machine share one budget of slots, see `tools/slots.sh --help`. One slot is one test browser with its helper processes, one JVM
of Gradle tests with its Postgres container, or one process of the unit tests. A run asks for a number of slots and gets this number or fewer. When
too few are free, it waits. The runs start in the order of their requests, with these rules:

- A run passes an earlier one when the free slots are too few for the earlier one. After a wait of 10 minutes, nothing passes a run any more, and the
  free slots are kept for it. So a large run waits at most 10 minutes longer because of the smaller ones, plus the time until enough runs end.
- The run that has the lock of `tools/heavy-run.sh` goes first, and nothing passes it. It blocks all other heavy runs while it waits. The lock always
  comes before the slots, because two runs with different orders can block each other for ever.
- During a quiet window for a measurement, only the run with the lock gets slots. All other runs keep their places.
- The runs in the main checkout go next. The tool sees the main checkout by its `.git`, which is a file in each other worktree.

More facts:

- The state is a SQLite file next to the lock of `tools/heavy-run.sh`, in the temporary directory of the user. Each entry has the process ID and the start
  time of its run. Each later request removes the entries whose process is gone, so a crash or a kill gives the slots back.
- The same file has the queue of the heavy runs and the quiet window, see `tools/heavy-run.sh --help` and `tools/slots.sh --help`. The lock itself is a
  lock of the operating system. Only the first run in the queue asks for it. During a quiet window, a small process, the guard, has the lock and an
  entry for all slots, so scripts of an older version wait too. When the guard dies, the window ends.
- `pnpm test:quick` asks for 6 slots, or for `SCALE_WORKERS`, and starts with a half of them. `pnpm test:repeat` asks for one, or for `--workers`.
- Each test task of Gradle asks for its own slots when it starts: up to a quarter of the processors. A task whose result comes from the build cache
  asks for none. `build-logic/src/main/kotlin/TestSlots.kt` does this.
- `tools/verify.sh` with the part `room` takes two thirds of the budget one time, and its parts share them. It waits until 7 are free, or all of its
  share on a machine with a smaller budget. After 15 minutes, it starts with 4 or more. It doesn't get more later. The room gets three quarters of
  these slots: with 7 slots it runs 5 tests at the same time, and with 4 or 5 slots only 3. Without `room`, it takes no slots itself, and `pnpm test`
  and the test tasks of Gradle take their own.
- The summary of `tools/verify.sh` says how long it waited for its slots, how many room tests ran at the same time, the sum of their times, and the ten
  slowest specs. To compare two runs, compare the sums and not the times of the part.
- The default budget is two thirds of the processors, with at least 3 GB of memory for each slot. `tools/slots.sh set N` changes it for the machine.

Measured with 59 room tests in Firefox (`pnpm test:merge --project=firefox --shard=1/4`) on an Apple M4 Max with 16 processors, while a few other runs
used the machine:

| Workers | Result | Time | Time of a test, compared with 4 workers (median, slowest tenth) | Load |
|---|---|---|---|---|
| 4 | 59 passed | 3.1 min | 1.0, 1.0 | 31 |
| 8 | 59 passed | 1.9 min | 1.2, 1.4 | 32 |
| 10 | 59 passed | 1.8 min | 1.4, 1.9 | 43 |
| 12 | 59 passed | 2.1 min | 1.9, 2.9 | 37 |
| 16 | 59 passed | 1.7 min | 1.9, 2.8 | 42 |
| 8, with much other work | 58 passed, 1 failed at its limit | 3.5 min | 1.9, 4.9 | 89, at most 142 |

More than 10 workers make each test slower and finish hardly earlier.

## User stories

`web/scale` tests the room on demo data. `web/e2e` tests what only the real gateway can show: the sessions, the saved data, the covers, the policy of the
page, and the failures of the network.

| Command | Does |
|---|---|
| `tools/e2e.sh` | Builds the images, starts a new instance with an empty database, runs all stories, and removes the instance |
| `tools/e2e.sh --smoke` | Only the shortest story: sign in, add a book, open it, rate it, reload |
| `tools/e2e.sh --keep` | Keeps the instance. Then `E2E_URL=<address> pnpm test:e2e books` runs one spec again. After a change of the app, start a new instance: the image has the built app. |
| `tools/e2e.sh --services` | One container for each service, as on a server |
| `tools/e2e.sh --plain` | The browsers have no WebGL, so the stories use the lists in place of the room. The runners of GitHub have no graphics card and need it. |

- The instance can't reach the internet. `deploy/e2e/sources.mjs` stands in for Open Library, also for its covers.
- All stories run in Firefox. A story with the tag `ENGINE` depends on the browser, for example on its cookies or uploads, so it also runs in WebKit
  and Chromium. After the stories, `https.spec.ts` checks the same instance behind Caddy with TLS. On Linux, WebKit skips its story about
  `http://localhost`, because it keeps no `Secure` cookie for that address.
- The built app has no `window.room`. A story uses the room with the keyboard and the names of a screen reader, and then it asks the API what the
  server has.
- Each story has a new reader, so the stories don't depend on each other. The helpers are in `e2e/story.ts` and `e2e/api.ts`.
- A story fails when the console has an error, when the page breaks its policy, or when it asks another host. A story with a failure of the server
  names the errors that it expects in `troubles.allowed`.
- At the end, `tools/e2e.sh` looks for the passwords, the invites, and the sessions of the stories in the logs of the containers.

## Adding an object to the room

An object is one file in `src/world/objects`, one role in `roles.ts` of the same folder, and one name in the description of its room. The pointer, the keyboard, the
screen reader, and the line of light for the focus then work without more code.

1. Write a class for the 3D part. It implements `Body` from `RoomObject.ts`: a `group`, `onMove`, and `dispose`.
2. Describe the object in the same file:

   ```ts
   export const postbox = defineObject({
     create: (parts) => new PostboxObject(parts),
     update: (body, { view }) => { body.setFull(view.notice !== null) },
     describe: (body, { model }) => [
       { role: 'button', name: 'postbox', label: 'Post box', hotspot: () => body?.hotspot ?? null, use: () => { model.dismissNotice() } },
     ],
   })
   ```

3. Add the role `postbox` to `RoleBodies` in `roles.ts`.
4. Add `postbox` to `objects` and to `fixings` in the description of each room, for example `src/world/rooms/books/bookRoom.ts`. The order of
   `objects` is the order of the Tab key. A mover has `isMover: true`, so the collision checks compare it with the other things.

| Part | Rules |
|---|---|
| `create` | Runs one time for each engine. `parts` has the materials, the room, the motor, and the travels of the shelves. |
| `update` | Runs after each render. The same state again must start no motion. |
| `describe` | Runs in each render and returns the items: `button`, `switch`, `slider`, or `menu`. An object without items is only decoration. Without WebGL, `body` is `null`. |
| `hotspot` | A box in millimeters of the room. The pointer asks for it again and again, so it can move with the object. `null` means that the item isn't there. |
| `onFocus` | For an item that can be outside of the view. The keyboard comes to it, and the function brings it into the view. |
| `grab` | For an item that the hand pulls, such as a lever or a drawer. It returns what a move and the release do. |
| `isOnBoards` of `Body` | The boards of the bookcase carry the object. Its hotspot then needs the position of `travels.bookcase`. |

- An action goes to a view model. Add a new view model to `RoomState` in `RoomObject.ts` and in `World.tsx`.
- A motion is a `Spring` and a function for `motor.start`. It returns `false` when it is at rest.
- A text that the user types is a DOM layer, not a picture. For a paper that comes to the reader, use `PaperLayer` in
  `src/world/papers`: give it the rectangle on the window, the home of the paper, and a function that builds its 3D parts.
  `ProblemSlip.tsx` is the smallest example.
- The words on a paper sound like the room: "Write it down", "Leave it", "Put away". The accessible name starts with the
  same words and says what happens.
- A label or another object that a finger must hold first has `needsLongPress`. An earlier move of the finger scrolls.
- A problem of a view model goes to the slip. Add it to `useProblem.ts`. When the reason can pass, the view model has `tryAgain`.
- A color, a roughness, and a time come from a design token.

## Fonts

[Third-party notices](public/THIRD_PARTY_NOTICES.md) has the licenses of the fonts. When you add a font, add
it there and to `src/design/fonts.ts`. A font that only gives letters to another one goes into `src/design/companions.css`.
`fonts.test.ts` limits the bytes of the fonts for each script.
