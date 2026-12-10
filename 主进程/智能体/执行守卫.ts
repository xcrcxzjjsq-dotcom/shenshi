import type { 工具结果 } from '../工具/类型'

/**
 * 工具执行的最后一道保险。
 *
 * 超时后先中止底层 AbortController（长命令会杀进程树），再返回“可能仍在运行”，
 * 避免代理循环永远卡在一个不返回的工具上；文件类工具无法被强行打断时也会在完成后被忽略。
 */
export async function 限时工具执行(
  执行: Promise<工具结果>,
  毫秒: number,
  工具名: string,
  中止?: AbortController
): Promise<工具结果> {
  const 上限 = Math.max(1000, Number(毫秒) || 0)
  return new Promise<工具结果>((解决, 拒绝) => {
    let 已完成 = false
    let 已超时 = false
    const 信号 = 中止?.signal
    const 清理 = (): void => {
      clearTimeout(计时器)
      信号?.removeEventListener('abort', 中止处理)
    }
    const 收尾 = (动作: () => void): void => {
      if (已完成) return
      已完成 = true
      清理()
      动作()
    }
    const 中止处理 = (): void => {
      收尾(() =>
        解决({
          ok: false,
          content: 已超时 ? `⏱️ ${工具名} 执行超时，已请求中止；不要直接重试` : `⛔ ${工具名} 已被用户停止`,
          stillRunning: 已超时
        })
      )
    }
    const 计时器 = setTimeout(() => {
      已超时 = true
      try {
        中止?.abort()
      } catch {
        // 已销毁的控制器忽略
      }
      收尾(() =>
        解决({
          ok: false,
          content: `⏱️ ${工具名} 执行超时（${Math.round(上限 / 1000)} 秒），已请求中止；不要直接重试`,
          stillRunning: true
        })
      )
    }, 上限)
    if (信号?.aborted) {
      中止处理()
      return
    }
    信号?.addEventListener('abort', 中止处理, { once: true })
    执行.then((结果) => 收尾(() => 解决(结果))).catch((错误) => 收尾(() => 拒绝(错误)))
  })
}
