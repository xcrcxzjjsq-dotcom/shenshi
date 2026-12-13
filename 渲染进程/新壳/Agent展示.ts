import type { AgentRun, AgentRunKind, AgentRunStatus } from '../../共享/多智能体'

export const Agent状态文案: Record<AgentRunStatus, string> = {
  pending: '待运行',
  running: '运行中',
  waiting: '等待审批',
  done: '已完成',
  partial: '部分完成',
  failed: '失败',
  stopped: '已停止',
  skipped: '已跳过'
}

export const Agent种类文案: Record<AgentRunKind, string> = {
  main: '主 Agent',
  team: '专家团',
  expert: '专家',
  subagent: '子智能体',
  orchestration: '编排',
  node: '节点'
}

export function 是Agent终态(状态: AgentRunStatus): boolean {
  return 状态 === 'done' || 状态 === 'partial' || 状态 === 'failed' || 状态 === 'stopped' || 状态 === 'skipped'
}

export function 格式Token(值?: number | null): string {
  const 数 = Math.max(0, Math.round(Number(值) || 0))
  if (!数) return '—'
  if (数 >= 1_000_000) return `${(数 / 1_000_000).toFixed(1)}M`
  if (数 >= 1000) return `${(数 / 1000).toFixed(1)}k`
  return 数.toLocaleString('zh-CN')
}

/** 把毫秒转成可读耗时；没有真实起止时间时返回破折号，不用 0 冒充 */
export function 格式耗时(值?: number | null): string {
  const 数 = Number(值)
  if (!Number.isFinite(数) || 数 < 0) return '—'
  if (数 < 1000) return `${Math.round(数)}ms`
  if (数 < 60_000) return `${(数 / 1000).toFixed(1)}s`
  const 分 = Math.floor(数 / 60_000)
  const 秒 = Math.round((数 % 60_000) / 1000)
  return `${分}m ${String(秒).padStart(2, '0')}s`
}

export function Agent用量(run: AgentRun): string {
  const 总 = Math.max(0, Math.round(Number(run.tokens?.total) || 0))
  if (!总) return '—'
  return `${run.tokens?.estimated ? '约 ' : ''}${格式Token(总)}`
}

export function Agent工具数(run: AgentRun): string {
  const 调用数 = run.toolCalls?.length || 0
  if (调用数) return `${调用数} 次调用`
  return run.tools.length ? `${run.tools.length} 个工具` : '— 工具'
}

export function Agent模型名(run: AgentRun): string {
  return run.model.trim() || '—'
}

export function 短时间(值?: number): string {
  if (!值) return ''
  const 日期 = new Date(值)
  if (Number.isNaN(日期.getTime())) return ''
  return `${String(日期.getHours()).padStart(2, '0')}:${String(日期.getMinutes()).padStart(2, '0')}:${String(日期.getSeconds()).padStart(2, '0')}`
}

export interface Agent树项 {
  run: AgentRun
  层: number
  children: Agent树项[]
}

/** 按 parentId 组树；父节点缺失或跨会话时当作根，避免整棵子树消失 */
export function 建Agent树(runs: AgentRun[]): Agent树项[] {
  const 表 = new Map(runs.map((项) => [项.id, 项]))
  const 子表 = new Map<string, AgentRun[]>()
  const 根: AgentRun[] = []
  for (const 项 of runs) {
    if (项.parentId && 表.has(项.parentId)) {
      const 组 = 子表.get(项.parentId) ?? []
      组.push(项)
      子表.set(项.parentId, 组)
    } else {
      根.push(项)
    }
  }
  const 排序 = (左: AgentRun, 右: AgentRun): number =>
    (左.startedAt ?? 0) - (右.startedAt ?? 0) || 左.title.localeCompare(右.title, 'zh-CN')
  根.sort(排序)
  const 造 = (项: AgentRun, 层: number, 已访问: Set<string>): Agent树项 => {
    已访问.add(项.id)
    const 子 = (子表.get(项.id) ?? []).filter((子项) => !已访问.has(子项.id)).sort(排序)
    return { run: 项, 层, children: 子.map((子项) => 造(子项, 层 + 1, 已访问)) }
  }
  const 已访问 = new Set<string>()
  return 根.map((项) => 造(项, 0, 已访问))
}

export function 拍平Agent树(树: Agent树项[]): Agent树项[] {
  const 结果: Agent树项[] = []
  const 走 = (项: Agent树项): void => {
    结果.push(项)
    for (const 子 of 项.children) 走(子)
  }
  for (const 根 of 树) 走(根)
  return 结果
}

/** 运行中的 Agent 才进对话车道；待调度节点留给右栏树，避免车道被排队项占满 */
export function 取活跃Agent(runs: AgentRun[]): AgentRun[] {
  return 拍平Agent树(建Agent树(runs))
    .map((项) => 项.run)
    .filter((项) => !是Agent终态(项.status) && 项.status !== 'pending')
}
