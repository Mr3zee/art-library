# Rules for agents

This file has the rules for every AI agent that works in this repository. People can use it too.

## The project

Art Library is a self-hosted library for books, and later for movies, music, and video games. The user moves books by hand
in a 3D room. The license is AGPL, and the repository is public.

| Path | Content |
|---|---|
| `services/*` | Backend in Kotlin: `gateway`, `library`, `catalog`, `federation`, `all-in-one` |
| `shared/*` | Kotlin code for the services and the web app |
| `proto/` | gRPC contracts |
| `web/` | Web app: TypeScript, React, three.js. The room is in `web/src/world`, the browser tests are in `web/scale`. |
| `deploy/` | Compose file, Dockerfile, smoke test |
| `tools/` | Scripts for the work on this repository. Each one has `--help`. |
| `site/` | The public documentation website, for readers and for people who run an instance. See `site/README.md`. |
| `docs/` | Start with `architecture.md`. `DECISIONS.md` has the decisions (`P-` and `T-`). |

## Safety

- Run `pnpm` and `npm` only in `web/` or `site/`. The `package.json` in the root is no package: it only stops them there.
- Delete only single files by their literal path. No recursive delete: no `rm -r`, `find -delete`, or `rsync --delete`.
- Stop only processes that you started, by their saved process ID. Never stop a process by name, pattern, or port.
- Use Docker only for Testcontainers and for your own Compose project. Run no command on another container, image, or volume,
  also no command that only reads. Never use `docker system prune` or a similar command.
- Use Git only on your own branch and in your own worktree. No `reset --hard`, `clean`, `stash`, rebase, or force push. No
  `checkout` or `restore` that discards changes.
- Commit often. Push only when your task tells you to.
- Other agents work on this machine at the same time. A file, a port, or a process that you don't know belongs to them.

## Privacy

- Send no project name, no repository address, and no personal data to an outside service.
- Write no names of persons, no paths of a machine, and no private details into the code, the docs, or a commit message.
- Use no assets from the internet. Make them in the repository.

## Set up a worktree

Run `tools/setup-worktree.sh` one time in a new worktree. It builds the Kotlin package for the web app and installs the npm
packages. After a change in `shared/*` or a merge that changes it, run `pnpm kotlin` in `web/` and start the dev server again.
`vite --force` isn't necessary.

## Tests

| Task | Command |
|---|---|
| Kotlin: build and test | `./gradlew build`. The worktrees share the build cache. |
| Web: lint, types, unit tests | `pnpm lint`, `pnpm typecheck`, `pnpm test`, in `web/` |
| Room, quick: one browser, often | `pnpm test:quick`, or with the specs of your area: `pnpm test:quick papers editing` |
| Room, the merge tier: all tests in Firefox, a part of them in WebKit and Chromium | `pnpm test:merge` |
| Room, all three browsers with the real clock: only at night or when your brief asks for it | `pnpm test:scale`. It waits for other heavy runs on this machine. |
| Everything that a merge can break: only the coordinator, in the main checkout | `tools/verify.sh`, and `tools/verify.sh --nightly` for all tests |
| User stories in the browser on a real instance | `tools/e2e.sh`, or `tools/e2e.sh --smoke` for the shortest one. It removes its instance at the end. |
| How often does a test pass? | `pnpm test:repeat papers -g "the title" --times 20` |
| Room, as the CI runs it: no graphics card, before a push | `tools/ci-like.sh --part 2` for one part. All parts need about two hours, and only the main checkout runs them together. |
| IDs in the docs | `node tools/check-ids.mjs` |
| Documentation website: build and all checks | `pnpm install && pnpm test`, in `site/` |
| Two instances through their reverse proxies | `deploy/two-instances-test.sh`, after a change in `deploy` or in the calls between instances. It removes its instances at the end. |
| Images and a new instance | `tools/smoke-stack.sh`. It removes its containers, volumes, and images at the end. |

- Never add a wait, a retry, or a longer timeout to hide a failure. Find the cause: a flaky test often shows a real bug.
  Wait for a state (`rest(page)`, `expect.poll`), not for a time.
- Show one time that a new test fails without the rule that it checks.
- A test that measures how fast something is has the tag `@alone`. See the rule for tests that measure at the end of this file.
- In a report, say on which commit each check ran, and which checks you didn't run.
- Each run has its own free port. `SCALE_PORT` sets a fixed one. Don't copy `playwright.config.ts`.

