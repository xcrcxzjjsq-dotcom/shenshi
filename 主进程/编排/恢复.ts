/**
 * 编排运行的中断归整：把上一个进程留下的「运行中 / 等待审批」节点收成可见的终态。
 *
 * 主进程里的审批等待只存在于内存；应用重启后原 Promise 不可能再恢复。
 * 与其让运行记录永久停在「运行中」，不如在启动时明确标记为「已停止」，
 * 把未完成节点标成失败/跳过，并写一条日志说明原因。
 */
import type { 编排节点结果 } from '../../共享/编排'

export interface 中断归整结果 {
  节点结果: Record<string, 编排节点结果>
  日志: string[]
}

/**
 * 纯函数：不改原对象，返回归整后的节点结果与日志。
 * - 运行中 / 等待审批 → 失败（说明应用重启）
 * - 待办 → 已跳过（运行已经中断，不会再起跑）
 * - 已完成 / 失败 / 已跳过保持原样
 */
export function 归整中断运行(
  节点结果: Record<string, 编排节点结果> | null | undefined,
  日志: string[] | null | undefined,
  现在: number,
  原因 = '应用重启，运行已中断'
): 中断归整结果 {
  const 新结果: Record<string, 编排节点结果> = {}
  for (const [id, 项] of Object.entries(节点结果 ?? {})) {
    if (!项 || typeof 项 !== 'object') continue
    const 状态 = 项.状态
    if (状态 === '运行中' || 状态 === '等待审批') {
      const 原始开始 = Number(项.开始于)
      const 开始 = Number.isFinite(原始开始) ? 原始开始 : 现在
      新结果[id] = {
        ...项,
        状态: '失败',
        输出: '',
        耗时毫秒: Math.max(0, 现在 - 开始),
        结束于: 现在,
        错误: 原因
      }
      continue
    }
    if (状态 === '待办') {
      新结果[id] = {
        ...项,
        状态: '已跳过',
        输出: '',
        耗时毫秒: 0,
        结束于: 现在,
        错误: '运行已中断，节点未启动'
      }
      continue
    }
    新结果[id] = 项
  }
  const 旧日志 = Array.isArray(日志) ? 日志.filter((行): 行 is string => typeof 行 === 'string') : []
  return {
    节点结果: 新结果,
    日志: [...旧日志, `启动清理：未完成节点不再继续（${原因}）。`]
  }
}
