import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { firstPicture } from './firstPicture.ts'
import { kotlinPackage } from './scripts/kotlinPackage.ts'
import { messages } from './scripts/messages.ts'
import { preloadRoom } from './scripts/preloadRoom.ts'

/** The drawer of the desk shows the version (P-080). A build can give its own one. */
process.env['VITE_APP_VERSION'] ??= (JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string }).version

const gateway = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8480'

export default defineConfig({
  plugins: [
    react(),
    firstPicture(),
    kotlinPackage(),
    preloadRoom(),
    messages(),
  ],
  build: {
    // `chunks.test.ts` has a limit for each file.
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // A browser keeps a file until its name changes. three.js and the Kotlin code change less often than the room.
          includeDependenciesRecursively: false,
          groups: [
            { name: 'client', test: /art-library-client/, priority: 2 },
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\//, priority: 1 },
            { name: 'three', test: /node_modules\/.*\.m?js$/ },
            // The entry, the engine, and each room read the same tokens.
            // What the engine, the rooms, and the later scripts have in common. Without it, each combination of them gets a small script.
            { name: 'parts', test: /\/src\/(world|sound)\/.*\.tsx?$/, minShareCount: 2 },
            { name: 'design', test: /\/src\/design\/.*\.(ts|json)$/ },
          ],
        },
      },
    },
  },
  // Neither server opens a browser.
  preview: { open: false },
  server: {
    open: false,
    proxy: {
      '/api': gateway,
    },
  },
})
