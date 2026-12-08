/**
 * 认知记忆：从成功任务中提炼可复用事实/流程，并在下一次系统提示中按相关度召回。
 *
 * 记忆是派生数据，不是任务真相；所有记忆都带来源任务、证据、哈希和可停用标记。
 * 模型摘要失败时自动退回确定性摘要，绝不让记忆写入成为任务失败点。
 */
import crypto from 'node:crypto'
import { 获取数据库 } from '../数据层/数据库'
import type { 应用设置, 任务运行记录 } from '../../共享/类型'
import type { 消息负载 } from '../模型/客户端'
import type {
  认知记忆,
  认知记忆类型,
  认知记忆作用域,
  认知验证结果,
  手动记忆输入
} from '../../共享/认知'

interface 记忆行 {
  id: string
  scope: string
  kind: string
  title: string
  summary: string
  source_run_id: string
  source_message_id: string
  evidence_id: string
  confidence: number
  importance: number
  tags_json: string
  hash: string
  created_at: number
  updated_at: number
  last_used: number
  expires_at: number
  disabled: number
  hits: number
}

export interface 记忆候选 {
  作用域: 认知记忆作用域
  类型: 认知记忆类型
  标题: string
  摘要: string
  来源任务id: string
  来源消息id: string
  证据id?: string
  置信度: number
  重要度: number
  标签: string[]
  哈希: string
}

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').trim().slice(0, 上限)
}

function 解析标签(文本值: string): string[] {
  try {
    const 值 = JSON.parse(文本值 || '[]') as unknown
    return Array.isArray(值) ? 值.map((项) => 文本(项, 40)).filter(Boolean).slice(0, 20) : []
  } catch {
    return []
  }
}

function 记忆哈希(候选: Pick<记忆候选, '作用域' | '类型' | '标题' | '摘要'>): string {
  return crypto
    .createHash('sha256')
    .update(`${候选.作用域}|${候选.类型}|${候选.标题}|${候选.摘要}`.replace(/\s+/g, ' ').toLowerCase())
    .digest('hex')
}

/** 确定性摘要：即使模型不可用，也有可审计、可去重的记忆。 */
export function 构建确定性记忆(
  任务: Pick<任务运行记录, 'id' | 'conversationId' | 'goal' | 'summary' | 'status' | 'contract' | 'steps'>,
  验证?: 认知验证结果 | null,
  证据id?: string
): 记忆候选 {
  const 目标 = 文本(任务.goal, 200) || '未命名任务'
  const 摘要 = 文本(任务.summary, 600) || `任务「${目标}」已执行完成。`
  const 工具步骤 = (任务.steps || []).filter((项) => 文本(项.tool, 80)).length
  const 类型: 认知记忆类型 = 工具步骤 >= 2 ? '流程' : '事实'
  const 标签 = Array.from(
    new Set(
      [
        ...(任务.contract?.验收标准 || []).map((项) => 项.类型).filter(Boolean),
        ...(任务.steps || []).map((项) => 文本(项.tool, 40)).filter(Boolean)
      ].map((项) => 文本(项, 30))
    )
  ).slice(0, 10)
  const 通过 = 验证?.通过 ?? 任务.status === '成功'
  const 候选: 记忆候选 = {
    作用域: '项目',
    类型,
    标题: 目标.slice(0, 80),
    摘要,
    来源任务id: 任务.id,
    来源消息id: '',
    证据id,
    置信度: 通过 ? 0.78 : 0.48,
    重要度: 通过 ? 72 : 42,
    标签,
    哈希: ''
  }
  候选.哈希 = 记忆哈希(候选)
  return 候选
}

