import { defineConfig } from '@playwright/test'
import { ENGINES } from './scale/engines.ts'
import { NOT_IN_CI } from './scale/notInCi.ts'
import { patternOf } from './scale/titles.ts'
import { launchOptions, refuseWindows, SOFTWARE_DENSITY } from './scripts/browserArgs.ts'
import { findPackageProblem } from './scripts/kotlinPackage.ts'
import { within } from './scripts/limits.ts'
import { freePort, HOST } from './scripts/serveRoom.ts'
import { grantedSlots } from './scripts/slots.ts'

refuseWindows()
grantedSlots()

/** A server that runs already. `scripts/scale.ts` starts one for all parts of its run. Without it, the tests build the app. */
const url = process.env['SCALE_URL']
/**
 * Each run has its own free port, so several worktrees can run the tests at the same time. The processes of the workers
 * read this file again, and they get the port from the variable.
 */
const PORT = Number((process.env['SCALE_PORT'] ??= String(await freePort())))
/** `scripts/scale.ts` runs the tests in two parts. The tests with the tag `@alone` measure frames or times. */
const part = process.env['SCALE_PART']
const ALONE = /@alone/
/** In the merge tier, only Firefox has all tests. */
const subset = process.env['SCALE_TIER'] === 'merge' ? { grep: patternOf(ENGINES) } : {}
const isSoftware = Boolean(process.env['CI'])
const nightly = isSoftware && !process.env['SCALE_FULL'] ? [/@nightly/] : []

// The processes of the workers don't check it again.
if (!url && process.env['TEST_WORKER_INDEX'] === undefined) {
  const problem = findPackageProblem()
  if (problem) throw new Error(problem)
}

/** The tests of the room with a large library. They build the app with demo data and serve the build. */
export default defineConfig({
  testDir: 'scale',
  outputDir: process.env['SCALE_RESULTS'] ?? 'node_modules/.scale/results/single',
  timeout: within(240_000, 900),
  expect: { timeout: within(20_000, 40) },
  // Without `scripts/scale.ts`, all tests run one after the other, because the frames need the whole machine.
  workers: 1,
  fullyParallel: true,
  // A flaky test is a failure. Find its cause, see `pnpm test:repeat`.
  retries: 0,
  failOnFlakyTests: true,
  // The CI has only the most important tests, see `NIGHTLY` in `scale/room.ts`, and none about the look of the room.
  grepInvert: [...nightly, ...(isSoftware ? [patternOf(NOT_IN_CI)] : []), ...(part === 'parallel' ? [ALONE] : [])],
  ...(part === 'alone' ? { grep: ALONE } : {}),
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  // Without a limit, a click on a missing element waits until the time of the whole test ends.
  use: { actionTimeout: within(30_000, 40), baseURL: url ?? `http://${HOST}:${String(PORT)}`, viewport: { width: 1150, height: 650 }, trace: isSoftware ? { mode: 'retain-on-failure', screenshots: false } : 'off' },
  projects: [
    // The tests are silent, see `scale/silent.ts`. The options also mute the browsers themselves, and they open no window.
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: launchOptions('firefox') } },
    // The engine of Safari.
    { name: 'webkit', ...subset, use: { browserName: 'webkit', launchOptions: launchOptions('webkit') } },
    {
      name: 'chromium',
      ...subset,
      // The machine of the CI has no graphics card, so it draws with the processor. A quarter of the pixels is enough there.
      use: {
        browserName: 'chromium',
        deviceScaleFactor: isSoftware ? SOFTWARE_DENSITY : 1,
        launchOptions: launchOptions('chromium', { software: isSoftware }),
      },
    },
  ],
  ...(url
    ? {}
    : {
        webServer: {
          command: `node scripts/builtApp.ts ${String(PORT)}`,
          url: `http://${HOST}:${String(PORT)}`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      }),
})