### The budget of test workers

All worktrees on this machine share one budget of test slots. One slot is one test browser with its helper processes, one JVM of Gradle tests with
its Postgres container, or one process of the unit tests.

- You do nothing for it: `pnpm test`, each `pnpm test:...`, `./gradlew test`, `tools/verify.sh`, `tools/e2e.sh`, and `tools/ci-like.sh` take their
  slots themselves and give them back at their end, also after a crash. With fewer free slots, a run has fewer workers.
- `Waiting for a test slot: 10 of 10 in use by: ...` means that the run waits for its turn. It is no failure and no hang: the line comes again every 30
  seconds, and it says why the run waits. Let it wait, and do other work meanwhile. Don't stop it and start it again: then it goes to the end of the
  queue.
- The runs start in the order of their requests. When too few slots are free for a run, a later run that needs fewer can pass it. After a wait of 10
  minutes, nothing passes a run any more: the free slots are kept for it.
- Two kinds of runs go before the others. The first one is the run that has the lock of `tools/heavy-run.sh`, because it blocks all other heavy runs.
  Nothing passes it. The second kind is each run in the main checkout: the checks of the coordinator. A run in a worktree
  never goes first.
- `tools/verify.sh` needs `--only` in a worktree, and `tools/ci-like.sh` needs `--part`. Without it, they stop with code 2 and start nothing.
- `No test slot after ... s` (code 75) means that no test ran in 90 minutes of waiting, and that the run lost its place. Look at
  `tools/slots.sh status`. Report a holder that seems forgotten. If there is none, start the same command again in the background.
- Never go around the budget: no own `playwright test` command, no own number of workers or test JVMs, no own `TEST_SLOTS...` variable. Never delete
  the files of the budget. `web/testSlots.test.ts` fails for a script that goes around it.
- `tools/slots.sh status` shows who has slots, who waits, and why, and also the quiet window and the queue of the heavy runs. Only the coordinator uses
  `tools/slots.sh set N` and `tools/slots.sh quiet`.
- A script of yours that starts several workers runs with `tools/slots.sh run --slots N --name "what it is" -- COMMAND`.

### Heavy runs

- `pnpm test:scale` takes the lock of the machine itself. For another heavy command, use
  `tools/heavy-run.sh --name "what it is" -- COMMAND`. `tools/heavy-run.sh --status` shows the current run and the queue.
- The runs start in the order of their requests. A run that waits prints its place every 30 seconds:
  `Waiting for the lock of the heavy runs: 2nd; holder: X, in TREE, since 14:05; ahead: Y, in TREE, since 14:10.` Let it wait in the background. A
  second start of the same command goes to the end of the queue.
- Measure frame times only with `pnpm frames` in `web/`, or with `tools/heavy-run.sh --measure -- COMMAND`. Both refuse when the load is high at the
  start. At the end, they print the highest load of the run. After a note that the load rose above the limit, repeat the measurement.

### A quiet window for a measurement

- An agent doesn't open a window. Write to the coordinator: the name of your worktree, and how many minutes the measurement needs. Then start the
  measurement in the background: `tools/heavy-run.sh --quiet-window --name "what it is" -- COMMAND`. It waits for the window and blocks no other run.
  `pnpm frames` also starts in a window for your worktree, but without a window it takes its place in the usual queue.
- The coordinator opens it in the main checkout: `tools/slots.sh quiet --for 20m --name NAME`. `NAME` is the name of the measurement or of its worktree.
  From then on, no test and no other heavy run starts. Tests that run go on to their end. The command ends when the machine is quiet, or with code 75
  after 30 minutes (`--wait`). The window ends itself after its time, or with `tools/slots.sh quiet --end`.
- `a quiet window is being prepared for X; tests go on at about 14:20` in a line of a run that waits is normal. The run keeps its place, and the time
  of the window doesn't count for its timeout. Don't start it again.
- The window can't stop work that takes no slots: compile jobs, builds, dev servers, and the apps of the person at the machine. When you know that a
  window is open, start no build.

### The disk of Docker

- The tests, `tools/smoke-stack.sh`, `deploy/backup-test.sh`, `deploy/two-instances-test.sh`, and
  `tools/heavy-run.sh` call `tools/docker-space.sh` first. They stop when Docker has little free space. The script removes nothing.
