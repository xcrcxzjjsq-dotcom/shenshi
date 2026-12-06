import { 广播, 频道 } from '../基础/事件总线'
import type { 提醒条目 } from '../数据层/提醒仓库'
import { 发送分类通知 } from '../系统通知'

import { 取能力模块 } from '../内核/能力'
const 提醒仓库 = 取能力模块<typeof import('../数据层/提醒仓库')>('数据层.提醒仓库', '提醒')
const { 取到期未通知并标记 } = 提醒仓库

let 定时器: NodeJS.Timeout | null = null

/** 每 30 秒扫一次到期待办；到期即弹系统通知并广播给界面 */
export function 启动提醒调度(): void {
  if (定时器) return
  检查一次()
  定时器 = setInterval(检查一次, 30_000)
}

export function 停止提醒调度(): void {
  if (定时器) {
    clearInterval(定时器)
    定时器 = null
  }
}

function 检查一次(): void {
  const now = Date.now()
  // 查询与标记已通知在同一事务内完成，崩溃重启后同一提醒不会重复推送
  const 到期 = 取到期未通知并标记(now)
  for (const 项 of 到期) {
    广播(频道.提醒, 项)
    const 正文 = 项.note ? `${项.title}\n${项.note}` : 项.title
    发送分类通知('提醒', '神识 提醒', 正文)
  }
}

export type { 提醒条目 }
