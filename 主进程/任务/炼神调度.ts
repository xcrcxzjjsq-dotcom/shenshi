import { 广播, 频道 } from '../事件总线'
import { 刷新炼神发布 } from '../数据层/炼神仓库'

let 定时器: NodeJS.Timeout | null = null

/** 每分钟检查一次；每天 09:00 / 21:00 自动放出到点的炼神任务 */
export function 启动炼神调度(): void {
  if (定时器) return
  检查一次()
  定时器 = setInterval(检查一次, 60_000)
}

export function 停止炼神调度(): void {
  if (!定时器) return
  clearInterval(定时器)
  定时器 = null
}

function 检查一次(): void {
  try {
    const 新发布 = 刷新炼神发布()
    if (新发布 > 0) 广播(频道.炼神, { 新发布 })
  } catch {
    // 调度失败不能拖垮主进程；下一次 tick 会重试
  }
}
