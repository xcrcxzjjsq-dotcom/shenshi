/**
 * 一次运行的硬预算。
 *
 * 只负责计数和判定，不负责 UI；调用方在每步前后检查，超限就停止并收尾任务。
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

export function 创建运行预算(设置: 运行预算设置): {
  进入步骤: () => void
  记录用量: (tokens: number) => void
  检查: () => 预算检查结果
  快照: () => 运行预算快照
} {
  const maxSteps = Math.max(1, Math.floor(设置.maxSteps || 1))
  const maxTokens = Math.max(1, Math.floor(设置.maxTokens || 1))
  const maxMs = Math.max(1000, Math.floor(设置.maxMs || 1000))
  const 开始 = Date.now()
  let steps = 0
  let tokens = 0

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
      if (当前.steps > maxSteps) {
        return { ok: false, code: 'steps', reason: `已达到运行步数上限 ${maxSteps} 步` }
      }
      if (当前.tokens > maxTokens) {
        return { ok: false, code: 'tokens', reason: `已达到运行 token 上限 ${maxTokens}` }
      }
      if (当前.elapsedMs > maxMs) {
        return { ok: false, code: 'time', reason: `已达到运行时间上限 ${Math.round(maxMs / 60000)} 分钟` }
      }
      return { ok: true, reason: '' }
    },
    快照
  }
}
