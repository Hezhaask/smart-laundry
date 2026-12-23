import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { writeFileSync, readFileSync, readdirSync } from 'node:fs'

// Writes the list of built files into the service worker so the app shell opens without a connection.
const serviceWorker = () => ({
  name: 'service-worker', apply: 'build' as const,
  closeBundle() {
    const files = readdirSync('dist/assets').filter(f => /^index-.*\.(js|css)$|noto-sans-arabic-(arabic|latin)-wght.*woff2$/.test(f)).map(f => '/assets/' + f)
    const sw = readFileSync('public/sw.js', 'utf8').replace('/*FILES*/', files.map(f => JSON.stringify(f)).join(',')).replace('__VERSION__', Date.now().toString(36))
    writeFileSync('dist/sw.js', sw)
  },
})
export default defineConfig({ plugins: [react(), tailwind(), serviceWorker()], build: { chunkSizeWarningLimit: 900 } })
