import { defineConfig } from '@playwright/test'
import { CARD_ARGS, SOFTWARE_ARGS, SOFTWARE_DENSITY } from './scripts/browserArgs.ts'
import { findPackageProblem } from './scripts/kotlinPackage.ts'
import { freePort, HOST } from './scripts/serveRoom.ts'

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
const isSoftware = Boolean(process.env['CI'])
/**
 * The time of one frame in milliseconds, on a computer without a graphics card. `scripts/scale.ts` measures it at the start. A
 * motion has a number of frames, so the time limits have one too. They are still limits: a book that never opens is a failure.
 */
const frameMs = Math.min(1500, Number(process.env['SCALE_FRAME_MS'] ?? 0))
const within = (milliseconds: number, frames: number) => Math.round(milliseconds + frames * frameMs)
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
  timeout: within(240_000, 300),
  expect: { timeout: within(20_000, 40) },
  // Without `scripts/scale.ts`, all tests run one after the other, because the frames need the whole machine.
  workers: 1,
  fullyParallel: true,
  // A flaky test is a failure. Find its cause, see `pnpm test:repeat`.
  retries: 0,
  failOnFlakyTests: true,
  // A pull request has only the most important tests, see `scale/room.ts`.
  grepInvert: [...nightly, ...(part === 'parallel' ? [ALONE] : [])],
  ...(part === 'alone' ? { grep: ALONE } : {}),
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  // Without a limit, a click on a missing element waits until the time of the whole test ends.
  use: { actionTimeout: within(30_000, 40), baseURL: url ?? `http://${HOST}:${String(PORT)}`, viewport: { width: 1150, height: 650 }, trace: isSoftware ? { mode: 'retain-on-failure', screenshots: false } : 'off' },
  projects: [
    // The tests are silent, see `scale/silent.ts`. These options also mute the browsers themselves.
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } },
    // The engine of Safari. It has no option for the volume.
    { name: 'webkit', use: { browserName: 'webkit' } },
    {
      name: 'chromium',
      // The machine of the CI has no graphics card, so it draws with the processor. A quarter of the pixels is enough there.
      use: {
        browserName: 'chromium',
        deviceScaleFactor: isSoftware ? SOFTWARE_DENSITY : 1,
        ...(isSoftware ? {} : { channel: 'chromium' }),
        launchOptions: { args: isSoftware ? SOFTWARE_ARGS : CARD_ARGS },
      },
    },
  ],
  ...(url
    ? {}
    : {
        webServer: {
          command: `node_modules/.bin/vite build --outDir node_modules/.scale/app --emptyOutDir && node_modules/.bin/vite preview --outDir node_modules/.scale/app --host ${HOST} --port ${String(PORT)} --strictPort`,
          env: { VITE_GATEWAY: 'demo' },
          url: `http://${HOST}:${String(PORT)}`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      }),
})
