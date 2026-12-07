import { 广播, 频道 } from '../基础/事件总线'
import { 刷新任务域发布 } from './任务域仓库'

let 定时器: NodeJS.Timeout | null = null

/** 每分钟检查一次；每天 09:00 / 21:00 自动放出到点的任务域任务 */
export function 启动任务域调度(): void {
  if (定时器) return
  检查一次()
  定时器 = setInterval(检查一次, 60_000)
}

export function 停止任务域调度(): void {
  if (!定时器) return
  clearInterval(定时器)
  定时器 = null
}

function 检查一次(): void {
  try {
    const 新发布 = 刷新任务域发布()
    if (新发布 > 0) 广播(频道.任务域, { 新发布 })
  } catch {
    // 调度失败不能拖垮主进程；下一次 tick 会重试
  }
}
