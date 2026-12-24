import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { firstPicture } from './firstPicture.ts'
import { kotlinPackage } from './scripts/kotlinPackage.ts'
import { messages } from './scripts/messages.ts'

/** The drawer of the desk shows the version (P-080). A build can give its own one. */
process.env['VITE_APP_VERSION'] ??= (JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string }).version

const gateway = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8480'

export default defineConfig({
  plugins: [
    react(),
    firstPicture(),
    kotlinPackage(),
    messages(),
  ],
  // Three.js is large, and it is in its own file with the scene.
  build: { chunkSizeWarningLimit: 2000 },
  // Neither server opens a browser.
  preview: { open: false },
  server: {
    open: false,
    proxy: {
      '/api': gateway,
    },
  },
})
