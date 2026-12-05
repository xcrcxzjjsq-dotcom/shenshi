import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'

/**
 * 统一确认框：替代原生 window.confirm。
 *
 * 原生 confirm 会阻塞渲染进程（流式输出时打字机效果停住）、无法跟随主题、
 * 按钮文案也不可定制。这里用一个应用级宿主 + 命令式 API 实现同样的调用手感：
 *   if (!(await 确认('删除该条目？', { 危险: true, 确认文字: '删除' }))) return
 * 调用方不需要 hooks，也不需要包 Provider。
 */

export interface 确认选项 {
  /** 补充说明，显示在标题下方 */
  说明?: string
  确认文字?: string
  取消文字?: string
  /** 危险操作：确认按钮用红色，默认焦点放在「取消」，避免回车误确认 */
  危险?: boolean
  /** 超时毫秒：超时后自动取消（默认不超时） */
  超时毫秒?: number
}

interface 待决 {
  id: number
  标题: string
  选项: 确认选项
  解决: (值: boolean) => void
  超时id?: number
}

let 序号 = 0
let 当前: 待决 | null = null
const 队列: 待决[] = []
const 订阅者们 = new Set<() => void>()

function 通知(): void {
  订阅者们.forEach((项) => 项())
}

/** 弹出确认框；用户确认返回 true，取消/关闭返回 false */
export function 确认(标题: string, 选项: 确认选项 = {}): Promise<boolean> {
  return new Promise((解决) => {
    const 项: 待决 = { id: ++序号, 标题, 选项, 解决 }
    if (选项.超时毫秒 && 选项.超时毫秒 > 0) {
      项.超时id = window.setTimeout(() => 答复(false), 选项.超时毫秒)
    }
    if (当前) {
      队列.push(项)
      return
    }
    当前 = 项
    通知()
  })
}

function 答复(值: boolean): void {
  const 项 = 当前
  if (!项) return
  if (项.超时id) { window.clearTimeout(项.超时id); 项.超时id = undefined }
  当前 = 队列.shift() ?? null
  项.解决(值)
  通知()
}

/** 应用根节点挂一次即可；多条确认会自动排队，逐条展示 */
export function 确认框宿主(): ReactElement | null {
  const [, 强刷] = useState(0)
  useEffect(() => {
    const 更新 = () => 强刷((值) => 值 + 1)
    订阅者们.add(更新)
    return () => {
      订阅者们.delete(更新)
    }
  }, [])
  const 编号 = 当前?.id ?? 0
  const 框引用 = useRef<HTMLElement | null>(null)
  const 前编号 = useRef(0)
  useEffect(() => {
    if (!编号) return
    const 前焦点 = document.activeElement as HTMLElement | null
    const 可聚焦 = (): HTMLElement[] => {
      const 框 = 框引用.current
      if (!框) return []
      const 候选 = 框.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      return Array.from(候选).filter((项) => 项.getClientRects().length > 0)
    }
    const 按键 = (事件: KeyboardEvent) => {
      if (事件.key === 'Escape') {
        事件.preventDefault()
        事件.stopPropagation()
        答复(false)
        return
      }
      // 焦点陷阱：Tab / Shift+Tab 只在确认框内部循环，不能把焦点交回背后的页面
      if (事件.key !== 'Tab') return
      const 们 = 可聚焦()
      if (!们.length) return
      const 首 = 们[0]
      const 末 = 们[们.length - 1]
      const 当前焦点 = document.activeElement as HTMLElement | null
      if (!当前焦点 || !框引用.current?.contains(当前焦点)) {
        事件.preventDefault()
        首.focus()
        return
      }
      if (!事件.shiftKey && 当前焦点 === 末) {
        事件.preventDefault()
        首.focus()
      } else if (事件.shiftKey && 当前焦点 === 首) {
        事件.preventDefault()
        末.focus()
      }
    }
    window.addEventListener('keydown', 按键, true)
    return () => {
      window.removeEventListener('keydown', 按键, true)
      // 仅在确认框真正关闭（编号归零）时才把焦点还给打开前的控件；
      // 队列推进时编号变化不清焦点，避免新对话框打开瞬间焦点被抢回旧 opener
      if (前编号.current !== 0 && 编号 === 0 && 前焦点 && typeof 前焦点.focus === 'function') {
        前焦点.focus()
      }
      前编号.current = 编号
    }
  }, [编号])
  const 项 = 当前
  if (!项) return null
  return (
    <div className="x-确认罩" role="presentation" data-弹层="是" onMouseDown={() => 答复(false)}>
      <section
        ref={框引用}
        className="x-确认框"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="x-确认题"
        onMouseDown={(事件) => 事件.stopPropagation()}
      >
        <strong className="x-确认题" id="x-确认题">
          {项.标题}
        </strong>
        {项.选项.说明 ? <p className="x-确认文">{项.选项.说明}</p> : null}
        <div className="x-确认钮">
          <button type="button" className="x-按钮" autoFocus={项.选项.危险 === true} onClick={() => 答复(false)}>
            {项.选项.取消文字 || '取消'}
          </button>
          <button
            type="button"
            className="x-按钮"
            data-危险={项.选项.危险 ? '是' : undefined}
            autoFocus={项.选项.危险 !== true}
            onClick={() => 答复(true)}
          >
            {项.选项.确认文字 || '确定'}
          </button>
        </div>
      </section>
    </div>
  )
}