function 去除代码围栏(文本值: string): string {
  return String(文本值 || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim()
}

function 解析模型记忆(原文: string, 兜底: 记忆候选): 记忆候选 {
  try {
    const 值 = JSON.parse(去除代码围栏(原文)) as Record<string, unknown>
    const 标题 = 文本(值.标题, 80)
    const 摘要 = 文本(值.摘要, 600)
    if (!标题 || !摘要) return 兜底
    const 类型值 = String(值.类型 || '')
    const 类型: 认知记忆类型 = ['偏好', '事实', '决策', '流程', '教训'].includes(类型值)
      ? (类型值 as 认知记忆类型)
      : 兜底.类型
    const 标签 = Array.isArray(值.标签)
      ? 值.标签.map((项) => 文本(项, 30)).filter(Boolean).slice(0, 10)
      : 兜底.标签
    const 候选: 记忆候选 = {
      ...兜底,
      类型,
      标题,
      摘要,
      标签,
      置信度: Math.max(0.3, Math.min(0.95, Number(值.置信度) || 兜底.置信度)),
      重要度: Math.max(10, Math.min(100, Math.round(Number(值.重要度) || 兜底.重要度)))
    }
    候选.哈希 = 记忆哈希(候选)
    return 候选
  } catch {
    return 兜底
  }
}

/** 摘要器由模型域注入，认知域不反向依赖模型实现。 */
export type 记忆摘要器 = (
  设置: 应用设置,
  消息: 消息负载[],
  选项: { temperature?: number; maxTokens?: number; 超时毫秒?: number; 用途?: '通用' }
) => Promise<string>

/** 用当前模型压缩成一条可复用记忆；超时/解析失败都退回确定性候选。 */
export async function 生成记忆候选(input: {
  设置: 应用设置
  任务: TaskForMemory
  验证?: 认知验证结果 | null
  证据id?: string
  摘要器?: 记忆摘要器
}): Promise<记忆候选> {
  const 兜底 = 构建确定性记忆(input.任务, input.验证, input.证据id)
  if (!input.设置.认知?.自动摘要) return 兜底
  if (!input.设置.model) return 兜底
  if (!input.摘要器) return 兜底
  const 目标 = 文本(input.任务.goal, 400)
  const 摘要 = 文本(input.任务.summary, 1200)
  if (!目标 || !摘要) return 兜底
  try {
    const 原文 = await input.摘要器(
      input.设置,
      [
        {
          role: 'system',
          content:
            '你是记忆编辑器。只输出 JSON，不要解释。把这次任务压缩成下次能直接复用的一条记忆。' +
            '不要编造未出现的事实；不要记录密钥、token、个人隐私路径。'
        },
        {
          role: 'user',
          content: [
            `目标：${目标}`,
            `结果：${摘要}`,
            `验证：${input.验证 ? (input.验证.通过 ? '通过' : '未完全通过') : '未验证'}`,
            '输出格式：{"标题":"不超过40字","摘要":"不超过240字，写清可复用做法与边界","类型":"偏好|事实|决策|流程|教训","标签":["最多6个"],"置信度":0.0,"重要度":0}'
          ].join('\n')
        }
      ],
      { temperature: 0.2, maxTokens: 260, 超时毫秒: 12_000, 用途: '通用' }
    )
    return 解析模型记忆(原文, 兜底)
  } catch {
    return 兜底
  }
}

/** 用户手动归档：只接受可核对的事实/流程，不冒充模型自动提炼，也不覆盖任务证据。 */
export function 新增手动认知记忆(输入?: 手动记忆输入 | null): 认知记忆 {
  const 标题 = 文本(输入?.标题, 80)
  const 摘要 = 文本(输入?.摘要, 800)
  if (!标题) throw new Error('记忆标题不能为空')
  if (摘要.length < 8) throw new Error('记忆摘要至少 8 个字')
  const 合法类型: 认知记忆类型[] = ['偏好', '事实', '决策', '流程', '教训']
  const 合法作用域: 认知记忆作用域[] = ['全局', '项目', '会话']
  const 类型 = 合法类型.includes(String(输入?.类型) as 认知记忆类型)
    ? (String(输入?.类型) as 认知记忆类型)
    : '事实'
  const 作用域 = 合法作用域.includes(String(输入?.作用域) as 认知记忆作用域)
    ? (String(输入?.作用域) as 认知记忆作用域)
    : '项目'
  const 标签 = Array.from(
    new Set(['手动', ...(Array.isArray(输入?.标签) ? 输入.标签 : [])].map((项) => 文本(项, 40)).filter(Boolean))
  ).slice(0, 8)
  const 候选: 记忆候选 = {
    作用域,
    类型,
    标题,
    摘要,
    来源任务id: '',
    来源消息id: '',
    证据id: '',
    置信度: 0.7,
    重要度: Math.max(0, Math.min(100, Math.round(Number(输入?.重要度) || 65))),
    标签,
    哈希: ''
  }
  候选.哈希 = 记忆哈希(候选)
  return 保存认知记忆(候选)
}

export function 保存认知记忆(候选: 记忆候选): 认知记忆 {
  const 库 = 获取数据库()
  const 现在 = Date.now()
  const 已有 = 库
    .prepare('SELECT id, disabled, hits, created_at FROM 认知记忆表 WHERE hash = ?')
    .get(候选.哈希) as { id: string; disabled: number; hits: number; created_at: number } | undefined
  if (已有) {
    库
      .prepare(
        `UPDATE 认知记忆表 SET
           title = ?, summary = ?, kind = ?, scope = ?, confidence = ?, importance = ?,
           tags_json = ?, updated_at = ?, evidence_id = CASE WHEN ? = '' THEN evidence_id ELSE ? END
         WHERE id = ?`
      )
      .run(
        候选.标题,
        候选.摘要,
        候选.类型,
        候选.作用域,
        Math.max(0, Math.min(1, 候选.置信度)),
        Math.max(0, Math.min(100, Math.round(候选.重要度))),
        JSON.stringify(候选.标签.slice(0, 20)),
        现在,
        候选.证据id || '',
        候选.证据id || '',
        已有.id
      )
    return 读取认知记忆(已有.id) as 认知记忆
  }
  const 记录: 认知记忆 = {
    id: `mem_${候选.哈希.slice(0, 24)}`,
    作用域: 候选.作用域,
    类型: 候选.类型,
    标题: 候选.标题,
    摘要: 候选.摘要,
    来源任务id: 候选.来源任务id,
    来源消息id: 候选.来源消息id,
    证据id: 候选.证据id || '',
    置信度: Math.max(0, Math.min(1, 候选.置信度)),
    重要度: Math.max(0, Math.min(100, Math.round(候选.重要度))),
    标签: 候选.标签.slice(0, 20),
    哈希: 候选.哈希,
    创建时间: 现在,
    更新时间: 现在,
    最近使用: 0,
    过期时间: 0,
    已停用: false,
    命中次数: 0
  }
  库
    .prepare(
      `INSERT INTO 认知记忆表
       (id, scope, kind, title, summary, source_run_id, source_message_id, evidence_id,
        confidence, importance, tags_json, hash, created_at, updated_at, last_used, expires_at, disabled, hits)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`
    )
    .run(
      记录.id,
      记录.作用域,
      记录.类型,
      记录.标题,
      记录.摘要,
      记录.来源任务id,
      记录.来源消息id,
      记录.证据id || '',
      记录.置信度,
      记录.重要度,
      JSON.stringify(记录.标签),
      记录.哈希,
      记录.创建时间,
      记录.更新时间
    )
  return 记录
}

function 映射记忆(行: 记忆行): 认知记忆 {
  return {
    id: String(行.id),
    作用域: String(行.scope || '项目') as 认知记忆作用域,
    类型: String(行.kind || '事实') as 认知记忆类型,
    标题: String(行.title || ''),
    摘要: String(行.summary || ''),
    来源任务id: String(行.source_run_id || ''),
    来源消息id: String(行.source_message_id || ''),
    证据id: String(行.evidence_id || ''),
    置信度: Number(行.confidence) || 0,
    重要度: Number(行.importance) || 0,
    标签: 解析标签(String(行.tags_json || '[]')),
    哈希: String(行.hash || ''),
    创建时间: Number(行.created_at) || 0,
    更新时间: Number(行.updated_at) || 0,
    最近使用: Number(行.last_used) || 0,
    过期时间: Number(行.expires_at) || 0,
    已停用: Boolean(行.disabled),
    命中次数: Number(行.hits) || 0
  }
}

export function 读取认知记忆(id: string): 认知记忆 | null {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, scope, kind, title, summary, source_run_id, source_message_id, evidence_id,
              confidence, importance, tags_json, hash, created_at, updated_at, last_used, expires_at, disabled, hits
       FROM 认知记忆表 WHERE id = ?`
    )
    .get(String(id || '')) as 记忆行 | undefined
  return 行 ? 映射记忆(行) : null
}

export function 列出认知记忆(上限 = 100): 认知记忆[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, scope, kind, title, summary, source_run_id, source_message_id, evidence_id,
              confidence, importance, tags_json, hash, created_at, updated_at, last_used, expires_at, disabled, hits
       FROM 认知记忆表 ORDER BY disabled ASC, importance DESC, updated_at DESC LIMIT ?`
    )
    .all(Math.max(1, Math.min(300, 上限))) as 记忆行[]
  return 行.map(映射记忆)
}

