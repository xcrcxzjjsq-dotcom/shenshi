import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { 读取智能体事件, 读取智能体检查点 } from './账本'
import type { 智能体事件, 智能体调用树节点 } from '../../共享/智能体'

/**
 * 阶段 3 · 恢复器与调用树（3.2 B3 / 3.3 验收第 2、3 条）。
 *
 * 恢复不是重拼提示：从持久账本读检查点与事件，重建「账本游标 + 已完成幂等集 + 待确认副作用」，
 * 供代理循环按幂等键跳过已完成步骤、对副作用步骤走「确认已执行」分支，而不是把历史拼成一段话再让模型猜。
 * 事件流同时可构建成 JSON 调用树（阶段 4 前端运行树的数据源）。
 */

export interface 已完成步骤 {
  幂等键: string
  工具: string
  步骤: number
  结果摘要: string
  副作用: boolean
  副作用已确认: boolean
}

export interface 恢复视图 {
  runId: string
  /** 账本游标：检查点 state 记录的事件 seq；-1 表示无检查点（全新运行） */
  账本游标: number
  /** 检查点记录的步号；恢复从 检查点步 继续，保证步骤序号与幂等键和原运行一致 */
  检查点步: number
  /** 账本事件总数（游标之后还有多少事件） */
  事件总数: number
  /** 已完成且可安全跳过的幂等键集合（非副作用已完成，或副作用已确认） */
  已完成幂等: Set<string>
  已完成明细: 已完成步骤[]
  /** 有意图但无结果、且为副作用：重放时必须走「确认已执行」，不得重跑 */
  待确认副作用: string[]
  /** 出现过未确认副作用的工具名；同工具重放时按「确认已执行」兜底 */
  待确认工具: string[]
  /** 有意图但无结果、且为只读：可安全重跑 */
  待重试: string[]
  计划: unknown
  已完成步骤标题: string[]
  预算余额: unknown
  工作区指纹: unknown
  /** 供调用方落日志的说明行（验收要求「日志里能看到读到账本游标」） */
  日志: string[]
}

function 文本(值: unknown): string {
  return typeof 值 === 'string' ? 值 : 值 == null ? '' : String(值)
}

function 幂等键(负载: Record<string, unknown>): string {
  return 文本(负载.幂等键)
}

/** 从账本重建恢复视图。纯读，不写库、不改运行状态。 */
export function 建立恢复视图(runId: string, 事件上限 = 2000): 恢复视图 {
  const 检查点 = 读取智能体检查点(runId)
  const 事件 = 读取智能体事件(runId, 事件上限)
  const 意图 = new Map<string, { 工具: string; 步骤: number; 副作用: boolean }>()
  const 结果 = new Map<string, { 工具: string; 步骤: number; ok: boolean; 摘要: string; 副作用: boolean; 副作用已确认: boolean }>()

  for (const 项 of 事件) {
    const 负载 = (项.payload || {}) as Record<string, unknown>
    if (项.type === 'tool_call') {
      const 键 = 幂等键(负载)
      if (!键) continue
      意图.set(键, {
        工具: 文本(负载.tool),
        步骤: Number(负载.step) || 0,
        副作用: 负载.副作用 === true
      })
      continue
    }
    if (项.type === 'tool_result') {
      const 键 = 幂等键(负载)
      if (!键) continue
      结果.set(键, {
        工具: 文本(负载.tool),
        步骤: Number(负载.step) || 0,
        ok: 负载.ok === true,
        摘要: 文本(负载.result).slice(0, 200),
        副作用: 负载.副作用 === true,
        副作用已确认: 负载.副作用已确认 === true
      })
    }
  }

  const 已完成明细: 已完成步骤[] = []
  const 已完成幂等 = new Set<string>()
  for (const [键, 值] of 结果) {
    if (!值.ok) continue
    // 副作用步骤只有明确「确认已执行」后才算完成；未确认的留待确认
    if (值.副作用 && !值.副作用已确认) continue
    已完成幂等.add(键)
    已完成明细.push({ 幂等键: 键, 工具: 值.工具, 步骤: 值.步骤, 结果摘要: 值.摘要, 副作用: 值.副作用, 副作用已确认: 值.副作用已确认 })
  }

  const 待确认副作用: string[] = []
  const 待确认工具集 = new Set<string>()
  const 待重试: string[] = []
  for (const [键, 值] of 意图) {
    const 已有结果 = 结果.get(键)
    if (已有结果) {
      // 执行失败/超时的副作用：无法判断副作用是否已发生（命令可能已写盘），恢复时同样不重放
      if (已有结果.副作用 && !已有结果.副作用已确认 && !已有结果.ok) {
        待确认副作用.push(键)
        if (值.工具) 待确认工具集.add(值.工具)
      }
      continue
    }
    if (值.副作用) {
      待确认副作用.push(键)
      if (值.工具) 待确认工具集.add(值.工具)
    } else 待重试.push(键)
  }

  已完成明细.sort((甲, 乙) => 甲.步骤 - 乙.步骤)
  const 检查点状态 = (检查点?.state || {}) as Record<string, unknown>
  const 游标 = 检查点状态.账本游标 != null ? Number(检查点状态.账本游标) || 0 : 检查点 ? Number(检查点.seq) || 0 : -1
  const 检查点步 = 检查点 ? Math.max(0, Number(检查点.seq) || 0) : 0
  const 日志 = [
    `[恢复] runId=${runId} 读到账本游标=${游标} 检查点步=${检查点步} 事件总数=${事件.length}`,
    `[恢复] 已完成幂等=${已完成幂等.size} 待确认副作用=${待确认副作用.length} 待确认工具=${Array.from(待确认工具集).join(',') || '无'} 待重试=${待重试.length}`
  ]

  return {
    runId,
    账本游标: 游标,
    检查点步,
    事件总数: 事件.length,
    已完成幂等,
    已完成明细,
    待确认副作用,
    待确认工具: Array.from(待确认工具集),
    待重试,
    计划: 检查点状态.计划 ?? null,
    已完成步骤标题: Array.isArray(检查点状态.已完成步骤) ? (检查点状态.已完成步骤 as string[]) : [],
    预算余额: 检查点状态.预算余额 ?? null,
    工作区指纹: 检查点状态.工作区指纹 ?? null,
    日志
  }
}

