/**
 * AgentRun 运行注册表。
 *
 * 专家团、子智能体、编排在自己的执行链路里登记快照与停止回调；
 * 这里只保存当前进程内的只读视图，不建表、不复制任务账本。
 * 每次变化只广播「哪个会话变了」，渲染层重新取快照，避免事件里携带整棵树。
 */
import { 广播全部, 频道 } from '../基础/事件总线'
import type { 消息 } from '../../共享/类型/对话与任务视图'
import type {
  AgentRun,
  AgentRunArtifact,
  AgentRunContextReceipt,
  AgentRunSnapshot,
  AgentRunStatus,
  AgentRunStopResult,
  AgentRunTokens,
  AgentRunToolCall
} from '../../共享/多智能体'
import { Agent并发上限 } from '../../共享/多智能体'

type 内部条目 = AgentRun & { 停止?: () => void }

const 运行表 = new Map<string, 内部条目>()
const 最多保留 = 160
const 终态: AgentRunStatus[] = ['done', 'partial', 'failed', 'stopped', 'skipped']

function 文本(值: unknown, 上限 = 500): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

function 列表(值: unknown, 上限 = 24): string[] {
  if (!Array.isArray(值)) return []
  return [...new Set(值.map((项) => 文本(项, 80)).filter(Boolean))].slice(0, 上限)
}

function 产物(值: unknown): AgentRunArtifact[] {
  if (!Array.isArray(值)) return []
  const 结果: AgentRunArtifact[] = []
  for (const 项 of 值.slice(0, 40)) {
    if (!项 || typeof 项 !== 'object') continue
    const 原 = 项 as Partial<AgentRunArtifact>
    const 标题 = 文本(原.标题, 120)
    if (!标题) continue
    结果.push({
      id: 文本(原.id, 120) || 标题,
      标题,
      ...(文本(原.路径, 500) ? { 路径: 文本(原.路径, 500) } : {}),
      ...(文本(原.类型, 40) ? { 类型: 文本(原.类型, 40) } : {})
    })
  }
  return 结果
}

function 收据(值: unknown): AgentRunContextReceipt[] {
  if (!Array.isArray(值)) return []
  const 结果: AgentRunContextReceipt[] = []
  for (const 项 of 值.slice(0, 24)) {
    if (!项 || typeof 项 !== 'object') continue
    const 原 = 项 as Partial<AgentRunContextReceipt>
    const 摘要 = 文本(原.摘要, 300)
    if (!摘要) continue
    结果.push({
      id: 文本(原.id, 120) || 摘要,
      摘要,
      ...(Number(原.估算token) > 0 ? { 估算token: Math.round(Number(原.估算token)) } : {}),
      ...(Number(原.时间) > 0 ? { 时间: Math.round(Number(原.时间)) } : {})
    })
  }
  return 结果
}

function 用量(值: unknown): AgentRunTokens | null {
  if (!值 || typeof 值 !== 'object') return null
  const 原 = 值 as Partial<AgentRunTokens>
  const input = Math.max(0, Math.round(Number(原.input) || 0))
  const output = Math.max(0, Math.round(Number(原.output) || 0))
  const total = Math.max(input + output, Math.round(Number(原.total) || 0))
  if (input === 0 && output === 0 && total === 0 && !原.estimated) return null
  return { input, output, total, estimated: Boolean(原.estimated) }
}

function 工具调用(值: unknown): AgentRunToolCall[] {
  if (!Array.isArray(值)) return []
  const 结果: AgentRunToolCall[] = []
  for (const 项 of 值.slice(0, 80)) {
    if (!项 || typeof 项 !== 'object') continue
    const 原 = 项 as Partial<AgentRunToolCall>
    const 名称 = 文本(原.name, 80)
    const 标题 = 文本(原.title, 160) || 名称
    if (!名称 && !标题) continue
    const 开始 = Number(原.startedAt) > 0 ? Math.round(Number(原.startedAt)) : undefined
    const 结束 = Number(原.endedAt) > 0 ? Math.round(Number(原.endedAt)) : undefined
    const 记录耗时 = Number(原.durationMs)
    const 耗时 = Number.isFinite(记录耗时) && 记录耗时 >= 0
      ? Math.round(记录耗时)
      : 开始 && 结束
        ? Math.max(0, 结束 - 开始)
        : undefined
    结果.push({
      id: 文本(原.id, 160) || `${名称}:${结果.length}`,
      name: 名称 || 标题,
      title: 标题,
      status: 原.status === 'running' || 原.status === 'failed' ? 原.status : 'done',
      ...(开始 ? { startedAt: 开始 } : {}),
      ...(结束 ? { endedAt: 结束 } : {}),
      ...(耗时 !== undefined ? { durationMs: 耗时 } : {}),
      ...(文本(原.summary, 300) ? { summary: 文本(原.summary, 300) } : {}),
      ...(文本(原.error, 300) ? { error: 文本(原.error, 300) } : {})
    })
  }
  return 结果
}

