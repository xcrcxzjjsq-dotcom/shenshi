import crypto from 'node:crypto'
import { 获取数据库 } from './数据库'
import { 新建会话, 取会话权限 } from './会话仓库'
import type { 消息, 工具调用请求, 会话角色, 附件内容, 知识来源 } from '../../共享/类型'

interface 消息行 {
  id: string
  conversation_id: string
  role: 会话角色
  content: string
  reasoning: string | null
  tool_calls: string | null
  tool_call_id: string | null
  tool_name: string | null
  attachments: string
  sources: string
  created_at: number
}

function 解析附件(原值: string): 附件内容[] {
  try {
    const 值 = JSON.parse(原值) as unknown
    if (!Array.isArray(值)) return []
    const 结果: 附件内容[] = []
    for (const 项 of 值) {
      if (!项 || typeof 项 !== 'object') continue
      const 记录 = 项 as Record<string, unknown>
      if (typeof 记录.name !== 'string' || typeof 记录.content !== 'string') continue
      结果.push({
        name: 记录.name,
        content: 记录.content,
        size: typeof 记录.size === 'number' ? 记录.size : 0,
        图片数据: typeof 记录.图片数据 === 'string' ? 记录.图片数据 : undefined
      })
    }
    return 结果
  } catch {
    return []
  }
}

function 解析来源(原值: string): 知识来源[] {
  try {
    const 值 = JSON.parse(原值) as unknown
    if (!Array.isArray(值)) return []
    const 结果: 知识来源[] = []
    for (const 项 of 值) {
      if (!项 || typeof 项 !== 'object') continue
      const 记录 = 项 as Record<string, unknown>
      if (typeof 记录.title !== 'string') continue
      结果.push({
        id: typeof 记录.id === 'number' ? 记录.id : 0,
        title: 记录.title,
        source: typeof 记录.source === 'string' ? 记录.source : ''
      })
    }
    return 结果
  } catch {
    return []
  }
}

function 映射(行: 消息行): 消息 {
  let 工具调用: 工具调用请求[] | null = null
  if (行.tool_calls) {
    try {
      工具调用 = JSON.parse(行.tool_calls) as 工具调用请求[]
    } catch {
      工具调用 = null
    }
  }
  return {
    id: 行.id,
    conversationId: 行.conversation_id,
    role: 行.role,
    content: 行.content,
    reasoning: 行.reasoning,
    toolCalls: 工具调用,
    toolCallId: 行.tool_call_id,
    toolName: 行.tool_name,
    attachments: 解析附件(行.attachments || '[]'),
    sources: 解析来源(行.sources || '[]'),
    createdAt: 行.created_at
  }
}

/**
 * 列出会话消息。
 * 传 最近条数 时只取最近一段（长会话首屏不再整表读入内存），
 * 更早的内容由界面「载入更早」按需扩大条数再取。
 */
export function 列出消息(会话id: string, 最近条数?: number): 消息[] {
  const 限制 = Number(最近条数)
  if (Number.isFinite(限制) && 限制 > 0) return 最近消息(会话id, Math.floor(限制))
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 消息表 WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(会话id) as 消息行[]
  return 行.map(映射)
}

/** 取最近 N 条消息作为上下文 */
export function 最近消息(会话id: string, 数量: number): 消息[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT * FROM (
         SELECT rowid AS "行号", * FROM 消息表 WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
       ) ORDER BY created_at ASC, "行号" ASC`
    )
    .all(会话id, Math.max(2, 数量)) as 消息行[]
  return 行.map(映射)
}

export interface 追加消息输入 {
  id?: string
  conversationId: string
  role: 会话角色
  content: string
  reasoning?: string | null
  toolCalls?: 工具调用请求[] | null
  toolCallId?: string | null
  toolName?: string | null
  attachments?: 附件内容[]
  sources?: 知识来源[]
}

export function 追加消息(输入: 追加消息输入): 消息 {
  const 库 = 获取数据库()
  const 会话 = 库.prepare('SELECT 1 AS 存在 FROM 会话表 WHERE id = ?').get(输入.conversationId) as
    | { 存在: number }
    | undefined
  if (!会话) throw new Error(`会话已删除，拒绝写入消息：${输入.conversationId}`)
  const id = 输入.id || crypto.randomUUID()
  const 时间 = Date.now()
  库
    .prepare(
      `INSERT INTO 消息表
       (id, conversation_id, role, content, reasoning, tool_calls, tool_call_id, tool_name, attachments, sources, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      输入.conversationId,
      输入.role,
      输入.content,
      输入.reasoning ?? null,
      输入.toolCalls && 输入.toolCalls.length > 0 ? JSON.stringify(输入.toolCalls) : null,
      输入.toolCallId ?? null,
      输入.toolName ?? null,
      输入.attachments && 输入.attachments.length > 0 ? JSON.stringify(输入.attachments) : '[]',
      输入.sources && 输入.sources.length > 0 ? JSON.stringify(输入.sources) : '[]',
      时间
    )
  return {
    id,
    conversationId: 输入.conversationId,
    role: 输入.role,
    content: 输入.content,
    reasoning: 输入.reasoning ?? null,
    toolCalls: 输入.toolCalls ?? null,
    toolCallId: 输入.toolCallId ?? null,
    toolName: 输入.toolName ?? null,
    attachments: 输入.attachments ?? [],
    sources: 输入.sources ?? [],
    createdAt: 时间
  }
}

