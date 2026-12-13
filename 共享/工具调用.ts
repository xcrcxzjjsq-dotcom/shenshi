/**
 * 从会话消息账本还原逐次工具调用。
 *
 * 专家团成员与子智能体没有独立任务账本，只有会话消息：助手消息带 toolCalls，
 * 随后一条 tool 消息带 toolCallId 与结果。时间取两条消息的 createdAt，
 * 这是账本里真实存在的时刻，不做估算。
 *
 * 放在共享层是因为它只做消息到只读快照的投影，不持有运行状态；
 * 专家、工具与智能体都可以依赖同一份投影，避免跨域直接引用。
 */
import type { 消息 } from './类型/对话与任务视图'
import type { AgentRunToolCall } from './多智能体'

function 文本(值: unknown, 上限 = 500): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

export function 从消息取工具调用(消息们: 消息[]): AgentRunToolCall[] {
  const 结果: AgentRunToolCall[] = []
  const 待定 = new Map<string, number>()
  const 同名待定 = new Map<string, number[]>()
  const 上限 = 80
  for (const 消息 of 消息们) {
    if (消息.role === 'assistant' && Array.isArray(消息.toolCalls)) {
      for (const 调用 of 消息.toolCalls) {
        if (结果.length >= 上限) break
        const 名称 = 文本(调用.name, 80)
        if (!名称) continue
        const id = 文本(调用.id, 160) || `${名称}:${结果.length}`
        const 序 = 结果.length
        结果.push({
          id,
          name: 名称,
          title: 名称,
          status: 'running',
          startedAt: 消息.createdAt
        })
        待定.set(id, 序)
        const 列 = 同名待定.get(名称) ?? []
        列.push(序)
        同名待定.set(名称, 列)
      }
      continue
    }
    if (消息.role !== 'tool') continue
    const 名称 = 文本(消息.toolName, 80)
    const 调用id = 文本(消息.toolCallId, 160)
    let 序 = 调用id ? 待定.get(调用id) : undefined
    if (序 === undefined && 名称) {
      const 列 = 同名待定.get(名称)
      if (列?.length) 序 = 列.shift()
    }
    if (序 === undefined) continue
    const 项 = 结果[序]
    if (!项 || 项.status !== 'running') continue
    const 正文 = 文本(消息.content, 300)
    const 失败 = /^(?:⛔|❌)/.test(正文) || /(?:工具|调用).{0,12}(?:失败|拒绝)/.test(正文.slice(0, 60))
    const 开始 = 项.startedAt ?? 消息.createdAt
    const 结束 = Math.max(开始, 消息.createdAt)
    结果[序] = {
      ...项,
      status: 失败 ? 'failed' : 'done',
      endedAt: 结束,
      durationMs: 结束 - 开始,
      ...(正文 ? { summary: 正文 } : {})
    }
  }
  return 结果
}
