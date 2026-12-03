import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'

/**
 * 全局轻量提示（Toast）。
 *
 * 页面不再各自维护一套「提示文本 + 提示级别」状态：成功/失败/说明统一从这里出，
 * 自动消失、同文案去重、最多同时 4 条，出错信息停留更久且可手动关闭。
 *
 * 到期时间写在条目上，由宿主组件按最早到期时间定时清理，并在窗口重新可见时补一次清扫：
 * 不再依赖散落在模块里的计时器句柄，窗口后台节流或重复提示都不会留下常驻提示条。
 *
 *   import { 提示, 反馈提示 } from '../组件/提示框'
 *   提示('已复制到剪贴板', '成')
 *   反馈提示(错误文本(错误))   // 按文案自动分级
 */

export type 提示级别 = '成' | '信' | '错'

interface 提示项 {
  id: number
  文本: string
  级别: 提示级别
  /** 绝对到期时间；即使定时器丢失，宿主也能据此清理 */
  到期: number
}

let 序号 = 0
let 项们: 提示项[] = []
const 监听们 = new Set<() => void>()

function 通知(): void {
  监听们.forEach((项) => 项())
}

function 移除(id: number): void {
  const 新 = 项们.filter((项) => 项.id !== id)
  if (新.length === 项们.length) return
  项们 = 新
  通知()
}

/** 清掉所有已到期的提示；宿主的定时器与可见性变化都会调用 */
function 清理到期(): void {
  const 现在 = Date.now()
  const 保留 = 项们.filter((项) => 项.到期 > 现在)
  if (保留.length === 项们.length) return
  项们 = 保留
  通知()
}

/** 弹出一条提示；同一文案重复触发时只刷新显示，不堆叠 */
export function 提示(文本: string, 级别: 提示级别 = '信'): void {
  const 值 = String(文本 ?? '').trim()
  if (!值) return
  项们 = 项们.filter((项) => !(项.文本 === 值 && 项.级别 === 级别))
  const 时长 = 级别 === '错' ? 5200 : 2600
  const 项: 提示项 = { id: ++序号, 文本: 值, 级别, 到期: Date.now() + 时长 }
  项们 = [...项们, 项].slice(-4)
  通知()
}

/** 兼容旧的「先设文本、再设级别」写法：级别改为按文案推断，调用方无需调整顺序 */
export function 反馈提示(文本: string): void {
  const 值 = String(文本 ?? '').trim()
  if (!值) return
  if (/失败|错误|不可用|无法|不能为空|不存在|拒绝|异常|未能/.test(值)) 提示(值, '错')
  else if (/^已|成功|完成|导入|保存|复制/.test(值)) 提示(值, '成')
  else 提示(值, '信')
}

/** 应用根节点挂一次即可 */
export function 提示宿主(): ReactElement | null {
  const [版本, 强刷] = useState(0)
  useEffect(() => {
    const 更新 = () => 强刷((值) => 值 + 1)
    监听们.add(更新)
    return () => {
      监听们.delete(更新)
    }
  }, [])

  useEffect(() => {
    if (!项们.length) return
    const 最早 = Math.min(...项们.map((项) => 项.到期))
    const 定时 = window.setTimeout(清理到期, Math.max(0, 最早 - Date.now()) + 20)
    // 兜底巡检：定时器被节流/覆盖时，最多 1 秒内也会清掉到期提示
    const 巡 = window.setInterval(清理到期, 1000)
    const 可见时 = () => {
      if (!document.hidden) 清理到期()
    }
    document.addEventListener('visibilitychange', 可见时)
    return () => {
      window.clearTimeout(定时)
      window.clearInterval(巡)
      document.removeEventListener('visibilitychange', 可见时)
    }
  }, [版本])

  if (!项们.length) return null
  return (
    <div className="x-提示层" role="status" aria-live="polite">
      {项们.map((项) => (
        <div key={项.id} className="x-提示条" data-态={项.级别} role={项.级别 === '错' ? 'alert' : undefined}>
          <span className="x-提示徽" aria-hidden="true">
            {项.级别 === '错' ? '!' : 项.级别 === '成' ? '✓' : 'i'}
          </span>
          <span className="x-提示文">{项.文本}</span>
          <button type="button" className="x-提示关闭" aria-label="关闭提示" onClick={() => 移除(项.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
