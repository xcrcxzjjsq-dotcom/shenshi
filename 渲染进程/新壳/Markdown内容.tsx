import { isValidElement, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { 复制到剪贴板 } from './壳工具'

/**
 * 所有 Markdown 页面共用的代码块与链接：
 * - 代码块保留语言标签、一键复制；对话内传入 on引用 时额外显示“引用”；
 * - 链接一律新窗口打开并切断 opener，避免第三方页面拿到窗口引用。
 * 浏览页、浮窗与对话正文必须走同一套，不能各页各写一份默认渲染。
 */
export function 安全链接(属性: { href?: string; title?: string; children?: ReactNode }) {
  return (
    <a href={属性.href} title={属性.title} target="_blank" rel="noreferrer noopener">
      {属性.children}
    </a>
  )
}

export function 代码块(属性: { children?: ReactNode; on引用?: (文本: string) => void }) {
  const [已复制, 设已复制] = useState(false)
  const 子 = 属性.children
  let 原文 = ''
  let 语言 = ''
  if (isValidElement<{ children?: ReactNode; className?: string }>(子)) {
    原文 = String(子.props.children ?? '').replace(/\n$/, '')
    语言 = String(子.props.className || '').replace(/^language-/, '')
  }
  const 复制 = async () => {
    if (!原文) return
    const 成 = await 复制到剪贴板(原文)
    if (!成) return
    设已复制(true)
    window.setTimeout(() => 设已复制(false), 1600)
  }
  return (
    <div className="x-码块">
      <div className="x-码头">
        <span className="x-码语言">{语言 || '代码'}</span>
        <div className="x-码头作">
          {属性.on引用 ? (
            <button type="button" className="x-码引用" onClick={() => 属性.on引用?.(原文)} aria-label="引用到对话">引用</button>
          ) : null}
          <button type="button" className="x-码复制" onClick={() => void 复制()} aria-label="复制代码块">
            {已复制 ? '已复制' : '复制'}
          </button>
        </div>
      </div>
      <pre>{子}</pre>
    </div>
  )
}

/** 流式回答里代码围栏可能还没闭合，先临时补齐，避免半截代码闪成普通文本。 */
export function 补齐流式围栏(文本: string): string {
  const 围栏数 = (文本.match(/```/g) || []).length
  return 围栏数 % 2 === 1 ? `${文本}\n\`\`\`` : 文本
}

/** 统一 Markdown 正文：浏览页、浮窗、对话都走同一套安全链接与代码块。 */
export function Markdown文本(属性: { 文本: string; on引用?: (文本: string) => void }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: 安全链接,
        pre: ({ children }) => <代码块 on引用={属性.on引用}>{children}</代码块>
      }}
    >
      {补齐流式围栏(属性.文本)}
    </ReactMarkdown>
  )
}
