import crypto from 'node:crypto'
import { 获取数据库 } from './数据库'
import { 解析工具产物, type 产物解析输入 } from './产物登记'
import { 读取智能体事件, 读取智能体操作记录, 读取智能体检查点 } from './智能体仓库'
import { 取能力, 取能力模块 } from '../内核/能力'
const 进化租约 = 取能力模块<typeof import('../进化/租约')>('进化.租约', '数据层')
const { 获取租约, 续租, 释放租约, 租约有效 } = 进化租约
type 调度租约 = import('../进化/租约').调度租约

// 系统通知经内核派发，调用方 '数据层'；惰性调用，避免装配期就解析容器
const 通知任务终态 = (...参数: Parameters<typeof import('../通知/任务通知').通知任务终态>) =>
  取能力<typeof import('../通知/任务通知').通知任务终态>('系统通知.任务终态', '数据层')(...参数)
import type { 智能体事件, 智能体操作记录, 智能体检查点 } from '../../共享/智能体'
import type { 任务合同, 任务预演, 认知证据, 认知验证结果, 上下文收据, 认知阶段记录, 认知记忆 } from '../../共享/认知'
import type { 执行轨迹 } from '../../共享/类型'

const 本进程任务者 = `pid-${process.pid}`
export const 任务运行失效毫秒 = 2 * 60_000
const 本进程任务租约 = new Map<string, 调度租约>()

function 任务租约域(runId: string): string {
  return `task:${runId}`
}

export interface 任务计划项 {
  步骤: string
  状态: 'pending' | 'in_progress' | 'completed' | 'failed'
  验收?: string
}

export interface 任务步骤记录 {
  id: string
  runId: string
  seq: number
  title: string
  tool: string
  callId?: string
  status: string
  /** 沙箱/用户拒绝导致的未执行；拒绝不算工具失败，不累加 failed_steps */
  拒绝?: boolean
  input: string
  result: string
  error: string
  attempt: number
  startedAt: number
  endedAt: number
}

export interface 任务产物记录 {
  id: string
  runId: string
  stepId: string
  kind: string
  path: string
  size: number
  createdAt: number
}

export interface 任务运行记录 {
  id: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  plan: 任务计划项[]
  summary: string
  model: string
  /** 任务来源：对话 / 技能 / 定时 / 系统 */
  source: string
  /** 由哪个编排定义触发；普通对话为空 */
  orchestrationId: string
  /** 执行前冻结的合同与预演；旧任务为空 */
  contract?: 任务合同 | null
  preflight?: 任务预演 | null
  startedAt: number
  endedAt: number
  stepsCount: number
  failedSteps: number
  artifactsCount: number
  steps?: 任务步骤记录[]
  artifacts?: 任务产物记录[]
  permissions?: 智能体操作记录[]
  agentEvents?: 智能体事件[]
  checkpoint?: 智能体检查点 | null
  verification?: 认知验证结果 | null
  evidence?: 认知证据[]
  contextReceipts?: 上下文收据[]
  memories?: 认知记忆[]
  phases?: 认知阶段记录[]
}

export interface 任务产物总览项 {
  id: string
  runId: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  kind: string
  path: string
  size: number
  createdAt: number
}

export interface 任务统计 {
  total: number
  success: number
  failed: number
  stopped: number
  running: number
  successRate: number
  avgDurationMs: number
}

function 连接() {
  return 获取数据库()
}

function 解析计划(文本: string): 任务计划项[] {
  try {
    const 原值 = JSON.parse(文本 || '[]') as unknown
    if (!Array.isArray(原值)) return []
    return 原值
      .map((项) => {
        const 记录 = 项 as Record<string, unknown>
        const 状态 = String(记录.状态 || 记录.status || 'pending')
        return {
          步骤: String(记录.步骤 || 记录.step || '').slice(0, 300),
          状态: (['pending', 'in_progress', 'completed', 'failed'].includes(状态) ? 状态 : 'pending') as 任务计划项['状态'],
          验收: String(记录.验收 || 记录.done_when || '').slice(0, 300)
        }
      })
      .filter((项) => 项.步骤)
      .slice(0, 12)
  } catch {
    return []
  }
}

