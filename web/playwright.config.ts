import { defineConfig } from '@playwright/test'

const PORT = 5287

/** The test of the visuals with a large library. It builds the app with demo data and serves the build. */
export default defineConfig({
  testDir: 'scale',
  outputDir: 'node_modules/.scale/results',
  timeout: 180_000,
  // The frame times need the whole machine.
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  use: { baseURL: `http://localhost:${String(PORT)}`, browserName: 'chromium' },
  webServer: {
    command: `vite build --outDir node_modules/.scale/app --emptyOutDir && vite preview --outDir node_modules/.scale/app --port ${String(PORT)} --strictPort`,
    env: { VITE_GATEWAY: 'demo' },
    port: PORT,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
