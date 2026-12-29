import { defineConfig } from '@playwright/test'
import { launchOptions, refuseWindows } from '../scripts/browserArgs.ts'
import { grantedSlots } from '../scripts/slots.ts'
import { printsEachTest } from '../scale/reporters.ts'

refuseWindows()

const url = process.env['E2E_URL']
if (!url) throw new Error('The user stories need an instance. Run tools/e2e.sh, or set E2E_URL to the address of a test instance that runs already.')
/** The address of the same instance behind a proxy with TLS. Then only the checks of this setup run. */
const https = process.env['E2E_HTTPS_URL']
/** The instance has no accounts, so the story of the first reader comes first. */
const isNew = Boolean(process.env['E2E_NEW'])
const isSoftware = Boolean(process.env['CI'])

const firefox = { browserName: 'firefox', launchOptions: launchOptions('firefox') } as const
const webkit = { browserName: 'webkit', launchOptions: launchOptions('webkit') } as const
const chromium = { browserName: 'chromium', launchOptions: launchOptions('chromium', { software: isSoftware }) } as const
const stories = { testIgnore: ['first.spec.ts', 'https.spec.ts'], dependencies: isNew ? ['first'] : [] }
/** The stories that depend on the engine: cookies, storage, uploads, the focus, and the policy of the page. */
const engine = { ...stories, grep: /@engine/ }

/** The user stories on a real instance. `tools/e2e.sh` starts one and removes it. */
export default defineConfig({
  testDir: '.',
  // Playwright empties this directory at its start. So the run behind the proxy must not delete the traces of the stories.
  outputDir: `../node_modules/.e2e/results/${https ? 'https' : 'http'}`,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: grantedSlots(),
  fullyParallel: true,
  // A flaky story is a failure. Find its cause.
  retries: 0,
  forbidOnly: isSoftware,
  reporter: printsEachTest ? 'list' : [['dot'], ['../scale/quiet.ts']],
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
