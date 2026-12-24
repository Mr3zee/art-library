import { createServer, type AddressInfo } from 'node:net'
import { defineConfig } from '@playwright/test'
import { ENGINES } from './scale/engines.ts'
import { findPackageProblem } from './scripts/kotlinPackage.ts'

/** `localhost` has two addresses. A test server of a Gradle build can have the same port on the other one, and then it gets the requests. */
const HOST = '127.0.0.1'

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, HOST, () => {
      const { port } = server.address() as AddressInfo
      server.close(() => { resolve(port) })
    })
  })

/** A server that runs already, for a quick look at one test. Without it, the tests build the app. */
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
const subset = process.env['SCALE_TIER'] === 'merge' ? { grep: ENGINES } : {}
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
  outputDir: 'node_modules/.scale/results',
  timeout: isSoftware ? 480_000 : 240_000,
  expect: { timeout: 20_000 },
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
  use: { actionTimeout: isSoftware ? 120_000 : 30_000, baseURL: url ?? `http://${HOST}:${String(PORT)}`, viewport: { width: 1150, height: 650 } },
  projects: [
    // The tests are silent, see `scale/silent.ts`. These options also mute the browsers themselves.
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } },
    // The engine of Safari. It has no option for the volume.
    { name: 'webkit', ...subset, use: { browserName: 'webkit' } },
    {
      name: 'chromium',
      ...subset,
      // The machine of the CI has no graphics card, so it draws with the processor. A quarter of the pixels is enough there.
      use: {
        browserName: 'chromium',
        deviceScaleFactor: isSoftware ? 0.5 : 1,
        ...(isSoftware ? {} : { channel: 'chromium' }),
        launchOptions: { args: ['--mute-audio', '--ignore-gpu-blocklist', ...(isSoftware ? ['--enable-unsafe-swiftshader'] : ['--enable-gpu'])] },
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
