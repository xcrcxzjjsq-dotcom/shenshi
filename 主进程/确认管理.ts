import { BrowserWindow } from 'electron'
import { 频道 } from './基础/事件总线'
import { 获取主窗口 } from './基础/事件总线'
import type { 用户确认答复, 用户确认请求, 用户确认范围 } from '../共享/安全'

/** 当前交互窗口：优先用户正在看的窗口，其次主窗口；后台任务回落到主窗口 */
function 交互窗口(): BrowserWindow | null {
  const 焦点 = BrowserWindow.getFocusedWindow()
  if (焦点 && !焦点.isDestroyed()) return 焦点
  const 主 = 获取主窗口()
  return 主 && !主.isDestroyed() ? 主 : null
}

function 发送到交互窗口(频道名: string, 数据: unknown): number {
  const 窗口 = 交互窗口()
  if (!窗口) return 0
  try {
    窗口.webContents.send(频道名, 数据)
    return 窗口.id
  } catch {
    return 0
  }
}

function 发送到窗口(窗口id: number, 频道名: string, 数据: unknown): void {
  if (!窗口id) return
  const 窗口 = BrowserWindow.fromId(窗口id)
  if (!窗口 || 窗口.isDestroyed()) return
  try {
    窗口.webContents.send(频道名, 数据)
  } catch {
    // 窗口正在销毁时忽略
  }
}

/** 一次待确认：原始请求 + 会话归属 + 目标窗口 + 超时计时器 */
interface 待确认项 {
  请求: 用户确认请求
  收尾: (答复: 用户确认答复) => void
  会话id: string
  窗口id: number
  计时器: ReturnType<typeof setTimeout>
}

/** 左列表「等待你」只读摘要；不暴露收尾函数和窗口句柄 */
export interface 待确认摘要 {
  id: string
  类型: 用户确认请求['类型']
  标题: string
  说明: string
  风险?: string
  会话id: string
  创建时间: number
}

const 待确认 = new Map<string, 待确认项>()

/**
 * 向界面发起一次用户确认。
 *
 * 这是安全规则门与市场安装共用的“用户确认 broker”：
 * - 只广播请求，不替用户做决定；
 * - 超时或窗口不存在时按拒绝收尾（失败关闭）；
 * - 同一请求只会被答复一次。
 */
export function 请求用户确认(请求: Omit<用户确认请求, 'id' | '创建时间'>, 超时毫秒 = 5 * 60 * 1000): Promise<用户确认答复> {
  const id = `确认-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const 完整: 用户确认请求 = { ...请求, id, 创建时间: Date.now() }
  return new Promise<用户确认答复>((解决) => {
    const 收尾 = (答复: 用户确认答复): void => {
      const 项 = 待确认.get(id)
      if (!项) return
      待确认.delete(id)
      clearTimeout(项.计时器)
      解决(答复)
    }
    let 项: 待确认项 | null = null
    const 计时器 = setTimeout(() => {
      收尾({ 同意: false, 范围: '一次', 原因: '确认超时，已按拒绝处理' })
      if (项) 发送到窗口(项.窗口id, 频道.用户确认取消, { id, 会话id: 完整.会话id || '' })
    }, Math.max(1000, 超时毫秒))
    const 待确认项: 待确认项 = { 请求: 完整, 收尾, 会话id: 完整.会话id || '', 窗口id: 0, 计时器 }
    项 = 待确认项
    待确认.set(id, 待确认项)
    // 先登记再发送，避免界面立即答复时找不到待确认项。
    待确认项.窗口id = 发送到交互窗口(频道.用户确认, 完整)
    if (!待确认项.窗口id) {
      收尾({ 同意: false, 范围: '一次', 原因: '没有可用的交互窗口，按拒绝处理' })
      return
    }
    const 窗口 = BrowserWindow.fromId(待确认项.窗口id)
    窗口?.once('closed', () => {
      收尾({ 同意: false, 范围: '一次', 原因: '确认窗口已关闭，按拒绝处理' })
    })
  })
}

/** 回答一次确认；重复回答或未知 id 直接忽略 */
export function 答复用户确认(id: string, 答复: 用户确认答复): boolean {
  if (!id || !答复 || typeof 答复 !== 'object') return false
  const 项 = 待确认.get(id)
  if (!项) return false
  const 范围: 用户确认范围 = 答复.范围 === '本任务' ? '本任务' : '一次'
  项.收尾({ 同意: Boolean(答复.同意), 范围, 原因: typeof 答复.原因 === 'string' ? 答复.原因 : undefined })
  return true
}

/** 用户停止某个会话时，撤掉它还没回复的确认，避免工具一直等 */
export function 取消会话确认(会话id: string): number {
  if (!会话id) return 0
  let 数 = 0
  for (const [id, 项] of [...待确认]) {
    if (项.会话id !== 会话id) continue
    数 += 1
    项.收尾({ 同意: false, 范围: '一次', 原因: '会话已停止' })
    发送到窗口(项.窗口id, 频道.用户确认取消, { id, 会话id })
  }
  return 数
}

/** 应用退出/重启时清理所有悬挂确认 */
export function 取消所有确认(): number {
  let 数 = 0
  for (const [id, 项] of [...待确认]) {
    数 += 1
    项.收尾({ 同意: false, 范围: '一次', 原因: '确认已取消' })
    发送到窗口(项.窗口id, 频道.用户确认取消, { id, 会话id: 项.会话id })
  }
  return 数
}

/** 待确认数量，供测试与诊断使用 */
export function 待确认数量(): number {
  return 待确认.size
}

/** 只读列出当前等待用户决定的确认；不改变确认状态。 */
export function 待确认列表(): 待确认摘要[] {
  return [...待确认.values()].map((项) => ({
    id: 项.请求.id,
    类型: 项.请求.类型,
    标题: 项.请求.标题,
    说明: 项.请求.说明,
    风险: 项.请求.风险,
    会话id: 项.会话id,
    创建时间: 项.请求.创建时间
  }))
}
