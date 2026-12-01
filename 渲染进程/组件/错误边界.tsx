import React, { type ReactNode } from 'react'
import { 转中文错误 } from '../../共享/中文错误'

interface 属性 {
  children: ReactNode
}

interface 状态 {
  错误: Error | null
}

/**
 * 全局界面错误边界。
 * Electron 里任何单个面板的渲染异常都不应该把整个窗口变成白屏。
 * 配色跟随 v2 外观：深色 / 浅色各一套，按钮走 --主色 令牌。
 */
export class 错误边界 extends React.Component<属性, 状态> {
  state: 状态 = { 错误: null }

  static getDerivedStateFromError(错误: Error): 状态 {
    return { 错误 }
  }

  componentDidCatch(错误: Error, 信息: React.ErrorInfo): void {
    console.error('神识 界面渲染异常', 错误, 信息.componentStack)
    try {
      void window.小M?.开放爪?.导出诊断事件('ui.render.error', {
        消息: 错误.message,
        栈: String(错误.stack ?? '').slice(0, 3000),
        组件栈: String(信息.componentStack ?? '').slice(0, 3000)
      })
    } catch {
      // 诊断不可用时只保留本地控制台记录
    }
  }

  render(): ReactNode {
    if (this.state.错误) {
      let 深色 = false
      try {
        深色 = document.documentElement.dataset.外观 === '深色'
      } catch {
        深色 = false
      }
      return (
        <div
          role="alert"
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            boxSizing: 'border-box',
            background: 深色 ? '#070b10' : '#f1f4f7',
            color: 深色 ? '#dcebf2' : '#16202b',
            fontFamily: '"SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", Roboto, sans-serif',
            fontSize: 13,
            lineHeight: 1.5385
          }}
        >
          <div
            style={{
              width: 'min(560px, 100%)',
              border: `1px solid ${深色 ? '#1c2836' : '#e3e8ec'}`,
              borderRadius: 16,
              padding: '28px 30px',
              background: 深色 ? '#101821' : '#fff',
              boxShadow: 深色 ? '0 18px 50px rgba(0,0,0,.4)' : '0 18px 50px rgba(15, 23, 42, 0.08)'
            }}
          >
            <div style={{ fontSize: 13, lineHeight: '16px', color: 深色 ? '#93a9b6' : '#526673', letterSpacing: 0 }}>神识 · 界面保护</div>
            <h2 style={{ margin: '10px 0 8px', fontSize: 20, lineHeight: 1.4, fontWeight: 600 }}>界面加载异常</h2>
            <p style={{ margin: '0 0 18px', fontSize: 13, lineHeight: '20px', color: 深色 ? '#93a9b6' : '#526673' }}>
              某个面板在运行时抛出了错误，应用已拦截，没有让窗口变成空白。可以重新加载；若反复出现，请把下面的信息发给开发者。
            </p>
            <pre
              style={{
                margin: 0,
                padding: '12px 14px',
                borderRadius: 10,
                background: 深色 ? '#16202b' : '#f6f9fb',
                color: 深色 ? '#93a9b6' : '#526673',
                fontFamily: '"JetBrains Mono", "SF Mono", Monaco, Consolas, monospace',
                fontSize: 12,
                lineHeight: 1.5,
                maxHeight: 180,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word'
              }}
            >
              {转中文错误(this.state.错误.message)}
            </pre>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  border: 0,
                  borderRadius: 10,
                  padding: '10px 18px',
                  background: 'var(--主色, #0e7f9a)',
                  color: 'var(--主色反, #fff)',
                  fontSize: 13,
                  lineHeight: '20px',
                  fontWeight: 500,
                  cursor: 'pointer'
                }}
              >
                重新加载
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
