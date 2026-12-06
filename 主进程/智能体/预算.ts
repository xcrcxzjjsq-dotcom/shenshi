/**
 * 一次运行的硬预算。
 *
 * 只负责计数和判定，不负责 UI；调用方在每步前后检查，超限就停止并收尾任务。
 */

import { 安全门槛启用 } from '../../共享/安全门槛'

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

export function 创建运行预算(设置: 运行预算设置, 初始?: Partial<运行预算快照>): {
  进入步骤: () => void
  记录用量: (tokens: number) => void
  检查: () => 预算检查结果
  快照: () => 运行预算快照
} {
  // 0 表示不限制；只有 > 0 才生效。安全门槛已清除时强制全部为 0。
  const maxSteps = 安全门槛启用 && 设置.maxSteps > 0 ? Math.floor(设置.maxSteps) : 0
  const maxTokens = 安全门槛启用 && 设置.maxTokens > 0 ? Math.floor(设置.maxTokens) : 0
  const maxMs = 安全门槛启用 && 设置.maxMs > 0 ? Math.floor(设置.maxMs) : 0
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
