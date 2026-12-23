import { defineConfig } from '@playwright/test'

const PORT = Number(process.env['SCALE_PORT'] ?? 5287)
/** A server that runs already, for a quick look at one test. Without it, the tests build the app. */
const url = process.env['SCALE_URL']
const isSoftware = Boolean(process.env['CI'])

/** The tests of the room with a large library. They build the app with demo data and serve the build. */
export default defineConfig({
  testDir: 'scale',
  outputDir: 'node_modules/.scale/results',
  timeout: isSoftware ? 480_000 : 240_000,
  expect: { timeout: 20_000 },
  // The frames need the whole machine.
  workers: 1,
  // A pull request has only the most important tests, see `scale/room.ts`.
  ...(isSoftware && !process.env['SCALE_FULL'] ? { grepInvert: /@nightly/ } : {}),
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  use: { baseURL: url ?? `http://localhost:${String(PORT)}`, viewport: { width: 1150, height: 650 } },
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
          command: `vite build --outDir node_modules/.scale/app --emptyOutDir && vite preview --outDir node_modules/.scale/app --port ${String(PORT)} --strictPort`,
          env: { VITE_GATEWAY: 'demo' },
          port: PORT,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      }),
})
