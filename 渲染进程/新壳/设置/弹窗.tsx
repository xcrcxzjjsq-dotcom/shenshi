/**
 * 设置里的二级弹窗：用于「同一组字段太多，先收起来、点开再设」的场合。
 * portal 到 body，避免被设置抽屉的 overflow 裁切；Esc 只关弹窗，不关整个设置。
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function 设置弹窗(属性: {
  开: boolean
  题: string
  说?: string
  关: () => void
  /** 底部左侧：通常是「全部恢复」这类危险/批量操作 */
  底左?: ReactNode
  /** 底部右侧：完成、保存等 */
  底右?: ReactNode
  children: ReactNode
}) {
  const 面板 = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!属性.开) return
    const 原焦点 = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const 键盘 = (事件: KeyboardEvent) => {
      if (事件.key !== 'Escape') return
      事件.preventDefault()
      事件.stopPropagation()
      属性.关()
    }
    window.addEventListener('keydown', 键盘, true)
    // 打开后把焦点放进弹窗，Tab 不会跑到抽屉背后的内容
    const 定时 = window.setTimeout(() => 面板.current?.focus(), 30)
    return () => {
      window.removeEventListener('keydown', 键盘, true)
      window.clearTimeout(定时)
      if (原焦点?.isConnected) window.requestAnimationFrame(() => 原焦点.focus())
    }
  }, [属性.开])

  if (!属性.开) return null

  return createPortal(
    <div
      className="x-设弹遮罩"
      role="presentation"
      onMouseDown={(事件) => {
        if (事件.target === 事件.currentTarget) 属性.关()
      }}
    >
      <div className="x-设弹" role="dialog" aria-modal="true" aria-label={属性.题} tabIndex={-1} ref={面板}>
        <header className="x-设弹头">
          <div className="x-设弹题文">
            <h2 className="x-设弹题">{属性.题}</h2>
            {属性.说 ? <p className="x-设弹说">{属性.说}</p> : null}
          </div>
          <button type="button" className="x-设弹关" aria-label="关闭" onClick={属性.关}>✕</button>
        </header>
        <div className="x-设弹身">{属性.children}</div>
        {属性.底左 || 属性.底右 ? (
          <footer className="x-设弹脚">
            <div>{属性.底左}</div>
            <div className="x-设弹脚右">{属性.底右}</div>
          </footer>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
