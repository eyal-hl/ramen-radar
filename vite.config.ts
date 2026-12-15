import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// One command runs everything: the Cloudflare plugin runs the real Worker, database and photo bucket on this computer.
export default defineConfig({ plugins: [react(), cloudflare()] })
