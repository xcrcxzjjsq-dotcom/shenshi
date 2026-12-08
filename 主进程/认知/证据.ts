/**
 * 认知证据账本。
 *
 * 这里只记录“可追溯的事实”，不保存模型自述：工具结果、产物文件、测试命令、
 * 页面 URL、回答正文。验证器只读这些记录，避免把“模型说完成了”当成完成。
 */
import crypto from 'node:crypto'
import { 获取数据库 } from '../数据层/数据库'
import { 追加智能体事件 } from '../数据层/智能体仓库'
import type {
  上下文收据,
  上下文收据段,
  认知阶段,
  认知阶段记录,
  认知阶段状态,
  认知验证检查,
  认知验证结果,
  认知证据,
  认知证据类型
} from '../../共享/认知'

interface 证据行 {
  id: string
  run_id: string
  step_id: string
  call_id: string
  kind: string
  source: string
  summary: string
  ref: string
  hash: string
  ok: number
  created_at: number
}

interface 验证行 {
  run_id: string
  passed: number
  score: number
  checks_json: string
  evidence_count: number
  note: string
  created_at: number
}

interface 收据行 {
  id: string
  run_id: string
  step: number
  step_id: string
  segments_json: string
  message_count: number
  omitted_count: number
  chars: number
  tokens: number
  created_at: number
}

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').trim().slice(0, 上限)
}

function 解析数组<T>(文本值: string): T[] {
  try {
    const 值 = JSON.parse(文本值 || '[]') as unknown
    return Array.isArray(值) ? (值 as T[]) : []
  } catch {
    return []
  }
}

/** 旧收据段可能来自早期版本或外部写入；读取时统一成前端可消费的形状，坏字段不拖垮整页。 */
function 归一收据段(值: unknown): 上下文收据段 {
  const 项 = (值 && typeof 值 === 'object' ? 值 : {}) as Record<string, unknown>
  return {
    名称: 文本(项.名称 ?? 项.标题, 120) || '未命名段落',
    字符数: Math.max(0, Math.trunc(Number(项.字符数 ?? 项.chars) || 0)),
    估算token: Math.max(0, Math.trunc(Number(项.估算token ?? 项.tokens) || 0)),
    截断: Boolean(项.截断),
    来源: 文本(项.来源 ?? 项.说明, 200)
  }
}

export function 证据哈希(内容: string): string {
  return crypto.createHash('sha256').update(内容).digest('hex')
}

export function 记录认知证据(输入: {
  runId: string
  stepId?: string
  callId?: string
  类型?: 认知证据类型
  来源: string
  摘要: string
  引用?: string
  成功?: boolean
}): 认知证据 {
  const runId = 文本(输入.runId, 120)
  if (!runId) throw new Error('证据必须绑定任务')
  const 类型 = 输入.类型 || '工具'
  const 来源 = 文本(输入.来源, 200) || 类型
  const 摘要 = 文本(输入.摘要, 1200)
  const 引用 = 文本(输入.引用, 1200)
  const hash = 证据哈希(`${runId}|${类型}|${来源}|${引用}|${摘要}`)
  const 记录: 认知证据 = {
    id: `ev_${hash.slice(0, 24)}`,
    runId,
    stepId: 文本(输入.stepId, 120),
    callId: 文本(输入.callId, 120),
    类型,
    来源,
    摘要,
    引用,
    哈希: hash,
    成功: 输入.成功 !== false,
    创建时间: Date.now()
  }
  获取数据库()
    .prepare(
      `INSERT INTO 认知证据表
       (id, run_id, step_id, call_id, kind, source, summary, ref, hash, ok, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         summary = excluded.summary, ref = excluded.ref, ok = excluded.ok, created_at = excluded.created_at`
    )
    .run(
      记录.id,
      记录.runId,
      记录.stepId,
      记录.callId || '',
      记录.类型,
      记录.来源,
      记录.摘要,
      记录.引用,
      记录.哈希,
      记录.成功 ? 1 : 0,
      记录.创建时间
    )
  return 记录
}