/**
 * 恢复期决策：给定幂等键（可选工具名）返回处理方式。
 * - '复用账本'：已完成，直接用账本结果，不执行；
 * - '确认已执行'：副作用有意图无结果（或结果失败无法确认），视为上次已执行，不重跑；
 *   同一工具名存在未确认副作用时也按此兜底，避免模型重放时参数文本变化导致写操作重复发生；
 * - '执行'：未见过且无同工具未确认副作用，正常执行。
 */
export type 恢复决定 = '复用账本' | '确认已执行' | '执行'

export function 取恢复决定(视图: 恢复视图, 键: string, 工具名 = ''): 恢复决定 {
  if (!键) return '执行'
  if (视图.已完成幂等.has(键)) return '复用账本'
  if (视图.待确认副作用.includes(键)) return '确认已执行'
  const 工具 = String(工具名 || '').trim()
  if (工具 && Array.isArray(视图.待确认工具) && 视图.待确认工具.includes(工具)) return '确认已执行'
  return '执行'
}

/**
 * 把恢复视图渲染成一段系统上下文（阶段 3 遗留 B1）。
 * 续跑不再靠「把历史重拼成一条用户提示」：断点信息由账本读出来注入系统段，
 * 用户侧只发一句「继续上次未完成的任务」，避免模型靠猜历史。
 */
export function 渲染恢复上下文(视图: 恢复视图, 每类上限 = 12): string {
  const 条 = (列表: string[], 上限 = 每类上限) => {
    const 截 = 列表.slice(0, 上限)
    return 截.join('、') + (列表.length > 上限 ? ` 等 ${列表.length} 项` : '')
  }
  const 行: string[] = ['【断点恢复】这是被中断后继续的同一次运行，步骤序号与幂等键续原运行，不要从头重做。']
  if (视图.已完成步骤标题.length) 行.push(`- 已确认完成的步骤：${条(视图.已完成步骤标题)}`)
  if (视图.已完成明细.length) 行.push(`- 账本里已有结果的工具调用：${视图.已完成明细.length} 条（重复调用会直接复用账本结果，不会重跑）`)
  if (视图.待确认副作用.length) {
    行.push(`- 已执行过但没记账的副作用：${条(视图.待确认副作用)}（按「已执行」处理，绝不要重放）`)
  }
  if (视图.待确认工具.length) 行.push(`- 这些工具上次可能已产生副作用：${条(视图.待确认工具)}（再次调用按「已执行」处理）`)
  if (视图.待重试.length) 行.push(`- 可安全重试的只读步骤：${条(视图.待重试)}`)
  const 计划 = Array.isArray(视图.计划)
    ? (视图.计划 as Array<Record<string, unknown>>)
        .map((项) => `${文本(项.状态 || 项.status) || 'pending'}:${文本(项.步骤 || 项.step)}`)
        .filter((项) => !项.endsWith(':') || 项.length > 4)
    : []
  if (计划.length) 行.push(`- 检查点里的计划：${条(计划)}`)
  行.push(`- 下一步：先用 update_plan 保留已完成步骤、标出当前步，再从断点继续；已成功的写操作不要重复执行。`)
  return 行.join('\n')
}