- When it stops your run, run `tools/docker-space.sh`. Remove your own Compose projects with `tools/compose-remove.sh`, wait for the
  runs of the other agents, or report it. Don't lower the limit, and never prune.
- Create a database in a test only with `TestPostgres`: its data is in memory, and each database goes away after its test.

### Compose projects

Each test instance has a name that starts with `al-`, for example `al-` and the name of your package. After
`tools/smoke-stack.sh --keep`, remove the instance with `tools/compose-remove.sh NAME`. Remove only your own instance.

## Browsers

- Mute every automated browser: import `test` from `web/scale/silent.ts`, or give the context of a script to its `prepare`.
- The launcher blocks requests to other hosts. Don't switch that off.
- Never open a browser window: people work on the same screen. All three engines draw with the real graphics card without a window, and
  the picture is the same, see "Browsers without a window" in `web/README.md`.
- To see the room, take a picture in `web/`: `pnpm look "http://localhost:5173/?books=2000" --out FILE.png`. `--size 1150x650`, `--scale 2`,
  `--lamp off`, `--press NAME`, and `--browser NAME` change it. Without an address, it builds and serves your worktree.
- To measure frames: `pnpm frames --browser chromium --only lever`. It waits for the other heavy runs, and it refuses when the load is high.
- A script of your own starts its browser with `launch(engine)` or `launchProfile(engine, directory)` of `web/scale/silent.ts`. A unit test
  fails for each other way.
- `SHOW_BROWSER=1` shows the windows. Only a person who wants to watch sets it. An agent never does. Without it, `--headed`, `--ui`, and
  `--debug` fail.
- Judge sound only by the audio graph, never by listening.

## The room (`web/src/world`)

- P-037: a book changes its place only when the user moves it. The window size never changes it.
- P-038: nothing appears or disappears abruptly. A resize moves the camera with an animation.
- P-081: no control floats outside a world object.
- P-089: a solid thing never passes through another one, at rest and in motion. Use the collision checks of the test hook.
- P-103: an animation always plays completely. With little time, the same motion plays faster. Don't skip it, cut it, or replace it by a fade, except for reduced motion.
- A paper is a real paper object in the room, not a panel over it.
- Before you build a new object, write a short design note: its form, its material, its place, and its motion.
- Check your work with `pnpm look`, Firefox first, at odd window sizes, with the lamp on and off. It draws with the real graphics card and opens no window.
- At rest, the room draws zero frames in 10 seconds. A resize creates no texture.

## Texts

- A new text that the user reads or hears goes into the catalog, `shared/messages/en-US.json`, with a note for the translator in `notes.json`. This includes a label
  for a screen reader, an announcement, and a painted or engraved word. The rules are in `shared/messages/README.md`.
- Web app: `t('desk.card.title')`. View model: `ClientMessages.cardNameChanged()` with a name that starts with `client.`, and `say(view.note)` in the web app.
- `Formats` (`web/src/texts`) writes each date, number, and list, and compares two texts for an order: `writeDate`, `formats().number`, `formats().list`,
  `formats().compare`. Don't call `Intl`, `toLocaleString`, or `localeCompare`.
- `pnpm lint` fails for a new text in the code. After you move a text into the catalog, run `pnpm lint:shrink` and commit `eslint-suppressions.json`.
  For Kotlin, change `shared/messages/kotlin-sentences.txt`. Never make a number larger.
- `?language=test` on the dev server shows each text longer, with accents and in brackets. A text without brackets isn't in the catalog. `?region=DE` shows
  another region. A paper must have space for the test language.

## Docs

- Write plain technical English: short sentences, active voice, no idioms. Update the docs in the same commit as the code.
- Only the coordinator edits `docs/DECISIONS.md`, `docs/questions.md`, `docs/roadmap.md`, and `docs/product.md`. Put
  proposed rows into your report.
- A new row in `docs/tech-debt.md` has the ID `D-<package>-<n>`: the short name of your work package or branch in upper case,
  and a number that you count from 1. The old rows keep their IDs. Never use an ID again.

## Documentation site (`site/`)

- When a change alters what a reader sees or what a deployer does, update `site/` on the same branch. `site/content/use` is for
  readers, and `site/content/run` is for deployers. Describe only what works today. The rest belongs on the page `next.md`.