/** 任务详情用：只读该任务产出的记忆，不把所有记忆塞进每个任务。 */
export function 读取任务记忆(runId: string, 上限 = 10): 认知记忆[] {
  const 运行 = 文本(runId, 120)
  if (!运行) return []
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, scope, kind, title, summary, source_run_id, source_message_id, evidence_id,
              confidence, importance, tags_json, hash, created_at, updated_at, last_used, expires_at, disabled, hits
       FROM 认知记忆表 WHERE source_run_id = ? ORDER BY updated_at DESC LIMIT ?`
    )
    .all(运行, Math.max(1, Math.min(50, 上限))) as 记忆行[]
  return 行.map(映射记忆)
}

export function 认知记忆总数(): number {
  const 行 = 获取数据库()
    .prepare('SELECT COUNT(*) AS n FROM 认知记忆表 WHERE disabled = 0')
    .get() as { n?: number } | undefined
  return Number(行?.n || 0)
}

/** 容量治理：只裁启用记忆，停用/历史记录保留给审计；超出时先删低重要度旧条目。 */
export function 裁剪认知记忆(上限 = 80): number {
  const 库 = 获取数据库()
  const 保留 = Math.max(20, Math.min(200, Math.trunc(Number(上限) || 80)))
  const 多余 = 库
    .prepare(
      `SELECT id FROM 认知记忆表 WHERE disabled = 0
       ORDER BY importance DESC, updated_at DESC LIMIT -1 OFFSET ?`
    )
    .all(保留) as Array<{ id: string }>
  if (多余.length === 0) return 0
  const 删 = 库.prepare('DELETE FROM 认知记忆表 WHERE id = ? AND disabled = 0')
  const 事务 = 库.transaction(() => {
    for (const 项 of 多余) 删.run(项.id)
  })
  事务()
  return 多余.length
}

/** 中文检索用二元切片 + 标题/摘要/标签三段加权，足够本地单用户规模且完全离线。 */
function 切片(文本值: string): string[] {
  const 规范 = String(文本值 || '').toLowerCase().replace(/[\s，。；、,.;:!?！？()（）[\]【】]+/g, ' ')
  const 词 = 规范.split(' ').filter((项) => 项.length >= 2)
  const 片: string[] = []
  for (const 项 of 词) {
    片.push(项)
    if (项.length > 2) {
      for (let 起 = 0; 起 <= 项.length - 2; 起 += 1) 片.push(项.slice(起, 起 + 2))
    }
  }
  return Array.from(new Set(片)).slice(0, 24)
}

export function 检索认知记忆(查询: string, 上限 = 5): 认知记忆[] {
  const 词 = 切片(查询)
  const 全部 = 列出认知记忆(200).filter((项) => !项.已停用 && (!项.过期时间 || 项.过期时间 > Date.now()))
  if (词.length === 0) return 全部.slice(0, 上限)
  const 打分 = 全部.map((项) => {
    const 标题 = 项.标题.toLowerCase()
    const 摘要 = 项.摘要.toLowerCase()
    const 标签 = 项.标签.join(' ').toLowerCase()
    let 分 = 0
    for (const 词项 of 词) {
      if (标题.includes(词项)) 分 += 6
      if (摘要.includes(词项)) 分 += 3
      if (标签.includes(词项)) 分 += 4
    }
    if (分 > 0) {
      分 += 项.重要度 / 20 + 项.置信度
      const 天数 = Math.max(0, (Date.now() - 项.更新时间) / 86_400_000)
      分 += Math.max(0, 3 - 天数 / 30)
    }
    return { 项, 分 }
  })
  return 打分
    .filter((项) => 项.分 > 0)
    .sort((甲, 乙) => 乙.分 - 甲.分)
    .slice(0, Math.max(1, Math.min(20, 上限)))
    .map((项) => 项.项)
}

export function 记录记忆命中(记忆: 认知记忆[]): void {
  if (记忆.length === 0) return
  const 库 = 获取数据库()
  const 语句 = 库.prepare('UPDATE 认知记忆表 SET last_used = ?, hits = hits + 1 WHERE id = ?')
  const 现在 = Date.now()
  const 事务 = 库.transaction(() => {
    for (const 项 of 记忆) 语句.run(现在, 项.id)
  })
  事务()
}

export function 停用认知记忆(id: string, 停用 = true): boolean {
  const 结果 = 获取数据库()
    .prepare('UPDATE 认知记忆表 SET disabled = ?, updated_at = ? WHERE id = ?')
    .run(停用 ? 1 : 0, Date.now(), String(id || ''))
  return 结果.changes > 0
}

export function 删除认知记忆(id: string): boolean {
  const 结果 = 获取数据库().prepare('DELETE FROM 认知记忆表 WHERE id = ?').run(String(id || ''))
  return 结果.changes > 0
}

/** 系统提示里的记忆块：只给可追溯短摘要，不带内部 id。 */
export function 构建记忆提示块(记忆: 认知记忆[]): string {
  if (记忆.length === 0) return ''
  const 行 = 记忆.slice(0, 6).map((项, 序) => {
    const 来源 = 项.来源任务id ? `｜来源任务 ${项.来源任务id.slice(0, 8)}` : ''
    return `${序 + 1}. [${项.类型}] ${项.标题}：${项.摘要}${来源}`
  })
  return [
    '## 可复用记忆',
    '以下是历史成功任务留下的记忆，只能作为参考；与本轮用户目标和当前证据冲突时以本轮为准。',
    ...行
  ].join('\n')
}

export interface TaskForMemory extends Pick<
  任务运行记录,
  'id' | 'conversationId' | 'goal' | 'summary' | 'status' | 'contract' | 'steps'
> {}