export type 调用树节点 = 智能体调用树节点

/**
 * 工作区状态指纹（3.1 第 3 条检查点内容）：顶层条目名+类型（限 200 项）的 sha256 前 16 位。
 * 轻量、不遍历全树；用于恢复时判断工作区顶层是否被外部改动。
 */
export function 工作区指纹(根: string, 上限 = 200): string {
  const 目录 = String(根 || '').trim()
  if (!目录) return ''
  try {
    if (!fs.existsSync(目录)) return ''
    const 项 = fs
      .readdirSync(目录, { withFileTypes: true })
      .slice(0, 上限)
      .sort((甲, 乙) => (甲.name < 乙.name ? -1 : 甲.name > 乙.name ? 1 : 0))
      .map((项) => `${项.name}:${项.isDirectory() ? 'd' : 项.isSymbolicLink() ? 'l' : 'f'}`)
    const 料 = `${path.resolve(目录)}|${项.join('|')}`
    return crypto.createHash('sha256').update(料).digest('hex').slice(0, 16)
  } catch {
    return ''
  }
}

/** 事件流 → JSON 调用树（run 根节点，step 分组，tool 子节点带调用/结果状态）。 */
export function 构建调用树(runId: string, 事件上限 = 2000): 调用树节点 {
  const 事件 = 读取智能体事件(runId, 事件上限)
  const 根: 调用树节点 = { id: runId, kind: 'run', label: `运行 ${runId}`, status: '运行中', children: [] }
  const 步骤节点 = new Map<string, 调用树节点>()
  const 工具节点 = new Map<string, 调用树节点>()
  for (const 项 of 事件) {
    const 负载 = (项.payload || {}) as Record<string, unknown>
    if (项.type === 'run_started') 根.status = '运行中'
    else if (项.type === 'run_finished') 根.status = 文本(负载.状态) || '已完成'
    else if (项.type === 'plan_updated') {
      const 计划 = Array.isArray(负载.计划) ? 负载.计划 : []
      for (const 项2 of 计划) {
        const 记录 = (项2 || {}) as Record<string, unknown>
        const 标签 = 文本(记录.步骤 || 记录.step)
        if (!标签) continue
        const 键 = `${runId}:plan:${标签}`
        if (步骤节点.has(键)) continue
        const 节点: 调用树节点 = { id: 键, kind: 'step', label: 标签, status: 文本(记录.状态 || 记录.status) || 'pending', children: [] }
        步骤节点.set(键, 节点)
        根.children.push(节点)
      }
    } else if (项.type === 'step_started') {
      const 键 = 文本(负载.callId) || `${runId}:step:${Number(负载.step) || 0}`
      if (步骤节点.has(键)) continue
      const 节点: 调用树节点 = { id: 键, kind: 'step', label: `第${Number(负载.step) || 0}步 ${文本(负载.tool) || 文本(负载.kind)}`, status: '运行中', children: [] }
      步骤节点.set(键, 节点)
      根.children.push(节点)
    } else if (项.type === 'tool_call') {
      const 键 = 文本(负载.callId)
      const 父 = 步骤节点.get(键)
      const 节点: 调用树节点 = { id: 键 || `tool:${工具节点.size}`, kind: 'tool', label: 文本(负载.tool), status: '调用中', 幂等键: 幂等键(负载) || undefined, children: [] }
      工具节点.set(键, 节点)
      if (父) 父.children.push(节点)
      else 根.children.push(节点)
    } else if (项.type === 'tool_result') {
      const 键 = 文本(负载.callId)
      const 节点 = 工具节点.get(键)
      if (节点) {
        节点.status = 负载.ok === true ? '成功' : '失败'
        if (负载.来自账本 === true) 节点.status = '复用账本'
        if (文本(负载.恢复方式) === '确认已执行') 节点.status = '确认已执行'
        // 步骤节点的状态跟随其工具结果，避免全部工具成功却仍显示「运行中」
        const 父步骤 = 步骤节点.get(键)
        if (父步骤) 父步骤.status = 节点.status
      }
    }
  }
  return 根
}