function 解析合同(文本: string): 任务合同 | null {
  try {
    const 原值 = JSON.parse(文本 || '{}') as Record<string, unknown>
    if (!原值 || typeof 原值 !== 'object' || Array.isArray(原值)) return null
    const 合同 = 原值 as unknown as 任务合同
    return 合同.目标 ? 合同 : null
  } catch {
    return null
  }
}

function 解析预演(文本: string): 任务预演 | null {
  try {
    const 原值 = JSON.parse(文本 || '{}') as Record<string, unknown>
    if (!原值 || typeof 原值 !== 'object' || Array.isArray(原值)) return null
    const 预演 = 原值 as unknown as 任务预演
    return typeof 预演.风险分 === 'number' ? 预演 : null
  } catch {
    return null
  }
}

export function 开始任务(输入: {
  id?: string
  conversationId: string
  goal: string
  model?: string
  source?: string
  orchestrationId?: string
}): 任务运行记录 {
  const id = 输入.id || crypto.randomUUID()
  const 现在 = Date.now()
  const lease = 获取租约(任务租约域(id), 本进程任务者, 任务运行失效毫秒)
  本进程任务租约.set(id, lease)
  try {
    连接()
      .prepare(
        `INSERT INTO 任务运行表
         (id, conversation_id, goal, status, plan_json, summary, model, source, orchestration_id,
          contract_json, preflight_json, started_at, ended_at, steps_count, failed_steps, artifacts_count)
         VALUES (?, ?, ?, '运行中', '[]', '', ?, ?, ?, '{}', '{}', ?, 0, 0, 0, 0)`
      )
      .run(
        id,
        输入.conversationId,
        输入.goal.slice(0, 4000),
        输入.model || '',
        (输入.source || '对话').slice(0, 40),
        (输入.orchestrationId || '').slice(0, 120),
        现在
      )
  } catch (错误) {
    释放租约(lease)
    本进程任务租约.delete(id)
    throw 错误
  }
  return 取任务(id)!
}

/**
 * 从一条已有运行复制出分支运行：只复制到指定序号为止的步骤、产物和已发生的模型用量，
 * 不重新执行工具。新运行归属于分叉后的会话，聊天区因此还能看到 TRACE、回放和再次分叉。
 */
