import { useEffect, useState } from 'react'
import { 桥 } from '../接口/桥接'
import type { 任务状态事件 } from '../../共享/类型'

export interface 任务通知提示属性 {
  on查看: (runId: string) => void
}

interface 提示项 extends 任务状态事件 {
  id: string
}

/** 系统通知的界面内补充：主窗口在前台时也能立刻看到任务终态。 */
export function 任务通知提示({ on查看 }: 任务通知提示属性) {
  const [项们, 设项们] = useState<提示项[]>([])

  useEffect(() => {
    const 停 = 桥.事件.任务状态((事件) => {
      if (!事件?.通知键) return
      设项们((旧) => {
        if (旧.some((项) => 项.通知键 === 事件.通知键)) return 旧
        const 新项: 提示项 = { ...事件, id: `${事件.通知键}-${Date.now()}` }
        const 结果 = [...旧, 新项].slice(-3)
        window.setTimeout(() => {
          设项们((现) => 现.filter((项) => 项.id !== 新项.id))
        }, 6500)
        return 结果
      })
    })
    return 停
  }, [])

  if (!项们.length) return null
  return (
    <div className="x-任务通知组" aria-live="polite" aria-label="任务状态传音">
      {项们.map((项) => (
        <div key={项.id} className="x-任务通知" data-分类={项.分类} role="status">
          <span className="x-任务通知点" aria-hidden="true" />
          <div className="x-任务通知文">
            <strong>{项.状态文案} · {项.会话标题 || 项.目标 || '任务'}</strong>
            <span>{项.摘要 || 项.目标 || '任务状态已更新'}</span>
          </div>
          <button
            type="button"
            className="x-任务通知看"
            onClick={() => {
              on查看(项.runId)
              设项们((旧) => 旧.filter((旧项) => 旧项.id !== 项.id))
            }}
          >
            查看
          </button>
          <button
            type="button"
            className="x-任务通知关"
            aria-label="关闭任务传音"
            onClick={() => 设项们((旧) => 旧.filter((旧项) => 旧项.id !== 项.id))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
