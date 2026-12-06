import { createElement, useEffect, useRef, useState } from 'react'

/**
 * 浮窗里的浏览器：网页用渲染层 <webview> 嵌进来。
 * 不能用主进程的 WebContentsView——把它挂到第二个窗口，Chromium 原生合成器会持续吃内存，
 * 主进程 rss 能从 200MB 涨到几个 G，整台机器卡死（本机实测复现过）。
 */
type 网页视图 = HTMLElement & {
  loadURL(地址: string): Promise<void>
  getURL(): string
  getTitle(): string
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
  isLoading(): boolean
}

const 首页 = 'https://cn.bing.com'

function 规范化(输入: string): string {
  const 原文 = 输入.trim()
  if (!原文) return 首页
  if (/^(https?|file|about):/i.test(原文)) return 原文
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(原文)) return `https://${原文}`
  return `https://cn.bing.com/search?q=${encodeURIComponent(原文)}`
}

export function 浮窗浏览面() {
  const 框 = useRef<网页视图 | null>(null)
  const 编辑中 = useRef(false)
  const [地址栏, 设地址栏] = useState(首页)
  const [可后退, 设可后退] = useState(false)
  const [可前进, 设可前进] = useState(false)
  const [加载中, 设加载中] = useState(true)

  useEffect(() => {
    const 元素 = 框.current
    if (!元素) return
    const 同步 = () => {
      try {
        设可后退(元素.canGoBack())
        设可前进(元素.canGoForward())
        设加载中(元素.isLoading())
        const 当前 = 元素.getURL()
        if (当前 && !编辑中.current) 设地址栏(当前)
      } catch {
        // webview 还没挂好
      }
    }
    const 事件们 = ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']
    for (const 名 of 事件们) 元素.addEventListener(名, 同步)
    const 轮询 = window.setInterval(同步, 1200)
    return () => {
      for (const 名 of 事件们) 元素.removeEventListener(名, 同步)
      window.clearInterval(轮询)
    }
  }, [])

  const 调 = (动作: (元素: 网页视图) => void) => {
    const 元素 = 框.current
    if (!元素) return
    try {
      动作(元素)
    } catch {
      // 页面还没准备好
    }
  }

  const 前往 = () => {
    const 目标 = 规范化(地址栏)
    编辑中.current = false
    调((元素) => void 元素.loadURL(目标))
  }

  return (
    <div className="x-浮窗浏览面">
      <div className="x-浮窗浏览条">
        <button
          type="button"
          className="x-浮窗浏览钮"
          aria-label="后退"
          disabled={!可后退}
          onClick={() => 调((元素) => 元素.goBack())}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8.5 3 4.5 7l4 4" />
          </svg>
        </button>
        <button
          type="button"
          className="x-浮窗浏览钮"
          aria-label="前进"
          disabled={!可前进}
          onClick={() => 调((元素) => 元素.goForward())}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5.5 3 4 4-4 4" />
          </svg>
        </button>
        <button
          type="button"
          className="x-浮窗浏览钮"
          aria-label={加载中 ? '停止' : '刷新'}
          onClick={() => 调((元素) => (加载中 ? 元素.stop() : 元素.reload()))}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M11.5 7a4.5 4.5 0 1 1-1.4-3.2M11.5 1.8v2.9H8.6" />
          </svg>
        </button>
        <input
          className="x-浮窗浏览地址"
          value={地址栏}
          spellCheck={false}
          placeholder="输入网址或搜索"
          onFocus={() => {
            编辑中.current = true
          }}
          onChange={(事件) => 设地址栏(事件.target.value)}
          onBlur={() => {
            编辑中.current = false
            const 当前 = 框.current?.getURL?.() || ''
            if (当前) 设地址栏(当前)
          }}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter') 前往()
            if (事件.key === 'Escape') {
              编辑中.current = false
              const 当前 = 框.current?.getURL?.() || ''
              if (当前) 设地址栏(当前)
            }
          }}
        />
      </div>
      <div className="x-浮窗浏览视口">
        {createElement('webview', {
          ref: (元素: HTMLElement | null): void => {
            框.current = (元素 as 网页视图) || null
          },
          src: 首页,
          partition: 'persist:神识浮窗浏览',
          allowpopups: 'true',
          className: 'x-浮窗网页'
        })}
      </div>
    </div>
  )
}
