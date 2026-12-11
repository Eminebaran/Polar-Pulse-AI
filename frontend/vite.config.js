import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /api → FastAPI (uvicorn, port 8000). Hem `npm run dev` hem `npm run preview` için.
const proxy = { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } }

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: { chunkSizeWarningLimit: 1500 }, // three.js büyük; uyarı gereksiz
})
