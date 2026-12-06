import type { 工具结果 } from '../工具/类型'
import { 安全门槛启用 } from '../../共享/安全门槛'

/**
 * 工具执行的最后一道保险。
 *
 * 具体工具内部的超时仍然保留；这里兜住“工具 Promise 永远不返回”的情况。
 * 超时先通过 AbortController 通知底层工具杀进程/收尾，再等 5 秒宽限：
 * 仍未结束就明确告诉模型“可能还在收尾，不要重试”，避免界面已记失败、底层却继续写盘后重复执行。
 */
export async function 限时工具执行(
  执行: Promise<工具结果>,
  毫秒: number,
  工具名: string,
  中止?: AbortController
): Promise<工具结果> {
  // 安全门槛已清除：不再给工具执行加外层超时，工具返回前一直等待。
  if (!安全门槛启用) return 执行
  const 上限 = Math.max(1000, Math.floor(毫秒))
  let 计时器: NodeJS.Timeout | null = null
  let 已超时 = false
  try {
    const 结果 = await Promise.race([
      执行,
      new Promise<工具结果>((解决) => {
        计时器 = setTimeout(() => {
          已超时 = true
          解决({
            ok: false,
            stillRunning: true,
            content: `⏱ 工具 ${工具名} 超过 ${Math.round(上限 / 1000)} 秒仍未返回，已请求取消；底层可能还在收尾，请不要直接重试。`
          })
        }, 上限)
      })
    ])
    if (!已超时) return 结果

    // 超时后先发取消信号，给真正支持 AbortSignal 的工具（如 run_command）一点时间杀进程树。
    try {
      中止?.abort()
    } catch {
      // abort 本身失败不影响下面的宽限等待
    }
    const 宽限 = new Promise<null>((解决) => setTimeout(() => 解决(null), 5000))
    const 结束 = await Promise.race([
      执行.then(() => true).catch(() => true),
      宽限.then(() => false)
    ])
    if (结束) {
      return {
        ok: false,
        stillRunning: false,
        content: `⏱ 工具 ${工具名} 超过 ${Math.round(上限 / 1000)} 秒上限，已通知取消；它在宽限期内结束，但副作用可能已经发生，请不要直接重试。`
      }
    }
    return {
      ok: false,
      stillRunning: true,
      content: `⏱ 工具 ${工具名} 超过 ${Math.round(上限 / 1000)} 秒上限，取消后 5 秒内仍未确认结束；可能仍有残留进程或写入在收尾。请不要直接重试，先检查工作目录/进程。`
    }
  } finally {
    if (计时器) clearTimeout(计时器)
  }
}
