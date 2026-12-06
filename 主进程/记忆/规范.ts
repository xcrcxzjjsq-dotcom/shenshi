import { 取能力, 取能力模块 } from '../内核/能力'
import { 文本相似度 } from '../数据层/本地向量'
const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '记忆')
const { 一次性对话 } = 模型客户端
import { 尝试解析JSON } from '../基础/解析'
import type { 应用设置, 规范条目 } from '../../共享/类型'

// 数据库能力经内核派发，调用方 '记忆'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '记忆')

interface 规范行 {
  id: number
  content: string
  source: string
  session_id: string
  enabled: number
  hit_count: number
  created_at: number
  updated_at: number
}

/** 注入时的条数与字数上限：规范是常驻提示，不能把上下文吃光 */
const 注入上限条 = 20
const 注入上限字 = 2000

/** 单条规范长度上限：超过就不是规范，是在写文档 */
const 单条上限字 = 80

function 映射(行: 规范行): 规范条目 {
  return {
    id: 行.id,
    content: 行.content,
    source: 行.source,
    sessionId: 行.session_id,
    enabled: Boolean(行.enabled),
    hitCount: 行.hit_count,
    createdAt: 行.created_at,
    updatedAt: 行.updated_at
  }
}

/** 去重比对用：去掉标点、空白、大小写差异后比较 */
function 归一(文本: string): string {
  return String(文本 || '')
    .toLowerCase()
    .replace(/[，。；：、！？,.;:!?「」『』（）()【】\[\]“”"'’‘\s]/g, '')
}

function 全表(): 规范行[] {
  return 获取数据库().prepare('SELECT * FROM jiyi.规范表 ORDER BY enabled DESC, updated_at DESC').all() as 规范行[]
}

export function 列出规范(): 规范条目[] {
  return 全表().map(映射)
}

/** 规范条数（不含停用项） */
export function 启用规范条数(): number {
  const 结果 = 获取数据库().prepare('SELECT COUNT(*) AS n FROM jiyi.规范表 WHERE enabled = 1').get() as { n: number }
  return 结果.n
}

/**
 * 新增一条规范：完全重复直接忽略；与已有规范高度相似时合并到更完整的那条，而不是堆叠近义规则。
 * 返回 { 条目, 变更: '新增' | '合并' | '重复' }
 */
export function 新增规范(输入: {
  内容: string
  来源?: string
  会话?: string
}): { 条目: 规范条目; 变更: '新增' | '合并' | '重复' } {
  const 内容 = String(输入.内容 || '').trim().replace(/[。；;]+$/g, '')
  if (!内容) throw new Error('规范内容不能为空')
  if (内容.length > 单条上限字) throw new Error(`单条规范请控制在 ${单条上限字} 字以内`)

  const 库 = 获取数据库()
  const 现有 = 全表()
  const 归一键 = 归一(内容)
  let 最近: 规范行 | null = null
  let 最近相似 = 0
  for (const 行 of 现有) {
    if (归一(行.content) === 归一键) {
      return { 条目: 映射(行), 变更: '重复' }
    }
    const 相似 = 文本相似度(内容, 行.content)
    if (相似 > 最近相似) {
      最近相似 = 相似
      最近 = 行
    }
  }

  // 0.72 是保守阈值：宁可多一条，也不要把两条意思不同的规则压成一条
  if (最近 && 最近相似 >= 0.72) {
    const 更完整 = 内容.length >= 最近.content.length ? 内容 : 最近.content
    库
      .prepare('UPDATE jiyi.规范表 SET content = ?, enabled = 1, updated_at = ? WHERE id = ?')
      .run(更完整, Date.now(), 最近.id)
    return { 条目: { ...映射(最近), content: 更完整, enabled: true, updatedAt: Date.now() }, 变更: '合并' }
  }

  const 时间 = Date.now()
  const 结果 = 库
    .prepare(
      `INSERT INTO jiyi.规范表 (content, source, session_id, enabled, hit_count, created_at, updated_at)
       VALUES (?, ?, ?, 1, 0, ?, ?)`
    )
    .run(内容, String(输入.来源 || '用户'), String(输入.会话 || ''), 时间, 时间)
  return {
    条目: {
      id: Number(结果.lastInsertRowid),
      content: 内容,
      source: String(输入.来源 || '用户'),
      sessionId: String(输入.会话 || ''),
      enabled: true,
      hitCount: 0,
      createdAt: 时间,
      updatedAt: 时间
    },
    变更: '新增'
  }
}

export function 更新规范(id: number, 输入: { 内容?: string; 启用?: boolean }): void {
  const 库 = 获取数据库()
  const 原 = 库.prepare('SELECT * FROM jiyi.规范表 WHERE id = ?').get(id) as 规范行 | undefined
  if (!原) return
  const 内容 = 输入.内容 !== undefined ? String(输入.内容).trim().replace(/[。；;]+$/g, '') : 原.content
  if (!内容) throw new Error('规范内容不能为空')
  if (内容.length > 单条上限字) throw new Error(`单条规范请控制在 ${单条上限字} 字以内`)
  库
    .prepare('UPDATE jiyi.规范表 SET content = ?, enabled = ?, updated_at = ? WHERE id = ?')
    .run(内容, 输入.启用 === undefined ? 原.enabled : 输入.启用 ? 1 : 0, Date.now(), id)
}

export function 删除规范(id: number): void {
  获取数据库().prepare('DELETE FROM jiyi.规范表 WHERE id = ?').run(id)
}

/** 规范被真正下发时累加命中次数，用来判断哪些规则长期没用、可以清理 */
export function 标记规范使用(ids: number[]): void {
  if (ids.length === 0) return
  const 语句 = 获取数据库().prepare('UPDATE jiyi.规范表 SET hit_count = hit_count + 1 WHERE id = ?')
  const 事务 = 获取数据库().transaction((列表: number[]) => {
    for (const id of 列表) 语句.run(id)
  })
  事务(ids)
}

/**
 * 组装注入系统提示的词块：按启用状态取，先新后旧，受条数与字数双重上限约束。
 * 没有规范时返回空串，不占提示词位置。
 */
export function 规范提示块(): string {
  const 行 = 全表().filter((项) => Boolean(项.enabled))
  if (行.length === 0) return ''

  const 选中: 规范行[] = []
  let 字数 = 0
  for (const 项 of 行) {
    if (选中.length >= 注入上限条) break
    if (字数 + 项.content.length > 注入上限字) break
    选中.push(项)
    字数 += 项.content.length
  }
  if (选中.length === 0) return ''

  标记规范使用(选中.map((项) => 项.id))
  const 列表 = 选中.map((项, 序) => `${序 + 1}. ${项.content}`).join('\n')
  return (
    `## 用户规范（用户在长期使用中定下的做事规则，默认全部遵守；与安全、权限、项目规则冲突时按后者）\n${列表}\n` +
    '- 这些规则是默认值：用户在某一轮明确改口时，以当轮要求为准，并说明你改了什么。'
  )
}

/** 是不是一句“长期要求”，而不是一次性任务或情绪表达 */
export function 像长期要求(文本: string): boolean {
  const 原文 = String(文本 || '').trim()
  if (原文.length < 6 || 原文.length > 400) return false
  return /(以后|今后|往后|下次|每次|一律|统一|永远|始终|默认|必须|只能|不要再|别再|不要用|不准|禁止|叫我|称呼|我习惯|我偏好|我喜欢|我不喜欢|我的要求|按我的|记住|定个规矩)/.test(
    原文
  )
}

/**
 * 模型不可用或没给出合格 JSON 时的兜底：直接从原话里剥掉招呼语与语气词。
 * 宁可留一句口语化的真话，也不要因为模型抽风把用户的长期要求丢掉。
 */
export function 规则提炼(原文: string): string {
  let 结果 = String(原文 || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(以后|今后|往后|下次|每次|从今往后|麻烦你?|请你?|你|帮我|记住|记住一下)[，,、 ]*/g, '')
    .replace(/^(都|要|必须)[，,、 ]*/g, '')
    .replace(/[。；;！!？?]+$/g, '')
    .trim()
  if (结果.length > 单条上限字) 结果 = 结果.slice(0, 单条上限字).trim()
  return 结果.length >= 4 ? 结果 : ''
}

/**
 * 把一句用户原话提炼成一条可执行规范并写入规范表。
 * 先让模型压成规范句；模型不可用或输出不合格时用规则兜底，保证要求不丢。
 */
export async function 沉淀规范(
  设置: 应用设置,
  用户原话: string,
  会话: string
): Promise<{ 条目: 规范条目; 变更: '新增' | '合并' | '重复' } | null> {
  const 原文 = String(用户原话 || '').trim()
  if (!像长期要求(原文)) return null

  let 内容 = ''
  try {
    const 回复 = await 一次性对话(
      设置,
      [
        {
          role: 'system',
          content:
            '你是规范提炼器。把用户这句长期要求压成一条可直接执行的规范句：不超过 60 字，不带主语，不加解释，' +
            '不改原意，不扩写用户没说的细节。只提炼对 AI 做事方式的长期要求（语言、格式、称呼、风格、流程、禁止项、默认值）；' +
            '一次性任务、情绪、临时条件都不算。没有可提炼内容时输出 {"规范":""}。'
        },
        {
          role: 'user',
          content: `用户原话：${原文.slice(0, 800)}\n\n只输出严格 JSON：{"规范":"……"}`
        }
      ],
      { temperature: 0.1, maxTokens: 200, 用途: '记忆' }
    )
    const 数据 = 尝试解析JSON<{ 规范?: string }>(回复)
    内容 = String(数据?.规范 ?? '').trim()
  } catch {
    内容 = ''
  }

  if (!内容 || 内容.length < 3 || 内容.length > 单条上限字) 内容 = 规则提炼(原文)
  if (!内容) return null

  try {
    return 新增规范({ 内容, 来源: '对话沉淀', 会话 })
  } catch {
    return null
  }
}
