import type { Extension } from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { markdown } from '@codemirror/lang-markdown'

/**
 * 按文件扩展名选择 CodeMirror 语言。
 *
 * 这里只负责“看得懂”的语法高亮和括号结构；类型、补全、诊断仍然走
 * 主进程的 TypeScript 语义服务或后续 LSP 适配器，避免把语言能力
 * 绑死在编辑器内核上。
 */
export function 取语言扩展(路径: string): Extension {
  const 小写 = 路径.toLowerCase()
  const 扩展 = 小写.includes('.') ? 小写.slice(小写.lastIndexOf('.') + 1) : ''
  if (扩展 === 'ts' || 扩展 === 'mts' || 扩展 === 'cts') {
    return javascript({ typescript: true })
  }
  if (扩展 === 'tsx') return javascript({ typescript: true, jsx: true })
  if (扩展 === 'js' || 扩展 === 'mjs' || 扩展 === 'cjs') return javascript()
  if (扩展 === 'jsx') return javascript({ jsx: true })
  if (扩展 === 'json' || 扩展 === 'jsonc') return json()
  if (扩展 === 'css' || 扩展 === 'scss' || 扩展 === 'less') return css()
  if (扩展 === 'html' || 扩展 === 'htm' || 扩展 === 'xhtml') return html()
  if (扩展 === 'md' || 扩展 === 'markdown' || 扩展 === 'mdx') return markdown()
  return []
}