- The site is public: no IDs of decisions or debts, no internal documents, no real host names.
- Preview: `pnpm install` one time, then `pnpm dev` in `site/`. Before your report: `pnpm test` in `site/`.
- A new object in a table with world objects of `docs/product.md` needs a section with the mark `{objects: ...}`, or a line in
  `site/objects.json`. A new setting in a Compose file needs a row in `site/content/run/settings.md`. The checks find both.
- After a visible change of the room, run `pnpm site:shoot` in `web/`, or `pnpm site:shoot NAME`. It says which pictures
  changed. Look at them, and commit them.

## Rules for one machine

`CLAUDE.local.md` has the rules for one machine. Git ignores it. For example:

```
The containers whose names start with `other-` belong to another project. Never touch them.
Use at most 8 Gradle workers.
The disk is small: remove your images after each smoke test.
```

## Tests and time
- While you work, run only the narrow tests of what you change: one Gradle test class or module, `pnpm test:quick <spec>`
  in one browser.
- Before your report, run one time: `tools/verify.sh --only package,ids,site,web`, the Gradle tests of the modules you touched, and
  `pnpm test:quick` with the specs you touched and the ones that your brief names. The first command has lint, typecheck, and the unit tests.
- If your change can add geometry, a material, or a shadow to a room, add the part `budgets`: `tools/verify.sh --only package,ids,site,web,budgets`.
  It counts the draw calls and the triangles of a frame in Chromium (`pnpm test:budgets`, the list is `web/scale/counts.ts`). The complete check
  doesn't have this part, because its part `room` runs the same tests.
- Don't run the complete `tools/verify.sh`: it refuses in a worktree. Run `tools/verify.sh --only room` only when your brief names it.
- Don't run the complete browser suite in three browsers, `slowTest`, `timingTest`, a smoke stack, or a repeat of a whole
  suite, unless your task changes that code or your brief asks for it. The coordinator runs the complete verification one
  time on `main` after each batch of merges.
- A new browser test: repeat it 10 times in one browser, one time.
- A run that waits for a test slot prints a line every 30 seconds, see "The budget of test workers". Start it in the background.
- Don't wait idle for a long run. Do the next step meanwhile, or end your work and report what is still running.

### The tiers

| Tier | Who and when | Command |
|---|---|---|
| Quick | An agent, while it works | One Gradle test class, `pnpm test:quick <spec>`. It never waits for the lock of the machine, only for test slots. |
| Merge | The coordinator, one time after each batch of merges | `tools/verify.sh`. `--only room` runs one part. |
| Nightly | The coordinator, when nobody else uses the machine | `tools/verify.sh --nightly`: also three browsers with the real clock, the slow and the timed tests, the smoke tests, and the CI-like run |

- A failure of the merge tier is a real failure, also on a busy machine. Don't run it again to get another result: find the cause.
- A new room test runs in the merge tier in Firefox. When it depends on the browser engine, add its title to `web/scale/engines.ts`.
- `web/scale/engines.ts`, `web/scale/notInCi.ts`, and `web/scale/counts.ts` name tests by the start of their titles. The part `web` of `tools/verify.sh` checks the lists with `pnpm test:names`.

### Tests that measure

- In `pnpm test:quick` and `pnpm test:merge`, the page has its own clock (`web/scale/clock.ts`). Each frame of a motion is 1/60 s for the page, on each
  machine. So a test can compare places, orders, and times of the page at each load. The moment of a second click during a motion still
  depends on the machine: wait for a state of the room before it. In a room test, wait with `pass(page, ms)`, and
  read the time with `performance.now()` in the page.
- Count instead of measuring: frames at rest, draw calls, and textures need no quiet machine and no tag.
- Only a test that asks how fast the room is has the tag `ALONE`. It has the real clock, and it checks its limit last, with `expectFaster` of
  `web/scale/measure.ts`. When it misses the limit on a busy machine, it says "not measured" and doesn't fail. It runs only in the nightly tier.
- In Kotlin, such a test has the tag `timing`. `./gradlew timingTest` runs them.
- A Kotlin test gets its database with `TestPostgres.createDatabase("<service>")`, a copy with all migrations. Only a test of a migration uses
  `createDatabase()`. Test classes run in more than one JVM at the same time, so a test uses no fixed port and no common file.
