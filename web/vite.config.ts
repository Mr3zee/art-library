import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const gateway = process.env.GATEWAY_URL ?? 'http://localhost:8480'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': gateway,
    },
  },
})