export function 读取认知证据(runId: string, 上限 = 80): 认知证据[] {
  const 运行 = 文本(runId, 120)
  if (!运行) return []
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, run_id, step_id, call_id, kind, source, summary, ref, hash, ok, created_at
       FROM 认知证据表 WHERE run_id = ? ORDER BY created_at ASC LIMIT ?`
    )
    .all(运行, Math.max(1, Math.min(500, 上限))) as 证据行[]
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    stepId: String(项.step_id || ''),
    callId: String(项.call_id || ''),
    类型: String(项.kind || '工具') as 认知证据类型,
    来源: String(项.source || ''),
    摘要: String(项.summary || ''),
    引用: String(项.ref || ''),
    哈希: String(项.hash || ''),
    成功: Boolean(项.ok),
    创建时间: Number(项.created_at) || 0
  }))
}

export function 保存认知验证(结果: 认知验证结果): void {
  const runId = 文本(结果.runId, 120)
  if (!runId) throw new Error('验证结果必须绑定任务')
  获取数据库()
    .prepare(
      `INSERT INTO 认知验证表
       (run_id, passed, score, checks_json, evidence_count, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id) DO UPDATE SET
         passed = excluded.passed, score = excluded.score, checks_json = excluded.checks_json,
         evidence_count = excluded.evidence_count, note = excluded.note, created_at = excluded.created_at`
    )
    .run(
      runId,
      结果.通过 ? 1 : 0,
      Math.max(0, Math.min(100, Math.round(结果.分数))),
      JSON.stringify(结果.检查 || []),
      Math.max(0, Math.trunc(结果.证据数 || 0)),
      文本(结果.说明, 1200),
      Number(结果.创建时间) || Date.now()
    )
}

export function 读取认知验证(runId: string): 认知验证结果 | null {
  const 运行 = 文本(runId, 120)
  if (!运行) return null
  const 行 = 获取数据库()
    .prepare(
      `SELECT run_id, passed, score, checks_json, evidence_count, note, created_at
       FROM 认知验证表 WHERE run_id = ?`
    )
    .get(运行) as 验证行 | undefined
  if (!行) return null
  return {
    runId: String(行.run_id),
    通过: Boolean(行.passed),
    分数: Number(行.score) || 0,
    检查: 解析数组<认知验证检查>(String(行.checks_json || '[]')),
    证据数: Number(行.evidence_count) || 0,
    说明: String(行.note || ''),
    创建时间: Number(行.created_at) || 0
  }
}

export function 保存上下文收据(输入: {
  runId: string
  step: number
  stepId?: string
  段落: 上下文收据段[]
  消息数: number
  省略数?: number
}): 上下文收据 {
  const runId = 文本(输入.runId, 120)
  if (!runId) throw new Error('上下文收据必须绑定任务')
  const 段落 = (Array.isArray(输入.段落) ? 输入.段落 : []).slice(0, 80).map((项) => ({
    名称: 文本(项.名称, 120) || '未命名段',
    字符数: Math.max(0, Math.trunc(Number(项.字符数) || 0)),
    估算token: Math.max(0, Math.trunc(Number(项.估算token) || 0)),
    截断: Boolean(项.截断),
    来源: 文本(项.来源, 200)
  }))
  const 记录: 上下文收据 = {
    id: crypto.randomUUID(),
    runId,
    step: Math.max(0, Math.trunc(Number(输入.step) || 0)),
    stepId: 文本(输入.stepId, 120),
    段落,
    消息数: Math.max(0, Math.trunc(Number(输入.消息数) || 0)),
    省略数: Math.max(0, Math.trunc(Number(输入.省略数) || 0)),
    总字符: 段落.reduce((和, 项) => 和 + 项.字符数, 0),
    估算token: 段落.reduce((和, 项) => 和 + 项.估算token, 0),
    创建时间: Date.now()
  }
  获取数据库()
    .prepare(
      `INSERT INTO 上下文收据表
       (id, run_id, step, step_id, segments_json, message_count, omitted_count, chars, tokens, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      记录.id,
      记录.runId,
      记录.step,
      记录.stepId,
      JSON.stringify(记录.段落),
      记录.消息数,
      记录.省略数,
      记录.总字符,
      记录.估算token,
      记录.创建时间
    )
  return 记录
}

export function 读取上下文收据(runId: string, 上限 = 20): 上下文收据[] {
  const 运行 = 文本(runId, 120)
  if (!运行) return []
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, run_id, step, step_id, segments_json, message_count, omitted_count, chars, tokens, created_at
       FROM 上下文收据表 WHERE run_id = ? ORDER BY step DESC, created_at DESC LIMIT ?`
    )
    .all(运行, Math.max(1, Math.min(100, 上限))) as 收据行[]
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    step: Number(项.step) || 0,
    stepId: String(项.step_id || ''),
    段落: 解析数组<unknown>(String(项.segments_json || '[]')).map(归一收据段),
    消息数: Number(项.message_count) || 0,
    省略数: Number(项.omitted_count) || 0,
    总字符: Number(项.chars) || 0,
    估算token: Number(项.tokens) || 0,
    创建时间: Number(项.created_at) || 0
  }))
}

/** 阶段只是事件投影；读取时按 seq 还原，不额外生成第二份真实状态。 */
export function 记录认知阶段(
  runId: string,
  阶段: 认知阶段,
  状态: 认知阶段状态,
  说明 = '',
  进度 = 0
): void {
  try {
    追加智能体事件(runId, 'phase', {
      阶段,
      状态,
      说明: 文本(说明, 300),
      进度: Math.max(0, Math.min(100, Math.round(进度)))
    })
  } catch {
    // 阶段投影失败不应阻断任务主流程
  }
}

export function 读取认知阶段(runId: string): 认知阶段记录[] {
  const 运行 = 文本(runId, 120)
  if (!运行) return []
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, payload_json, created_at FROM 智能体事件表
       WHERE run_id = ? AND type = 'phase' ORDER BY seq ASC LIMIT 120`
    )
    .all(运行) as Array<{ id: string; payload_json: string; created_at: number }>
  return 行.map((项) => {
    let 载荷: Record<string, unknown> = {}
    try {
      载荷 = JSON.parse(String(项.payload_json || '{}')) as Record<string, unknown>
    } catch {
      载荷 = {}
    }
    return {
      id: String(项.id),
      runId: 运行,
      阶段: String(载荷.阶段 || '执行') as 认知阶段,
      状态: String(载荷.状态 || '进行中') as 认知阶段状态,
      说明: String(载荷.说明 || ''),
      进度: Math.max(0, Math.min(100, Number(载荷.进度) || 0)),
      创建时间: Number(项.created_at) || 0
    }
  })
}

export function 认知账本统计(): { 证据数: number; 验证总数: number; 验证通过数: number; 收据数: number } {
  const 库 = 获取数据库()
  const 取数 = (sql: string) => {
    try {
      const 行 = 库.prepare(sql).get() as { n?: number } | undefined
      return Number(行?.n || 0)
    } catch {
      return 0
    }
  }
  const 验证总数 = 取数('SELECT COUNT(*) AS n FROM 认知验证表')
  const 验证通过数 = 取数('SELECT COUNT(*) AS n FROM 认知验证表 WHERE passed = 1')
  return {
    证据数: 取数('SELECT COUNT(*) AS n FROM 认知证据表'),
    验证总数,
    验证通过数,
    收据数: 取数('SELECT COUNT(*) AS n FROM 上下文收据表')
  }
}
