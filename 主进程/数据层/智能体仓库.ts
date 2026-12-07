import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 获取数据库 } from './数据库'
import { 审计权限决定 } from './审计链'
import { 数据目录 } from '../基础/路径'

import type {
  智能体事件,
  智能体事件类型,
  智能体权限决定,
  智能体权限动作,
  智能体权限范围,
  智能体权限决策记录,
  智能体权限沙箱,
  智能体检查点
} from '../../共享/智能体'

// 原先账本通过内核能力访问数据层；下沉到数据层后直接走模块内函数。

/**
 * Agent Kernel 的持久账本。
 *
 * - 事件表只追加，不覆盖；用于运行树、审计、崩溃后恢复和 UI 回放。
 * - 权限表记录每一次 allow/deny，默认拒绝必须能留下证据。
 * - 检查点保存最小可恢复状态，不把整段上下文重复写库。
 */

const 事件载荷上限 = 16_000

function 序列化(值: unknown): string {
  try {
    const 文本 = JSON.stringify(值 ?? {})
    if (!文本) return '{}'
    if (文本.length <= 事件载荷上限) return 文本
    return JSON.stringify({ truncated: true, preview: 文本.slice(0, 事件载荷上限) })
  } catch {
    return JSON.stringify({ serialization_error: true })
  }
}