function 状态(值: unknown): AgentRunStatus {
  return 值 === 'pending' || 值 === 'running' || 值 === 'waiting' || 值 === 'done' || 值 === 'partial' || 值 === 'failed' || 值 === 'stopped' || 值 === 'skipped'
    ? 值
    : 'pending'
}

/**
 * 从影子会话的消息账本还原逐次工具调用。
 *
 * 专家团成员与子智能体没有独立任务账本，只有会话消息：助手消息带 toolCalls，
 * 随后一条 tool 消息带 toolCallId 与结果。时间取两条消息的 createdAt，
 * 这是账本里真实存在的时刻，不做估算。
 */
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

function 规范化(值: AgentRun): 内部条目 | null {
  const id = 文本(值.id, 120)
  const title = 文本(值.title, 120)
  if (!id || !title) return null
  const parentId = 值.parentId ? 文本(值.parentId, 120) : null
  const progress原 = Number(值.progress)
  const 工具 = 工具调用(值.toolCalls)
  return {
    id,
    parentId,
    会话id: 文本(值.会话id, 100) || undefined,
    kind: 值.kind,
    title,
    goal: 文本(值.goal, 600),
    status: 状态(值.status),
    model: 文本(值.model, 120),
    tools: 列表(值.tools),
    ...(工具.length ? { toolCalls: 工具 } : {}),
    ...(文本(值.orchestrationId, 120) ? { orchestrationId: 文本(值.orchestrationId, 120) } : {}),
    ...(文本(值.orchestrationRunId, 120) ? { orchestrationRunId: 文本(值.orchestrationRunId, 120) } : {}),
    tokens: 用量(值.tokens),
    currentStep: 文本(值.currentStep, 160),
    progress: Number.isFinite(progress原) ? Math.max(0, Math.min(100, Math.round(progress原))) : null,
    artifacts: 产物(值.artifacts),
    contextReceipts: 收据(值.contextReceipts),
    ...(Number(值.concurrencyLimit) > 0 ? { concurrencyLimit: Math.max(1, Math.round(Number(值.concurrencyLimit))) } : {}),
    canStop: Boolean(值.canStop),
    ...(Number(值.startedAt) > 0 ? { startedAt: Math.round(Number(值.startedAt)) } : {}),
    ...(Number(值.endedAt) > 0 ? { endedAt: Math.round(Number(值.endedAt)) } : {}),
    ...(文本(值.note, 300) ? { note: 文本(值.note, 300) } : {}),
    停止: typeof (值 as 内部条目).停止 === 'function' ? (值 as 内部条目).停止 : undefined
  }
}

function 发布(会话id?: string): void {
  广播全部(频道.Agent运行, { ...(会话id ? { 会话id } : {}), 时间: Date.now() })
}

/** 清理已结束的旧条目；运行中的条目任何情况下都不删 */
function 清理(): void {
  if (运行表.size <= 最多保留) return
  const 待删 = [...运行表.values()]
    .filter((项) => 终态.includes(项.status))
    .sort((左, 右) => (左.endedAt ?? 左.startedAt ?? 0) - (右.endedAt ?? 右.startedAt ?? 0))
  for (const 项 of 待删) {
    if (运行表.size <= 最多保留) break
    运行表.delete(项.id)
  }
}

export function 登记(值: AgentRun & { 停止?: () => void }): AgentRun | null {
  const 项 = 规范化(值)
  if (!项) return null
  const 已有 = 运行表.get(项.id)
  if (已有?.停止 && !项.停止) 项.停止 = 已有.停止
  运行表.set(项.id, 项)
  清理()
  发布(项.会话id)
  return 取快照中的一项(项)
}

function 取快照中的一项(项: 内部条目): AgentRun {
  const { 停止: _停止, ...快照 } = 项
  return 快照
}

