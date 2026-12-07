/**
 * 一次运行的硬预算。
 *
 * 只负责计数和判定，不负责 UI；调用方在每步前后检查，超限就停止并收尾任务。
 * 0 不再表示无限：工程硬上限始终兜底，用户设置只能在上限以内收紧。
 */

export interface 运行预算设置 {
  maxSteps: number
  maxTokens: number
  maxMs: number
}

export interface 运行预算快照 extends 运行预算设置 {
  steps: number
  tokens: number
  elapsedMs: number
}

export interface 预算检查结果 {
  ok: boolean
  code?: 'steps' | 'tokens' | 'time'
  reason: string
}

/** 不可关闭的工程上限：即使设置为 0 或读取失败，也不会无限运行 */
export const 工程步数上限 = 500
export const 工程Token上限 = 500_000
export const 工程时长上限毫秒 = 120 * 60 * 1000

function 取有效上限(设置值: number, 工程上限: number): number {
  const 值 = Math.floor(Number(设置值) || 0)
  if (值 <= 0) return 工程上限
  return Math.min(值, 工程上限)
}

export function 创建运行预算(设置: 运行预算设置, 初始?: Partial<运行预算快照>): {
  进入步骤: () => void
  记录用量: (tokens: number) => void
  检查: () => 预算检查结果
  快照: () => 运行预算快照
} {
  const maxSteps = 取有效上限(设置.maxSteps, 工程步数上限)
  const maxTokens = 取有效上限(设置.maxTokens, 工程Token上限)
  const maxMs = 取有效上限(设置.maxMs, 工程时长上限毫秒)
  // 断点恢复：从检查点余额接着计数（已走步数/已耗 token/已用时间），
  // 避免每次恢复都新建满额预算、反复恢复绕过预算上限；无检查点数据时维持原逻辑
  const 初始步数 = Math.max(0, Math.floor(Number(初始?.steps) || 0))
  const 初始tokens = Math.max(0, Math.floor(Number(初始?.tokens) || 0))
  const 初始毫秒 = Math.max(0, Math.floor(Number(初始?.elapsedMs) || 0))
  const 开始 = Date.now() - 初始毫秒
  let steps = 初始步数
  let tokens = 初始tokens

  const 快照 = (): 运行预算快照 => ({
    maxSteps,
    maxTokens,
    maxMs,
    steps,
    tokens,
    elapsedMs: Math.max(0, Date.now() - 开始)
  })

  return {
    进入步骤: () => {
      steps += 1
    },
    记录用量: (值) => {
      tokens = Math.max(tokens, Math.floor(Number(值) || 0))
    },
    检查: () => {
      const 当前 = 快照()
      if (maxSteps > 0 && 当前.steps > maxSteps) {
        return { ok: false, code: 'steps', reason: `已达到运行步数上限 ${maxSteps} 步` }
      }
      if (maxTokens > 0 && 当前.tokens > maxTokens) {
        return { ok: false, code: 'tokens', reason: `已达到运行 token 上限 ${maxTokens}` }
      }
      if (maxMs > 0 && 当前.elapsedMs > maxMs) {
        return { ok: false, code: 'time', reason: `已达到运行时间上限 ${Math.round(maxMs / 60000)} 分钟` }
      }
      return { ok: true, reason: '' }
    },
    快照
  }
}