export function 创建分叉任务运行(输入: {
  会话id: string
  源运行id: string
  截止序号: number
  源标题?: string
  步骤序号?: number
}): string | null {
  const 库 = 连接()
  const 源 = 库.prepare('SELECT * FROM 任务运行表 WHERE id = ?').get(String(输入.源运行id || '')) as
    | Record<string, unknown>
    | undefined
  if (!源 || !String(输入.会话id || '').trim()) return null
  const 截止 = Math.max(0, Number(输入.截止序号) || 0)
  const 步骤行 = 库
    .prepare(
      `SELECT * FROM 任务步骤表 WHERE run_id = ? AND seq <= ? ORDER BY seq ASC, started_at ASC`
    )
    .all(String(输入.源运行id), 截止) as Array<Record<string, unknown>>
  if (步骤行.length === 0) return null

  const 新运行id = `run_fork_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`
  const 开始 = Math.min(...步骤行.map((项) => Number(项.started_at) || Date.now()))
  const 结束 = Math.max(...步骤行.map((项) => Number(项.ended_at) || Number(项.started_at) || Date.now()))
  const 失败数 = 步骤行.filter((项) => String(项.status || '').includes('失败') && Number(项.refused) !== 1).length
  const 步骤id表 = 步骤行.map((项) => String(项.id))
  const 占位 = 步骤id表.map(() => '?').join(',')
  const 产物行 = 库
    .prepare(`SELECT * FROM 任务产物表 WHERE run_id = ? AND step_id IN (${占位}) ORDER BY created_at ASC`)
    .all(String(输入.源运行id), ...步骤id表) as Array<Record<string, unknown>>
  const 步骤序号 = Math.max(0, Number(输入.步骤序号) || 0)
  const 源标题 = String(输入.源标题 || '').slice(0, 80)
  const 摘要 = `从「${源标题 || '原会话'}」${步骤序号 > 0 ? `第 ${步骤序号} 步` : '历史位置'}分叉，复制 ${步骤行.length} 个已落库步骤；未重新执行工具。`

  const 事务 = 库.transaction(() => {
    库
      .prepare(
        `INSERT INTO 任务运行表
         (id, conversation_id, goal, status, plan_json, summary, model, source, orchestration_id,
          contract_json, preflight_json, started_at, ended_at, steps_count, failed_steps, artifacts_count)
         VALUES (?, ?, ?, '已完成', '[]', ?, ?, '分叉', '', '{}', '{}', ?, ?, ?, ?, ?)`
      )
      .run(
        新运行id,
        String(输入.会话id),
        String(源.goal || '').slice(0, 4000),
        摘要,
        String(源.model || ''),
        开始,
        结束,
        步骤行.length,
        失败数,
        产物行.length
      )
    const 插步骤 = 库.prepare(
      `INSERT INTO 任务步骤表
       (id, run_id, seq, title, tool, call_id, status, refused, input_summary, result_summary, error, attempt, started_at, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const 项 of 步骤行) {
      插步骤.run(
        crypto.randomUUID(),
        新运行id,
        Number(项.seq) || 0,
        String(项.title || ''),
        String(项.tool || ''),
        String(项.call_id || ''),
        String(项.status || ''),
        Number(项.refused) === 1 ? 1 : 0,
        String(项.input_summary || ''),
        String(项.result_summary || ''),
        String(项.error || ''),
        Number(项.attempt) || 1,
        Number(项.started_at) || 0,
        Number(项.ended_at) || 0
      )
    }
    const 插产物 = 库.prepare(
      `INSERT INTO 任务产物表 (id, run_id, step_id, kind, path, size, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    for (const 项 of 产物行) {
      插产物.run(
        crypto.randomUUID(),
        新运行id,
        String(项.step_id || ''),
        String(项.kind || '文件'),
        String(项.path || ''),
        Number(项.size) || 0,
        Number(项.created_at) || 0
      )
    }
    // 模型用量也复制到分支运行，过程卡不会显示成 0 token；只复制到分支点为止
    库
      .prepare(
        `INSERT INTO 模型用量表
         (created_at, day, conversation_id, run_id, model, provider, prompt_tokens, completion_tokens,
          total_tokens, duration_ms, retry_count, status, estimated, error)
         SELECT created_at, day, ?, ?, model, provider, prompt_tokens, completion_tokens,
                total_tokens, duration_ms, retry_count, status, estimated, error
         FROM 模型用量表 WHERE run_id = ? AND created_at <= ?`
      )
      .run(String(输入.会话id), 新运行id, String(输入.源运行id), 结束)
  })
  事务()
  return 新运行id
}

export function 更新任务合同(runId: string, 合同: 任务合同 | null): void {  if (!runId) return
  连接()
    .prepare('UPDATE 任务运行表 SET contract_json = ? WHERE id = ?')
    .run(合同 ? JSON.stringify(合同) : '{}', runId)
}

export function 更新任务预演(runId: string, 预演: 任务预演 | null): void {
  if (!runId) return
  连接()
    .prepare('UPDATE 任务运行表 SET preflight_json = ? WHERE id = ?')
    .run(预演 ? JSON.stringify(预演) : '{}', runId)
}

export function 更新任务计划(runId: string, 计划: 任务计划项[]): void {
  连接()
    .prepare('UPDATE 任务运行表 SET plan_json = ? WHERE id = ?')
    .run(JSON.stringify(计划.slice(0, 12)), runId)
}

export function 开始步骤(输入: {
  id?: string
  runId: string
  seq: number
  title: string
  tool?: string
  callId?: string
  input?: string
  attempt?: number
}): 任务步骤记录 {
  const id = 输入.id || crypto.randomUUID()
  const 现在 = Date.now()
  const 连接值 = 连接()
  连接值
    .prepare(
      `INSERT INTO 任务步骤表 (id, run_id, seq, title, tool, call_id, status, input_summary, result_summary, error, attempt, started_at, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, '运行中', ?, '', '', ?, ?, 0)`
    )
    .run(
      id,
      输入.runId,
      输入.seq,
      输入.title.slice(0, 200),
      (输入.tool || '').slice(0, 80),
      (输入.callId || '').slice(0, 160),
      (输入.input || '').slice(0, 1400),
      Math.max(1, 输入.attempt || 1),
      现在
    )
  连接值.prepare('UPDATE 任务运行表 SET steps_count = steps_count + 1 WHERE id = ?').run(输入.runId)
  return 取步骤(id)!
}

export function 取步骤(id: string): 任务步骤记录 | null {
  const 行 = 连接()
    .prepare(
      `SELECT id, run_id, seq, title, tool, call_id, status, refused, input_summary, result_summary, error, attempt, started_at, ended_at
       FROM 任务步骤表 WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined
  if (!行) return null
  return {
    id: String(行.id),
    runId: String(行.run_id),
    seq: Number(行.seq) || 0,
    title: String(行.title || ''),
    tool: String(行.tool || ''),
    callId: String(行.call_id || ''),
    status: String(行.status || ''),
    拒绝: Number(行.refused) === 1,
    input: String(行.input_summary || ''),
    result: String(行.result_summary || ''),
    error: String(行.error || ''),
    attempt: Number(行.attempt) || 1,
    startedAt: Number(行.started_at) || 0,
    endedAt: Number(行.ended_at) || 0
  }
}

export function 结束步骤(输入: {
  id: string
  ok: boolean
  /** 沙箱/用户拒绝导致没执行；仍记「失败」但不累加 failed_steps */
  拒绝?: boolean
  result?: string
  error?: string
}): void {
  const 连接值 = 连接()
  const 更新 = 连接值
    .prepare(
      'UPDATE 任务步骤表 SET status = ?, refused = ?, result_summary = ?, error = ?, ended_at = ? WHERE id = ? AND ended_at = 0'
    )
    .run(
      输入.ok ? '成功' : '失败',
      输入.拒绝 ? 1 : 0,
      (输入.result || '').slice(0, 1600),
      (输入.error || '').slice(0, 1200),
      Date.now(),
      输入.id
    )
  if (!输入.ok && !输入.拒绝 && Number(更新.changes) > 0) {
    连接值
      .prepare(
        'UPDATE 任务运行表 SET failed_steps = failed_steps + 1 WHERE id = (SELECT run_id FROM 任务步骤表 WHERE id = ?)'
      )
      .run(输入.id)
  }
}

export function 记录任务产物(input: {
  runId: string
  stepId?: string
  kind?: string
  path: string
  size?: number
}): 任务产物记录 | null {
  const 路径 = String(input.path || '').trim()
  if (!路径) return null
  const id = crypto.randomUUID()
  const 现在 = Date.now()
  const 连接值 = 连接()
  // 同一任务同一路径只保留一条：工具重试或补丁多次写同一文件时不重复刷产物数
  const 已有 = 连接值
    .prepare('SELECT id FROM 任务产物表 WHERE run_id = ? AND path = ? LIMIT 1')
    .get(input.runId, 路径) as { id: string } | undefined
  if (已有) {
    连接值
      .prepare('UPDATE 任务产物表 SET step_id = ?, kind = ?, size = ?, created_at = ? WHERE id = ?')
      .run(input.stepId || '', input.kind || '文件', Math.max(0, input.size || 0), 现在, 已有.id)
    return {
      id: 已有.id,
      runId: input.runId,
      stepId: input.stepId || '',
      kind: input.kind || '文件',
      path: 路径,
      size: Math.max(0, input.size || 0),
      createdAt: 现在
    }
  }
  const 结果 = 连接值
    .prepare('INSERT INTO 任务产物表 (id, run_id, step_id, kind, path, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, input.runId, input.stepId || '', input.kind || '文件', 路径, Math.max(0, input.size || 0), 现在)
  if (!结果.changes) return null
  连接值.prepare('UPDATE 任务运行表 SET artifacts_count = artifacts_count + 1 WHERE id = ?').run(input.runId)
  return { id, runId: input.runId, stepId: input.stepId || '', kind: input.kind || '文件', path: 路径, size: input.size || 0, createdAt: 现在 }
}

export interface 工具产物登记输入 extends 产物解析输入 {
  runId: string
  stepId?: string
}

/** 工具调用成功后统一登记产物；解析与兼容推断在产物登记模块，这里只负责落库 */
export function 记录工具产物(input: 工具产物登记输入): void {
  for (const 项 of 解析工具产物(input)) {
    记录任务产物({
      runId: input.runId,
      stepId: input.stepId,
      kind: 项.kind,
      path: 项.path,
      size: 项.size
    })
  }
}

export function 删除任务(id: string): void {
  const 连接值 = 连接()
  // 三步删除必须同事务：中途崩溃会留下孤儿步骤/产物记录，运行表却已删
  连接值.transaction(() => {
    连接值.prepare('DELETE FROM 任务产物表 WHERE run_id = ?').run(id)
    连接值.prepare('DELETE FROM 任务步骤表 WHERE run_id = ?').run(id)
    连接值.prepare('DELETE FROM 任务运行表 WHERE id = ?').run(id)
  })()
}

export function 结束任务(runId: string, status: string, summary = ''): void {
  const 连接值 = 连接()
  const 旧 = 连接值
    .prepare('SELECT status, ended_at FROM 任务运行表 WHERE id = ?')
    .get(String(runId || '')) as { status?: string; ended_at?: number } | undefined
  if (!旧) return
  // 收尾可能被异常路径重复调用；同一终态不重复写库，也不重复推通知。
  if (String(旧.status || '') === status && Number(旧.ended_at || 0) > 0) return
  const 现在 = Date.now()
  if (status === '运行中') return
  连接值
    .prepare('UPDATE 任务运行表 SET status = ?, summary = ?, ended_at = ? WHERE id = ?')
    .run(status, summary.slice(0, 2000), 现在, runId)
  const lease = 本进程任务租约.get(runId)
  if (lease) {
    释放租约(lease)
    本进程任务租约.delete(runId)
  }
  const 行 = 连接值
    .prepare(
      `SELECT r.goal, r.started_at, r.ended_at, COALESCE(c.title, '') AS conversation_title
       FROM 任务运行表 r LEFT JOIN duihua.会话表 c ON c.id = r.conversation_id
       WHERE r.id = ?`
    )
    .get(String(runId || '')) as Record<string, unknown> | undefined
  if (!行) return
  try {
    通知任务终态({
      runId: String(runId || ''),
      会话标题: String(行.conversation_title || ''),
      目标: String(行.goal || ''),
      状态: String(status || ''),
      摘要: String(summary || ''),
      开始时间: Number(行.started_at) || 0,
      结束时间: Number(行.ended_at) || 现在
    })
  } catch {
    // 通知失败不能回滚已经落库的任务终态
  }
}

/** 长任务运行期间续租；前台启动收尾只回收租约失效的 run。 */
export function 续任务租约(runId: string): boolean {
  const 当前 = 本进程任务租约.get(runId)
  if (!当前) return false
  try {
    本进程任务租约.set(runId, 续租(当前, 任务运行失效毫秒))
    return true
  } catch {
    return false
  }
}

export function 任务列表(limit = 40): 任务运行记录[] {  const 行 = 连接()
    .prepare(
      `SELECT r.*, COALESCE(c.title, '') AS conversation_title
       FROM 任务运行表 r
       LEFT JOIN duihua.会话表 c ON c.id = r.conversation_id
       ORDER BY r.started_at DESC
       LIMIT ?`
    )
    .all(Math.max(1, Math.min(100, limit))) as Array<Record<string, unknown>>
  return 行.map((项) => 映射任务(项))
}

/** 按会话取最近任务：运行树只关心当前会话，不能拿全局最近 N 条去筛（会误判「没有执行记录」） */
export function 会话任务列表(conversationId: string, limit = 20): 任务运行记录[] {
  const 会话 = String(conversationId || '').trim()
  if (!会话) return []
  const 行 = 连接()
    .prepare(
      `SELECT r.*, COALESCE(c.title, '') AS conversation_title
       FROM 任务运行表 r
       LEFT JOIN duihua.会话表 c ON c.id = r.conversation_id
       WHERE r.conversation_id = ?
       ORDER BY r.started_at DESC
       LIMIT ?`
    )
    .all(会话, Math.max(1, Math.min(100, limit))) as Array<Record<string, unknown>>
  return 行.map((项) => 映射任务(项))
}

export function 取任务(id: string): 任务运行记录 | null {
  const 行 = 连接()
    .prepare(
      `SELECT r.*, COALESCE(c.title, '') AS conversation_title
       FROM 任务运行表 r
       LEFT JOIN duihua.会话表 c ON c.id = r.conversation_id
       WHERE r.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined
  if (!行) return null
  const 任务 = 映射任务(行)
  任务.steps = 任务步骤(id)
  任务.artifacts = 任务产物(id)
  try {
    任务.permissions = 读取智能体操作记录(id, 200)
    任务.agentEvents = 读取智能体事件(id, 400)
    任务.checkpoint = 读取智能体检查点(id)
  } catch {
    // 账本表缺失或读取失败时，任务详情仍要返回任务步骤与产物
    任务.permissions = []
    任务.agentEvents = []
    任务.checkpoint = null
  }
  return 任务
}

export function 任务步骤(runId: string): 任务步骤记录[] {
  const 行 = 连接()
    .prepare(
      `SELECT id, run_id, seq, title, tool, call_id, status, refused, input_summary, result_summary, error, attempt, started_at, ended_at
       FROM 任务步骤表 WHERE run_id = ? ORDER BY seq ASC, started_at ASC`
    )
    .all(runId) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    seq: Number(项.seq) || 0,
    title: String(项.title || ''),
    tool: String(项.tool || ''),
    callId: String(项.call_id || ''),
    status: String(项.status || ''),
    拒绝: Number(项.refused) === 1,
    input: String(项.input_summary || ''),
    result: String(项.result_summary || ''),
    error: String(项.error || ''),
    attempt: Number(项.attempt) || 1,
    startedAt: Number(项.started_at) || 0,
    endedAt: Number(项.ended_at) || 0
  }))
}