export function 删除消息(id: string): void {
  获取数据库().prepare('DELETE FROM 消息表 WHERE id = ?').run(id)
}

/** 取单条消息（编辑重发时保留原附件） */
export function 取消息(会话id: string, 消息id: string): 消息 | null {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 会话id) as 消息行 | undefined
  return 行 ? 映射(行) : null
}

/** 删除某条消息及其之后的全部消息（重新生成 / 编辑重发） */
export function 删除消息及之后(会话id: string, 消息id: string): number {
  const 库 = 获取数据库()
  const 目标 = 库
    .prepare('SELECT rowid AS 行号 FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 会话id) as { 行号: number } | undefined
  if (!目标) return 0
  const 结果 = 库.prepare('DELETE FROM 消息表 WHERE rowid >= ? AND conversation_id = ?').run(目标.行号, 会话id)
  return Number(结果.changes || 0)
}

/** 删除某条消息之后的全部消息（保留这条，重新生成时保留最后一条用户消息） */
export function 删除消息之后(会话id: string, 消息id: string): number {
  const 库 = 获取数据库()
  const 目标 = 库
    .prepare('SELECT rowid AS 行号 FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 会话id) as { 行号: number } | undefined
  if (!目标) return 0
  const 结果 = 库.prepare('DELETE FROM 消息表 WHERE rowid > ? AND conversation_id = ?').run(目标.行号, 会话id)
  return Number(结果.changes || 0)
}

/** 取某条消息之后的全部消息 id（重新生成时先保留旧回答，新回答落库后再删除） */
export function 取消息之后(会话id: string, 消息id: string): string[] {
  const 库 = 获取数据库()
  const 目标 = 库
    .prepare('SELECT rowid AS 行号 FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 会话id) as { 行号: number } | undefined
  if (!目标) return []
  const 行 = 库
    .prepare('SELECT id FROM 消息表 WHERE rowid > ? AND conversation_id = ? ORDER BY rowid ASC')
    .all(目标.行号, 会话id) as Array<{ id: string }>
  return 行.map((项) => 项.id)
}

/** 取会话最后一条用户消息（重新生成时作为本轮输入） */
export function 最后用户消息(会话id: string): 消息 | null {
  const 行 = 获取数据库()
    .prepare(
      `SELECT * FROM (
         SELECT rowid AS "行号", * FROM 消息表
         WHERE conversation_id = ? AND role = 'user'
         ORDER BY rowid DESC LIMIT 1
       )`
    )
    .get(会话id) as 消息行 | undefined
  return 行 ? 映射(行) : null
}

/** 按时间窗取全部消息（供每日复盘使用） */
export function 按时间取消息(起始时间: number, 限制 = 400): 消息[] {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 消息表 WHERE created_at >= ? ORDER BY created_at ASC LIMIT ?')
    .all(起始时间, 限制) as 消息行[]
  return 行.map(映射)
}

/** 取最近 N 条工具消息（用于统计失败任务） */
export function 最近工具消息(限制 = 120): 消息[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT * FROM (
         SELECT * FROM 消息表 WHERE role = 'tool' ORDER BY created_at DESC LIMIT ?
       ) ORDER BY created_at ASC`
    )
    .all(限制) as 消息行[]
  return 行.map(映射)
}

export function 消息总数(会话id: string): number {
  const 结果 = 获取数据库()
    .prepare('SELECT COUNT(*) AS n FROM 消息表 WHERE conversation_id = ?')
    .get(会话id) as { n: number }
  return 结果.n
}

/**
 * 从某条消息分叉：新建会话，把这条消息（含）之前的历史原样复制过去。
 * 只带到分叉点，分叉点之后的内容不复制，方便在同一段前提上另起一条思路。
 * 返回空表示源会话或该消息已不存在。
 */
export function 分叉到新会话(源会话id: string, 消息id: string): { 会话id: string; 复制条数: number } | null {
  const 库 = 获取数据库()
  const 源会话 = 库
    .prepare('SELECT title, permission, project_id FROM 会话表 WHERE id = ?')
    .get(源会话id) as { title?: string | null; permission?: string | null; project_id?: string | null } | undefined
  if (!源会话) return null
  const 目标 = 库
    .prepare('SELECT rowid AS 行号 FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 源会话id) as { 行号: number } | undefined
  if (!目标) return null
  const 源消息 = 库
    .prepare('SELECT * FROM 消息表 WHERE conversation_id = ? AND rowid <= ? ORDER BY rowid ASC')
    .all(源会话id, 目标.行号) as 消息行[]
  const 插入 = 库.prepare(
    `INSERT INTO 消息表
     (id, conversation_id, role, content, reasoning, tool_calls, tool_call_id, tool_name, attachments, sources, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  let 新会话id = ''
  const 事务 = 库.transaction(() => {
    const 新会话 = 新建会话(
      `${String(源会话.title || '对话').slice(0, 30)} · 分叉`,
      取会话权限(源会话id),
      String(源会话.project_id ?? '')
    )
    新会话id = 新会话.id
    for (const 行 of 源消息) {
      插入.run(
        crypto.randomUUID(),
        新会话.id,
        行.role,
        行.content,
        行.reasoning,
        行.tool_calls,
        行.tool_call_id,
        行.tool_name,
        行.attachments || '[]',
        行.sources || '[]',
        行.created_at
      )
    }
  })
  事务()
  return { 会话id: 新会话id, 复制条数: 源消息.length }
}
