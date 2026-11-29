import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const 项目根 = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root: path.join(项目根, '渲染进程'),
  base: './',
  plugins: [react()],
  server: {
    port: 5273,
    strictPort: true,
    host: '127.0.0.1'
  },
  build: {
    outDir: path.join(项目根, 'dist-renderer'),
    emptyOutDir: true,
    target: 'chrome120',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          markdown: ['react-markdown', 'remark-gfm']
        }
      }
    }
  }
})