export function 任务产物(runId: string): 任务产物记录[] {
  const 行 = 连接()
    .prepare(
      'SELECT id, run_id, step_id, kind, path, size, created_at FROM 任务产物表 WHERE run_id = ? ORDER BY created_at ASC'
    )
    .all(runId) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    stepId: String(项.step_id || ''),
    kind: String(项.kind || '文件'),
    path: String(项.path || ''),
    size: Number(项.size) || 0,
    createdAt: Number(项.created_at) || 0
  }))
}

function 轨迹步骤状态(原文: string): '运行' | '完成' | '失败' {
  if (/失败|错误|fail|error/i.test(原文)) return '失败'
  if (/运行|执行|running|pending/i.test(原文)) return '运行'
  return '完成'
}

/**
 * 批量读取聊天窗口需要的轻量执行轨迹。
 * 只读运行、步骤、产物计数和模型用量，不把事件/权限账本搬进聊天区；
 * 旧运行没有 run_id 用量时，按会话与运行时间窗回退，仍可显示大致 token。
 */
export function 取执行轨迹(ids: string[]): 执行轨迹[] {
  const 唯一 = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 40)
  if (唯一.length === 0) return []
  const 库 = 连接()
  const 占位 = 唯一.map(() => '?').join(',')
  const 运行行 = 库
    .prepare(`SELECT * FROM 任务运行表 WHERE id IN (${占位})`)
    .all(...唯一) as Array<Record<string, unknown>>
  const 步骤行 = 库
    .prepare(
      `SELECT id, run_id, seq, title, tool, call_id, status, input_summary, result_summary, error, attempt, started_at, ended_at
       FROM 任务步骤表 WHERE run_id IN (${占位}) ORDER BY run_id ASC, seq ASC, started_at ASC`
    )
    .all(...唯一) as Array<Record<string, unknown>>
  const 产物行 = 库
    .prepare(`SELECT run_id, COUNT(*) AS n FROM 任务产物表 WHERE run_id IN (${占位}) GROUP BY run_id`)
    .all(...唯一) as Array<{ run_id: string; n: number }>
  const 用量行 = 库
    .prepare(
      `SELECT run_id,
              COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
              COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
              COALESCE(SUM(total_tokens), 0) AS total_tokens,
              COALESCE(SUM(CASE WHEN estimated = 1 THEN total_tokens ELSE 0 END), 0) AS estimated_tokens
       FROM 模型用量表 WHERE run_id IN (${占位}) GROUP BY run_id`
    )
    .all(...唯一) as Array<Record<string, unknown>>

  const 步骤表 = new Map<string, 执行轨迹['步骤']>()
  for (const 项 of 步骤行) {
    const runId = String(项.run_id || '')
    if (!步骤表.has(runId)) 步骤表.set(runId, [])
    步骤表.get(runId)!.push({
      id: String(项.id),
      序号: Number(项.seq) || 0,
      标题: String(项.title || ''),
      工具: String(项.tool || ''),
      调用id: String(项.call_id || ''),
      状态: 轨迹步骤状态(String(项.status || '')),
      开始: Number(项.started_at) || undefined,
      结束: Number(项.ended_at) || undefined,
      参数: String(项.input_summary || ''),
      结果: String(项.result_summary || ''),
      错误: String(项.error || ''),
      尝试: Number(项.attempt) || 1
    })
  }
  const 产物表 = new Map(产物行.map((项) => [String(项.run_id), Number(项.n) || 0]))
  const 用量表 = new Map(
    用量行.map((项) => [
      String(项.run_id),
      {
        输入tokens: Number(项.prompt_tokens) || 0,
        输出tokens: Number(项.completion_tokens) || 0,
        总tokens: Number(项.total_tokens) || 0,
        估算: Number(项.estimated_tokens) > 0
      }
    ])
  )
  const 结果 = new Map<string, 执行轨迹>()
  for (const 项 of 运行行) {
    const id = String(项.id || '')
    const 开始 = Number(项.started_at) || 0
    let 用量 = 用量表.get(id) || { 输入tokens: 0, 输出tokens: 0, 总tokens: 0, 估算: false }
    // 兼容 1.18.6 及更早的用量记录：没有 run_id 时按会话与运行时间窗回退
    if (用量.总tokens === 0 && 开始 > 0) {
      try {
        const 备用 = 库
          .prepare(
            `SELECT COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                    COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                    COALESCE(SUM(total_tokens), 0) AS total_tokens,
                    COALESCE(SUM(CASE WHEN estimated = 1 THEN total_tokens ELSE 0 END), 0) AS estimated_tokens
             FROM 模型用量表
             WHERE conversation_id = ? AND created_at >= ? AND created_at <= ? AND run_id = ''`
          )
          .get(String(项.conversation_id || ''), 开始, Number(项.ended_at) || Date.now()) as
          | Record<string, unknown>
          | undefined
        if (备用) {
          用量 = {
            输入tokens: Number(备用.prompt_tokens) || 0,
            输出tokens: Number(备用.completion_tokens) || 0,
            总tokens: Number(备用.total_tokens) || 0,
            估算: Number(备用.estimated_tokens) > 0
          }
        }
      } catch {
        // 用量表缺失时轨迹仍要返回，只是没有 token
      }
    }
    结果.set(id, {
      id,
      会话id: String(项.conversation_id || ''),
      目标: String(项.goal || '').slice(0, 500),
      状态: String(项.status || ''),
      模型: String(项.model || ''),
      开始: 开始 || undefined,
      结束: Number(项.ended_at) || undefined,
      步骤: 步骤表.get(id) || [],
      产物数: 产物表.get(id) || 0,
      用量
    })
  }
  return 唯一.map((id) => 结果.get(id)).filter((项): 项 is 执行轨迹 => Boolean(项))
}

