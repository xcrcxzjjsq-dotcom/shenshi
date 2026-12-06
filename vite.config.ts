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
        // Vite 8 的打包器换成了 Rolldown：manualChunks 只接受函数，传对象会直接报
        // 「Expected Function but received Object」。分组意图保持不变。
        manualChunks: (标识: string) => {
          if (!标识.includes('node_modules')) return undefined
          const 规整 = 标识.replace(/\\/g, '/')
          if (/node_modules\/react-dom\//.test(规整) || /node_modules\/react\//.test(规整)) return 'react'
          if (/react-markdown|remark-gfm/.test(规整)) return 'markdown'
          return undefined
        }
      }
    }
  }
})
