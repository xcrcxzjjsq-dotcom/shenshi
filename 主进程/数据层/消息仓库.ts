import crypto from 'node:crypto'
import { 获取数据库 } from './数据库'
import { 新建会话, 设置会话分叉信息 } from './会话仓库'
import { 创建分叉任务运行, 取执行轨迹 } from './任务仓库'
import { 解析轨迹分叉点 } from '../../共享/执行轨迹'
import type { 消息, 工具调用请求, 会话角色, 附件内容, 知识来源, 会话分叉信息 } from '../../共享/类型'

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
  run_id: string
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
    runId: 行.run_id || undefined,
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
  /** 本轮持久化运行 id，用于把消息和执行轨迹对上 */
  runId?: string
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
       (id, conversation_id, role, content, reasoning, tool_calls, tool_call_id, tool_name, attachments, sources, run_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      输入.runId || '',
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
    runId: 输入.runId || undefined,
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
export function 分叉到新会话(
  源会话id: string,
  消息id: string,
  标题后缀 = '分叉',
  选项: { 保留运行id?: string; 分叉信息?: 会话分叉信息 | null } = {}
): { 会话id: string; 复制条数: number } | null {
  const 库 = 获取数据库()
  const 源会话 = 库
    .prepare('SELECT title, project_id FROM 会话表 WHERE id = ?')
    .get(源会话id) as { title?: string | null; project_id?: string | null } | undefined
  if (!源会话) return null
  const 目标 = 库
    .prepare('SELECT rowid AS 行号 FROM 消息表 WHERE id = ? AND conversation_id = ?')
    .get(消息id, 源会话id) as { 行号: number } | undefined
  if (!目标) return null
  const 源消息 = 库
    .prepare('SELECT * FROM 消息表 WHERE conversation_id = ? AND rowid <= ? ORDER BY rowid ASC')
    .all(源会话id, 目标.行号) as 消息行[]
  const 分叉信息: 会话分叉信息 = 选项.分叉信息 ?? {
    源会话id,
    源标题: String(源会话.title || '原会话'),
    步骤序号: 0,
    消息id,
    时间: Date.now()
  }
  const 插入 = 库.prepare(
    `INSERT INTO 消息表
     (id, conversation_id, role, content, reasoning, tool_calls, tool_call_id, tool_name, attachments, sources, run_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  let 新会话id = ''
  const 事务 = 库.transaction(() => {
    const 新会话 = 新建会话(
      `${String(源会话.title || '对话').slice(0, 24)} · ${标题后缀}`,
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
        选项.保留运行id && 行.run_id === 选项.保留运行id ? 行.run_id : '',
        行.created_at
      )
    }
    设置会话分叉信息(新会话.id, 分叉信息)
  })
  事务()
  return { 会话id: 新会话id, 复制条数: 源消息.length }
}

export type 轨迹分叉步骤结果 =
  | { ok: true; 会话id: string; 复制条数: number }
  | { ok: false; 错误: string }

/** 分支消息原本带的是源运行 id；复制出分支运行后，整段前缀改绑到新运行 */
export function 绑定分叉消息运行(会话id: string, 源运行id: string, 新运行id: string): number {
  if (!会话id || !源运行id || !新运行id) return 0
  const 结果 = 获取数据库()
    .prepare('UPDATE 消息表 SET run_id = ? WHERE conversation_id = ? AND run_id = ?')
    .run(新运行id, 会话id, 源运行id)
  return Number(结果.changes || 0)
}

/**
 * 从执行轨迹的某一步创建分支。
 * 只读取已落库的运行和消息，不重跑任何工具；边界由 解析轨迹分叉点 负责，
 * 工具批次未全部返回时直接拒绝，避免新会话出现半截 tool_calls。
 */
export function 分叉轨迹步骤(
  源会话id: string,
  运行id: string,
  步骤id: string
): 轨迹分叉步骤结果 {
  const 轨迹 = 取执行轨迹([运行id])[0]
  if (!轨迹) return { ok: false, 错误: '找不到这条运行轨迹' }
  if (轨迹.会话id !== 源会话id) return { ok: false, 错误: '这条运行轨迹不属于当前会话' }
  const 消息们 = 列出消息(源会话id)
  if (!消息们.length) return { ok: false, 错误: '当前会话还没有可复制的消息' }
  const 解析 = 解析轨迹分叉点(轨迹, 步骤id, 消息们)
  if (!解析.ok) return { ok: false, 错误: 解析.原因 }
  const 边界消息 = 消息们.find((消息) => 消息.id === 解析.分叉点.消息id)
  if (!边界消息) return { ok: false, 错误: '分叉点消息已经不存在' }
  const 源会话 = 获取数据库().prepare('SELECT title FROM 会话表 WHERE id = ?').get(源会话id) as
    | { title?: string | null }
    | undefined
  const 源标题 = String(源会话?.title || '原会话')
  const 分叉信息: 会话分叉信息 = {
    源会话id,
    源标题,
    步骤序号: 解析.分叉点.步骤序号,
    消息id: 边界消息.id,
    时间: Date.now()
  }
  const 结果 = 分叉到新会话(源会话id, 边界消息.id, `分叉 · 第 ${解析.分叉点.步骤序号} 步`, {
    保留运行id: 运行id,
    分叉信息
  })
  if (!结果) return { ok: false, 错误: '创建分支失败，分叉点消息已经不存在' }
  // 目标步骤的真实 seq 才是复制截止线；解析结果里的步骤序号是“第几步”的展示序号
  const 目标步骤 = 轨迹.步骤.find((步骤) => 步骤.id === 解析.分叉点.步骤id)
  const 新运行id = 目标步骤
    ? 创建分叉任务运行({
        会话id: 结果.会话id,
        源运行id: 运行id,
        截止序号: 目标步骤.序号,
        源标题,
        步骤序号: 解析.分叉点.步骤序号
      })
    : null
  if (新运行id) {
    绑定分叉消息运行(结果.会话id, 运行id, 新运行id)
    设置会话分叉信息(结果.会话id, { ...分叉信息, 运行id: 新运行id })
  }
  return { ok: true, 会话id: 结果.会话id, 复制条数: 结果.复制条数 }
}