export function 任务产物总览(limit = 200): 任务产物总览项[] {
  const 行 = 连接()
    .prepare(
      `SELECT a.id, a.run_id, a.kind, a.path, a.size, a.created_at,
              r.conversation_id, r.goal, r.status,
              COALESCE(c.title, '') AS conversation_title
       FROM 任务产物表 a
       INNER JOIN 任务运行表 r ON r.id = a.run_id
       LEFT JOIN duihua.会话表 c ON c.id = r.conversation_id
       ORDER BY a.created_at DESC
       LIMIT ?`
    )
    .all(Math.max(1, Math.min(500, limit))) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    runId: String(项.run_id),
    conversationId: String(项.conversation_id || ''),
    conversationTitle: String(项.conversation_title || ''),
    goal: String(项.goal || ''),
    status: String(项.status || ''),
    kind: String(项.kind || '文件'),
    path: String(项.path || ''),
    size: Number(项.size) || 0,
    createdAt: Number(项.created_at) || 0
  }))
}

export function 任务统计(): 任务统计 {
  const 行 = 连接()
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = '成功' THEN 1 ELSE 0 END) AS success,
              SUM(CASE WHEN status = '失败' THEN 1 ELSE 0 END) AS failed,
              SUM(CASE WHEN status = '已停止' THEN 1 ELSE 0 END) AS stopped,
              SUM(CASE WHEN status = '运行中' THEN 1 ELSE 0 END) AS running,
              AVG(CASE WHEN ended_at > 0 AND status = '成功' THEN ended_at - started_at END) AS avg_ms
       FROM 任务运行表`
    )
    .get() as Record<string, unknown>
  const total = Number(行?.total) || 0
  const success = Number(行?.success) || 0
  const failed = Number(行?.failed) || 0
  const stopped = Number(行?.stopped) || 0
  const running = Number(行?.running) || 0
  return {
    total,
    success,
    failed,
    stopped,
    running,
    successRate: total > 0 ? Math.round((success / total) * 1000) / 10 : 0,
    avgDurationMs: Math.round(Number(行?.avg_ms) || 0)
  }
}

/** 标记上次异常退出后仍停在「运行中」且租约已失效的任务，避免界面永远显示正在跑 */
export function 收尾遗留任务(): number {
  const 现在 = Date.now()
  const 库 = 连接()
  const 行 = 库
    .prepare(
      `SELECT id FROM 任务运行表
       WHERE status = '运行中' AND ended_at = 0`
    )
    .all() as Array<{ id: string }>
  const 失效 = 行.filter((项) => !租约有效(任务租约域(项.id)))
  if (失效.length === 0) return 0
  const 事务 = 库.transaction(() => {
    let 数量 = 0
    for (const 项 of 失效) {
      const 更新 = 库
        .prepare(
          `UPDATE 任务运行表 SET status = '已中断', ended_at = ?,
            failed_steps = (SELECT COUNT(*) FROM 任务步骤表 WHERE run_id = ? AND status = '失败')
           WHERE id = ? AND status = '运行中' AND ended_at = 0`
        )
        .run(现在, 项.id, 项.id)
      if (Number(更新.changes) > 0) {
        库
          .prepare(
            `UPDATE 任务步骤表 SET status = '失败', error = ?, ended_at = ?
             WHERE run_id = ? AND status = '运行中' AND ended_at = 0`
          )
          .run('任务异常中断，未正常结束步骤', 现在, 项.id)
        库
          .prepare(
            `UPDATE 任务运行表 SET failed_steps = (SELECT COUNT(*) FROM 任务步骤表 WHERE run_id = ? AND status = '失败')
             WHERE id = ?`
          )
          .run(项.id, 项.id)
        数量 += 1
      }
    }
    return 数量
  })
  return 事务()
}

function 映射任务(项: Record<string, unknown>): 任务运行记录 {
  return {
    id: String(项.id),
    conversationId: String(项.conversation_id || ''),
    conversationTitle: String(项.conversation_title || ''),
    goal: String(项.goal || ''),
    status: String(项.status || ''),
    plan: 解析计划(String(项.plan_json || '[]')),
    summary: String(项.summary || ''),
    model: String(项.model || ''),
    source: String(项.source || '对话'),
    orchestrationId: String(项.orchestration_id || ''),
    contract: 解析合同(String(项.contract_json || '{}')),
    preflight: 解析预演(String(项.preflight_json || '{}')),
    startedAt: Number(项.started_at) || 0,
    endedAt: Number(项.ended_at) || 0,
    stepsCount: Number(项.steps_count) || 0,
    failedSteps: Number(项.failed_steps) || 0,
    artifactsCount: Number(项.artifacts_count) || 0
  }
}

