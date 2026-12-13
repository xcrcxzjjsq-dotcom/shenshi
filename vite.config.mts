import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const 项目根 = path.dirname(fileURLToPath(import.meta.url))

/**
 * 只在生产构建里注入 CSP。
 *
 * 开发态 Vite 会注入内联的 react-refresh 预置脚本，写死 script-src 'self' 会把它挡掉；
 * 生产包没有内联脚本，用 'self' 就能收紧到只跑打包产物。
 * 图片/媒体放行 https、blob、data：模型输出里的外链图、语音试听、附件预览都走这些源。
 */
const 内容安全策略 = [
  "default-src 'self'",
  "script-src 'self'",
  // React 的 style={{...}} 是内联样式属性，style-src 不给 'unsafe-inline' 会整片失效
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http://127.0.0.1:*",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  // 结果区用 iframe 加载 data:application/pdf；禁止 data/blob 会让生产包 PDF 预览被 CSP 拦截
  "frame-src 'self' data: blob:"
].join('; ')

const 注入内容安全策略 = {
  name: '注入内容安全策略',
  apply: 'build' as const,
  transformIndexHtml(html: string): string {
    const 标签 = `    <meta http-equiv="Content-Security-Policy" content="${内容安全策略}" />\n`
    return html.includes('Content-Security-Policy') ? html : html.replace('  </head>', `${标签}  </head>`)
  }
}

export default defineConfig({
  root: path.join(项目根, '渲染进程'),
  base: './',
  plugins: [react(), 注入内容安全策略],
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
          // CodeMirror 只在打开文件时加载；按内核、语言包、解析器拆开，
          // 避免单个 600 kB 编辑器块触发体积告警，也让语言包可独立缓存。
          if (/node_modules\/@codemirror\/lang-/.test(规整)) return 'codemirror-lang'
          if (/node_modules\/@codemirror\//.test(规整)) return 'codemirror-core'
          if (/node_modules\/@lezer\//.test(规整)) return 'lezer'
          return undefined
        }
      }
    }
  }
})
