import { lazy, Suspense, useEffect } from 'react'
import { 浮窗浏览面 } from './浏览器浮窗'
import { 提示 } from '../组件/提示框'
import { 载入占位 } from './状态块'
import './样式层.css'
import './页浮窗.css'

const 悬赏面 = lazy(() => import('./悬赏页').then((模块) => ({ default: 模块.悬赏面 })))
const 工作台面 = lazy(() => import('./工作台').then((模块) => ({ default: 模块.工作台面 })))
const 能力面 = lazy(() => import('./资源页').then((模块) => ({ default: 模块.能力面 })))
const 知识库面 = lazy(() => import('./知识库页').then((模块) => ({ default: 模块.知识库面 })))
const 编码面 = lazy(() => import('./编码').then((模块) => ({ default: 模块.编码面 })))

/** 能在独立窗口里打开的页面（标题要和主进程 页面浮窗.ts 里的可浮页面一致） */
const 标题表: Record<string, string> = {
  知识库: '知识库',
  任务域: '任务',
  能力: '能力市场',
  工作台: '运行记录',
  编码: '编码',
  浏览器: '浏览器'
}

function 取页面(): string {
  try {
    return new URLSearchParams(window.location.search).get('面') || ''
  } catch {
    return ''
  }
}

/**
 * 页面浮窗：把单个主页面放进一个独立小窗里，标题条能拖动、能最小化、能关闭。
 * 会话相关的动作（点产物跳到会话）不在浮窗里做，统一回主窗口。
 * 浏览器页自己就是一个小浏览器：原生网页层由主进程挂到这个窗口上，跟主窗互不干扰。
 */
export function 页浮窗应用() {
  const 页面 = 取页面()
  const 标题 = 标题表[页面] || '神识'
  const 回主窗 = () => 提示('会话请在主窗口里打开')

  // 标题条自绘拖动：pointerdown 开始、pointerup / 失焦结束（原生 drag 区在部分机器上拖不动）
  useEffect(() => {
    const 停 = () => void window.神识.系统.窗口控制.停止拖动().catch(() => undefined)
    window.addEventListener('pointerup', 停)
    window.addEventListener('pointercancel', 停)
    window.addEventListener('blur', 停)
    return () => {
      window.removeEventListener('pointerup', 停)
      window.removeEventListener('pointercancel', 停)
      window.removeEventListener('blur', 停)
    }
  }, [])

  return (
    <div className="x-页浮窗">
      <header
        className="x-页浮窗头"
        onPointerDown={(事件) => {
          if (事件.button !== 0) return
          if ((事件.target as HTMLElement).closest('button')) return
          void window.神识.系统.窗口控制.开始拖动().catch(() => undefined)
        }}
      >
        <span className="x-页浮窗题">{标题}</span>
        <button
          type="button"
          className="x-页浮窗钮"
          aria-label="最小化浮窗"
          title="最小化"
          onClick={() => void window.神识.系统.窗口控制.最小化().catch(() => undefined)}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M2.5 6h7" />
          </svg>
        </button>
        <button
          type="button"
          className="x-页浮窗钮"
          aria-label="关闭浮窗"
          title="关闭"
          onClick={() => window.close()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="m2 2 8 8M10 2 2 10" />
          </svg>
        </button>
      </header>
      <div className={`x-页浮窗体${页面 === '浏览器' ? ' x-页浮窗体-满' : ''}`}>
        <Suspense fallback={<载入占位 标题="正在载入页面…" />}>
        {页面 === '知识库' ? (
          <知识库面
            on打开会话={回主窗}
            on去设置页={() => 提示('设置请在主窗口里打开')}
          />
        ) : 页面 === '任务域' ? (
          <悬赏面 on打开会话={回主窗} />
        ) : 页面 === '能力' ? (
          <能力面 on打开会话={回主窗} />
        ) : 页面 === '工作台' ? (
          <工作台面 on打开会话={回主窗} />
        ) : 页面 === '编码' ? (
          <编码面 />
        ) : 页面 === '浏览器' ? (
          <浮窗浏览面 />
        ) : (
          <div className="x-页浮窗空">这个页面还不支持独立浮窗</div>
        )}
        </Suspense>
      </div>
    </div>
  )
}
