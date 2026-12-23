import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { nightRoom } from './nightRoom.ts'
import { kotlinPackage } from './scripts/kotlinPackage.ts'

const gateway = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8480'

export default defineConfig({
  plugins: [
    react(),
    nightRoom(),
    kotlinPackage(),
  ],
  // Three.js is large, and it is in its own file with the scene.
  build: { chunkSizeWarningLimit: 2000 },
  server: {
    proxy: {
      '/api': gateway,
    },
  },
})