function 解析对象(文本: string): Record<string, unknown> {
  try {
    const 值 = JSON.parse(文本 || '{}') as unknown
    return 值 && typeof 值 === 'object' && !Array.isArray(值) ? (值 as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function 要求文本(值: string, 名称: string): string {
  const 文本 = String(值 || '').trim()
  if (!文本) throw new Error(`${名称}不能为空`)
  return 文本
}

/** 每步事件同时落一份 JSONL，出问题时不用打开数据库也能复盘；写日志失败不影响主流程 */
function 追加事件日志(事件: 智能体事件): void {
  try {
    const 目录 = path.join(数据目录(), '日志')
    fs.mkdirSync(目录, { recursive: true })
    const 日期 = new Date(事件.at)
    const 天 = `${日期.getFullYear()}${String(日期.getMonth() + 1).padStart(2, '0')}${String(日期.getDate()).padStart(2, '0')}`
    fs.appendFileSync(path.join(目录, `智能体-${天}.jsonl`), `${JSON.stringify(事件)}\n`, 'utf-8')
  } catch {
    // 磁盘满、目录被占用等只影响日志，不影响事件入库
  }
}

export function 追加智能体事件(
  runId: string,
  type: 智能体事件类型,
  payload: Record<string, unknown> = {}
): 智能体事件 {
  const 运行 = 要求文本(runId, 'runId')
  const 连接 = 获取数据库()
  const 现在 = Date.now()
  const 事件 = 连接.transaction(() => {
    const 编号 = 连接
      .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM 智能体事件表 WHERE run_id = ?')
      .get(运行) as { seq?: number } | undefined
    const seq = Number(编号?.seq || 0) + 1
    const id = crypto.randomUUID()
    连接
      .prepare(
        'INSERT INTO 智能体事件表 (id, run_id, seq, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, 运行, seq, type, 序列化(payload), 现在)
    return { id, runId: 运行, seq, type, at: 现在, payload }
  }).immediate()
  追加事件日志(事件)
  return 事件
}

export function 读取智能体事件(runId: string, limit = 400): 智能体事件[] {
  const 运行 = 要求文本(runId, 'runId')
  const 上限 = Math.max(1, Math.min(2000, limit))
  const 连接 = 获取数据库()
  const 取 = (方向: 'ASC' | 'DESC', 条数: number) =>
    连接
      .prepare(
        `SELECT id, run_id, seq, type, payload_json, created_at
         FROM 智能体事件表 WHERE run_id = ? ORDER BY seq ${方向} LIMIT ?`
      )
      .all(运行, 条数) as Array<Record<string, unknown>>
  // 先取最近的窗口：长任务超上限时，丢开头也绝不能丢最新的记账（否则恢复会误重放已执行的写操作）
  const 尾部 = 取('DESC', 上限)
  // 命中上限说明前面还有事件，再补读开头一小段，保住 run_started / plan_updated 这类窗口起点
  const 头部 = 尾部.length >= 上限 ? 取('ASC', Math.min(50, 上限)) : []
  const 合并 = new Map<number, Record<string, unknown>>()
  for (const 项 of [...头部, ...尾部]) 合并.set(Number(项.seq) || 0, 项)
  return [...合并.entries()]
    .sort((甲, 乙) => 甲[0] - 乙[0])
    .map(([, 项]) => ({
      id: String(项.id),
      runId: String(项.run_id),
      seq: Number(项.seq) || 0,
      type: String(项.type) as 智能体事件类型,
      at: Number(项.created_at) || 0,
      payload: 解析对象(String(项.payload_json || '{}'))
    }))
}

export function 记录智能体权限(input: {
  runId: string
  stepId?: string
  action: 智能体权限动作
  target?: string
  scope?: 智能体权限范围
  decision: 智能体权限决定
  reason?: string
}): 智能体权限决策记录 {
  const id = crypto.randomUUID()
  const 现在 = Date.now()
  const 记录: 智能体权限决策记录 = {
    id,
    runId: 要求文本(input.runId, 'runId'),
    stepId: String(input.stepId || '').slice(0, 120),
    action: input.action,
    target: String(input.target || '').slice(0, 1200),
    scope: input.scope || 'once',
    decision: input.decision,
    reason: String(input.reason || '').slice(0, 500),
    at: 现在
  }
  获取数据库()
    .prepare(
      `INSERT INTO 智能体权限表 (id, run_id, step_id, action, target, scope, decision, reason, sandbox_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
    )
    .run(
      记录.id,
      记录.runId,
      记录.stepId,
      记录.action,
      记录.target,
      记录.scope,
      记录.decision,
      记录.reason,
      记录.at
    )
  // 同一条决定同时进软件内核审计区：业务库可清、审计区不可删
  审计权限决定({
    会话: 记录.runId,
    动作: 记录.action,
    目标: 记录.target,
    决定: 记录.decision,
    原因: 记录.reason
  })
  return 记录
}

/** 命令执行结束后，把沙箱事实补写到同一条权限记录，不新造一条“重复授权”。 */
export function 更新智能体权限沙箱(id: string, 沙箱: 智能体权限沙箱): void {
  const 编号 = String(id || '').trim()
  if (!编号) return
  获取数据库()
    .prepare('UPDATE 智能体权限表 SET sandbox_json = ? WHERE id = ?')
    .run(序列化(沙箱), 编号)
}

function 解析沙箱(文本: string): 智能体权限沙箱 | undefined {
  const 值 = 解析对象(文本)
  if (typeof 值.命令 !== 'string' || !值.命令) return undefined
  return {
    命令: 值.命令,
    是否沙箱: 值.是否沙箱 === true,
    AppContainer: String(值.AppContainer || ''),
    退出码: typeof 值.退出码 === 'number' && Number.isFinite(值.退出码) ? 值.退出码 : null,
    超时: 值.超时 === true,
    强制终止: 值.强制终止 === true
  }
}

export function 读取智能体权限(runId: string, limit = 200): 智能体权限决策记录[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, run_id, step_id, action, target, scope, decision, reason, sandbox_json, created_at
       FROM 智能体权限表 WHERE run_id = ? ORDER BY created_at ASC LIMIT ?`
    )
    .all(要求文本(runId, 'runId'), Math.max(1, Math.min(1000, limit))) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    stepId: String(项.step_id || ''),
    action: String(项.action) as 智能体权限动作,
    target: String(项.target || ''),
    scope: String(项.scope) as 智能体权限范围,
    decision: String(项.decision) as 智能体权限决定,
    reason: String(项.reason || ''),
    sandbox: 解析沙箱(String(项.sandbox_json || '{}')),
    at: Number(项.created_at) || 0
  }))
}

export function 保存智能体检查点(input: {
  runId: string
  seq: number
  state: Record<string, unknown>
}): 智能体检查点 {
  const runId = 要求文本(input.runId, 'runId')
  const 现在 = Date.now()
  const seq = Math.max(0, Number(input.seq) || 0)
  获取数据库()
    .prepare(
      `INSERT INTO 智能体检查点表 (run_id, seq, state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(run_id) DO UPDATE SET seq = excluded.seq, state_json = excluded.state_json, updated_at = excluded.updated_at`
    )
    .run(runId, seq, 序列化(input.state), 现在)
  return { runId, seq, at: 现在, state: input.state }
}

export function 读取智能体检查点(runId: string): 智能体检查点 | null {
  const 行 = 获取数据库()
    .prepare('SELECT run_id, seq, state_json, updated_at FROM 智能体检查点表 WHERE run_id = ?')
    .get(要求文本(runId, 'runId')) as Record<string, unknown> | undefined
  if (!行) return null
  return {
    runId: String(行.run_id),
    seq: Number(行.seq) || 0,
    at: Number(行.updated_at) || 0,
    state: 解析对象(String(行.state_json || '{}'))
  }
}

/** 删除一次运行的内核账本；任务步骤/产物仍由任务仓库负责 */
export function 清理智能体账本(runId: string): void {
  const 连接 = 获取数据库()
  const 运行 = 要求文本(runId, 'runId')
  连接.transaction(() => {
    连接.prepare('DELETE FROM 智能体事件表 WHERE run_id = ?').run(运行)
    连接.prepare('DELETE FROM 智能体权限表 WHERE run_id = ?').run(运行)
    连接.prepare('DELETE FROM 智能体检查点表 WHERE run_id = ?').run(运行)
  }).immediate()
}
