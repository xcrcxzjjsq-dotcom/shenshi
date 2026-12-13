/**
 * 阶段 5：多 Agent 的公开契约。
 *
 * 只定义「任务怎么拆、子任务怎么排、什么算完成」，不绑定调度与 UI。
 * 子任务复用既有任务账本：每个子 run 一条独立任务记录，runId 用 `<父runId>:sub:<节点id>`。
 */

export type 子任务状态 = '待办' | '就绪' | '运行中' | '已完成' | '失败' | '已取消' | '已中断'

type 子任务工作区模式 = '共享只读' | '隔离副本'

/** 一次派生里的单个子任务；验收标准必填，空标准不允许执行 */
export interface 智能体子任务 {
  id: string
  目标: string
  /** 完成判据，必须能被一条命令或一次检查验证，不能写“做完为止”这类空话 */
  验收标准: string
  /** 必须先完成的子任务 id */
  依赖: string[]
  工作区模式: 子任务工作区模式
}

export interface 任务图校验结果 {
  ok: boolean
  /** 中文错误，逐条对应一个可修复问题 */
  错误: string[]
  /** 合法图的拓扑序；非法图返回空数组 */
  拓扑序: string[]
}

/** 任务图硬上限：一次派生最多 6 个子任务，防止父 run 被拆成无边界扇出 */
export const 任务图节点上限 = 6

/* ------------------------------------------------------------------ *
 * AgentRun 只读快照
 *
 * 专家团、子智能体、编排原本各有一套运行记录；这里只做统一呈现契约，
 * 不建新表、不复制执行状态。快照由主进程按现有账本与运行事件即时组装，
 * 运行结束后仍保留在当前进程内，供右栏、对话车道和通知共用。
 * ------------------------------------------------------------------ */

/** main=主任务；team=专家团；expert=专家成员；subagent=子智能体；orchestration=编排；node=编排节点 */
export type AgentRunKind = 'main' | 'team' | 'expert' | 'subagent' | 'orchestration' | 'node'

/** pending=待运行；running=运行中；waiting=等待审批；done=已完成；partial=部分失败；failed=失败；stopped=已停止；skipped=已跳过 */
export type AgentRunStatus = 'pending' | 'running' | 'waiting' | 'done' | 'partial' | 'failed' | 'stopped' | 'skipped'

export interface AgentRunArtifact {
  id: string
  标题: string
  路径?: string
  类型?: string
}

/** 每个 Agent 实际拿到的上下文收据摘要；不复制完整提示词 */
export interface AgentRunContextReceipt {
  id: string
  摘要: string
  估算token?: number
  时间?: number
}

export interface AgentRunTokens {
  input: number
  output: number
  total: number
  estimated: boolean
}

/** 一次真实工具调用的账本摘要；没有账本记录时整项为空，不用工具名伪造调用次数 */
export interface AgentRunToolCall {
  id: string
  name: string
  title: string
  status: 'running' | 'done' | 'failed'
  startedAt?: number
  endedAt?: number
  durationMs?: number
  summary?: string
  error?: string
}

export interface AgentRun {
  id: string
  /** 父 AgentRun id；顶层运行为 null */
  parentId: string | null
  /** 所属会话；编排等独立运行可以为空 */
  会话id?: string
  kind: AgentRunKind
  title: string
  goal: string
  status: AgentRunStatus
  /** 实际使用的模型名；没有拿到时为空串，界面显示“—”，不要伪造 */
  model: string
  /** 实际可用工具名；没有拿到时为空数组 */
  tools: string[]
  /** 逐次工具调用与耗时；只有拿到真实账本或执行事件时才填 */
  toolCalls?: AgentRunToolCall[]
  /** 编排运行所属的持久化定义 id；只有编排根与节点有 */
  orchestrationId?: string
  /** 编排运行 id，用于画布直接打开对应回放 */
  orchestrationRunId?: string
  /** 精确或估算用量；没有数据时为 null */
  tokens: AgentRunTokens | null
  currentStep: string
  /** 0–100；没有可计算进度时为 null，界面不画假进度 */
  progress: number | null
  artifacts: AgentRunArtifact[]
  contextReceipts: AgentRunContextReceipt[]
  /** 该类运行的并发上限；主 Agent 与单个成员为空 */
  concurrencyLimit?: number
  /** 是否可以由界面停止；主任务走对话停止，子 Agent 走注册表停止 */
  canStop: boolean
  startedAt?: number
  endedAt?: number
  note?: string
}

/** 三类运行的并发上限；执行器必须沿用同一组数字，界面只读展示 */
export const Agent并发上限 = {
  subagent: 3,
  team: 3,
  orchestration: 2
} as const

export interface AgentRunSnapshot {
  runs: AgentRun[]
  updatedAt: number
  concurrency: typeof Agent并发上限
}

/** 快照变化只发最小通知，渲染层按会话重新取快照，避免事件里复制整棵树 */
export interface AgentRun变化事件 {
  会话id?: string
  时间: number
}

export interface AgentRunStopResult {
  ok: boolean
  message: string
}