export function 更新(id: string, 部分: Partial<Omit<AgentRun, 'id' | 'parentId' | 'kind'>> & { 停止?: (() => void) | null }): AgentRun | null {
  const 原 = 运行表.get(String(id || ''))
  if (!原) return null
  const 合并: 内部条目 = {
    ...原,
    ...部分,
    id: 原.id,
    parentId: 原.parentId,
    kind: 原.kind,
    title: 部分.title !== undefined ? 文本(部分.title, 120) || 原.title : 原.title,
    goal: 部分.goal !== undefined ? 文本(部分.goal, 600) : 原.goal,
    status: 部分.status !== undefined ? 状态(部分.status) : 原.status,
    model: 部分.model !== undefined ? 文本(部分.model, 120) : 原.model,
    tools: 部分.tools !== undefined ? 列表(部分.tools) : 原.tools,
    toolCalls: 部分.toolCalls !== undefined ? 工具调用(部分.toolCalls) : 原.toolCalls,
    orchestrationId: 部分.orchestrationId !== undefined ? 文本(部分.orchestrationId, 120) || undefined : 原.orchestrationId,
    orchestrationRunId: 部分.orchestrationRunId !== undefined ? 文本(部分.orchestrationRunId, 120) || undefined : 原.orchestrationRunId,
    tokens: 部分.tokens !== undefined ? 用量(部分.tokens) : 原.tokens,
    currentStep: 部分.currentStep !== undefined ? 文本(部分.currentStep, 160) : 原.currentStep,
    progress:
      部分.progress !== undefined
        ? Number.isFinite(Number(部分.progress))
          ? Math.max(0, Math.min(100, Math.round(Number(部分.progress))))
          : null
        : 原.progress,
    artifacts: 部分.artifacts !== undefined ? 产物(部分.artifacts) : 原.artifacts,
    contextReceipts: 部分.contextReceipts !== undefined ? 收据(部分.contextReceipts) : 原.contextReceipts,
    canStop: 部分.canStop !== undefined ? Boolean(部分.canStop) : 原.canStop,
    停止: 部分.停止 === null ? undefined : (部分.停止 ?? 原.停止)
  }
  运行表.set(合并.id, 合并)
  发布(合并.会话id)
  return 取快照中的一项(合并)
}

export function 结束(
  id: string,
  status: Extract<AgentRunStatus, 'done' | 'partial' | 'failed' | 'stopped' | 'skipped'>,
  note = ''
): AgentRun | null {
  return 更新(id, {
    status,
    note: note || undefined,
    currentStep: note || undefined,
    progress: status === 'done' ? 100 : undefined,
    endedAt: Date.now(),
    canStop: false,
    停止: null
  })
}

export function 停止(id: string): AgentRunStopResult {
  const 键 = String(id || '').trim()
  const 项 = 运行表.get(键)
  if (!项) return { ok: false, message: '这个 Agent 运行不存在或已经结束' }
  if (终态.includes(项.status)) return { ok: false, message: '这个 Agent 已经结束，不能再停止' }
  if (!项.canStop || !项.停止) return { ok: false, message: '这个 Agent 不支持单独停止，请停止所属运行' }
  try {
    项.停止()
    更新(键, { currentStep: '停止请求已发出', note: '正在等待执行器确认停止' })
    return { ok: true, message: '已请求停止，正在收尾' }
  } catch (错误) {
    return { ok: false, message: `停止失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export function 快照(会话id?: string): AgentRunSnapshot {
  return 取快照(会话id)
}

function 取快照(会话id?: string): AgentRunSnapshot {
  const 目标 = 文本(会话id, 100)
  const runs = [...运行表.values()]
    .filter((项) => {
      if (!目标) return true
      // 会话视图只收自己的 Agent 运行；工作台的独立编排不串到每个聊天
      return 项.会话id === 目标
    })
    .sort((左, 右) => (左.startedAt ?? 0) - (右.startedAt ?? 0) || 左.title.localeCompare(右.title, 'zh-CN'))
    .map(取快照中的一项)
  return { runs, updatedAt: Date.now(), concurrency: Agent并发上限 }
}

/** 只读快照；调用方传会话 id 时只返回该会话的树与独立编排运行 */
export function 取Agent快照(会话id?: string): AgentRunSnapshot {
  return 取快照(会话id)
}

/** 停止后让界面立即重新取快照；执行器确认终态时会再发一次 */
export function 请求停止(id: string): AgentRunStopResult {
  return 停止(id)
}

/** 测试与进程退出清理用；不广播，避免退出时还要惊动窗口 */
export function 清空(): void {
  运行表.clear()
}

export function 当前运行数(): number {
  return 运行表.size
}

/** 能力入口：模块只能暴露函数，调用方拿到这组读写/停止方法后自行缓存。 */
export function 取接口(): {
  登记: typeof 登记
  更新: typeof 更新
  结束: typeof 结束
  请求停止: typeof 请求停止
  取Agent快照: typeof 取Agent快照
} {
  return { 登记, 更新, 结束, 请求停止, 取Agent快照 }
}
