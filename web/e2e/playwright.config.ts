import { availableParallelism } from 'node:os'
import { defineConfig } from '@playwright/test'
import { CARD_ARGS, SOFTWARE_ARGS } from '../scripts/browserArgs.ts'

const url = process.env['E2E_URL']
if (!url) throw new Error('The user stories need an instance. Run tools/e2e.sh, or set E2E_URL to the address of a test instance that runs already.')
/** The address of the same instance behind a proxy with TLS. Then only the checks of this setup run. */
const https = process.env['E2E_HTTPS_URL']
/** The instance has no accounts, so the story of the first reader comes first. */
const isNew = Boolean(process.env['E2E_NEW'])
const isSoftware = Boolean(process.env['CI'])

const firefox = { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } as const
const webkit = { browserName: 'webkit' } as const
const chromium = { browserName: 'chromium', ...(isSoftware ? {} : { channel: 'chromium' }), launchOptions: { args: isSoftware ? SOFTWARE_ARGS : CARD_ARGS } } as const
const stories = { testIgnore: ['first.spec.ts', 'https.spec.ts'], dependencies: isNew ? ['first'] : [] }
/** The stories that depend on the engine: cookies, storage, uploads, the focus, and the policy of the page. */
const engine = { ...stories, grep: /@engine/ }

/** The user stories on a real instance. `tools/e2e.sh` starts one and removes it. */
export default defineConfig({
  testDir: '.',
  outputDir: '../node_modules/.e2e/results',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: Number(process.env['E2E_WORKERS'] ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))),
  fullyParallel: true,
  // A flaky story is a failure. Find its cause.
  retries: 0,
  forbidOnly: isSoftware,
  reporter: 'list',
  use: { actionTimeout: 20_000, baseURL: url, viewport: { width: 1150, height: 650 }, trace: 'retain-on-failure' },
  projects: https
    ? [
        { name: 'https-firefox', testMatch: 'https.spec.ts', use: firefox },
        { name: 'https-webkit', testMatch: 'https.spec.ts', use: webkit },
        { name: 'https-chromium', testMatch: 'https.spec.ts', use: chromium },
      ]
    : [
        ...(isNew ? [{ name: 'first', testMatch: 'first.spec.ts', use: firefox }] : []),
        { name: 'firefox', ...stories, use: firefox },
        { name: 'webkit', ...engine, use: webkit },
        { name: 'chromium', ...engine, use: chromium },
      ],
})
