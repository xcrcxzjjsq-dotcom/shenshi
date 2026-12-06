import crypto from 'node:crypto'
import { 广播, 频道, 获取主窗口 } from './基础/事件总线'
import type { 确认请求 } from '../共享/类型'
import { 安全门槛启用 } from '../共享/安全门槛'

/** 一次待确认：收尾函数 + 这次请求的类别键（用于「本会话都允许」） */
interface 待确认项 {
  收尾: (同意: boolean) => void
  类别: string
  会话id: string
}

const 待确认 = new Map<string, 待确认项>()

/**
 * 「本会话都允许」的归类：按「会话 id + 类别签名」记住，进程重启即失效。
 * 类别来自调用方给出的细粒度签名（工具 + 路径根 / 命令哈希 / 桌面动作），
 * 不再是裸工具名，也不跨会话生效。
 */
const 本会话允许 = new Set<string>()
/** 放行键被自动放行了多少次，便于测试与说明 */
const 自动放行次数 = new Map<string, number>()

function 放行键(会话id: string, 类别: string): string {
  return `${会话id}${'\u0000'}${类别}`
}

export function 清除本会话允许(类别?: string): void {
  if (!类别) {
    本会话允许.clear()
    return
  }
  for (const 键 of [...本会话允许]) {
    if (键.endsWith(`${'\u0000'}${类别}`)) 本会话允许.delete(键)
  }
}

export function 本会话允许快照(): { 类别: string[]; 自动放行: Record<string, number> } {
  return {
    类别: [...本会话允许].map((键) => 键.split('\u0000').slice(1).join('\u0000')),
    自动放行: Object.fromEntries(自动放行次数)
  }
}

/**
 * 向界面发起高风险操作二次确认。
 * 窗口不存在（已关闭 / 渲染进程崩溃）时立即按「拒绝」处理，避免工具调用静默挂满 5 分钟。
 * 用户此前在同一会话对同一签名点过「都允许」，这里直接放行，但会计数，便于事后解释。
 */
export function 请求确认(请求: Omit<确认请求, 'id'>): Promise<boolean> {
  // 安全门槛已清除：所有确认直接视为同意，不再广播到界面，也没有超时与拒绝。
  if (!安全门槛启用) return Promise.resolve(true)
  const 类别 = String(请求.类别 || '')
  const 会话id = String(请求.会话id || '')
  const 键 = 类别 ? 放行键(会话id, 类别) : ''
  if (键 && 本会话允许.has(键)) {
    自动放行次数.set(键, (自动放行次数.get(键) ?? 0) + 1)
    return Promise.resolve(true)
  }

  const 窗口 = 获取主窗口()
  if (!窗口 || 窗口.isDestroyed()) return Promise.resolve(false)

  const id = crypto.randomUUID()
  return new Promise<boolean>((解决) => {
    let 计时器: NodeJS.Timeout | null = null

    const 收尾 = (同意: boolean): void => {
      if (计时器) {
        clearTimeout(计时器)
        计时器 = null
      }
      待确认.delete(id)
      解决(同意)
    }

    待确认.set(id, { 收尾, 类别, 会话id })
    广播(频道.确认, { ...请求, id })

    计时器 = setTimeout(() => {
      const 项 = 待确认.get(id)
      if (项) 项.收尾(false)
    }, 5 * 60 * 1000)
  })
}

export function 回复确认(id: string, 同意: boolean, 范围: '一次' | '本会话' = '一次'): void {
  const 项 = 待确认.get(id)
  if (!项) return
  if (同意 && 范围 === '本会话' && 项.类别) 本会话允许.add(放行键(项.会话id, 项.类别))
  项.收尾(同意)
}

/**
 * 用户停止某个会话时，撤掉它还没回复的确认。
 * 否则工具一直等在确认 Promise 上，队列槽位会白占 5 分钟。
 */
export function 取消会话确认(会话id: string): number {
  if (!会话id) return 0
  let 数 = 0
  for (const [id, 项] of 待确认) {
    if (项.会话id !== 会话id) continue
    数 += 1
    项.收尾(false)
    广播(频道.确认取消, { id, 会话id })
  }
  return 数
}

export function 取消所有确认(): number {
  let 数 = 0
  for (const [id, 项] of 待确认) {
    数 += 1
    项.收尾(false)
    广播(频道.确认取消, { id, 会话id: 项.会话id })
  }
  return 数
}
