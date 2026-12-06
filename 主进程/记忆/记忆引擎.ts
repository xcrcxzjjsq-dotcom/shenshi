import { 取能力模块 } from '../内核/能力'

const 记忆库 = 取能力模块<typeof import('../数据层/记忆仓库')>('数据层.记忆仓库', '记忆')

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '记忆')
const { 一次性对话 } = 模型客户端
import { 尝试解析JSON } from '../基础/解析'
import type { 应用设置, 记忆条目 } from '../../共享/类型'

export interface 记忆候选 {
  content: string
  category?: string
  tags?: string
  importance?: number
}

/** 写入记忆（同内容去重，重要度取高值） */
export function 记住(输入: 记忆候选): 记忆条目 {
  const 内容 = String(输入.content || '').trim()
  if (!内容) throw new Error('记忆内容不能为空')
  if (内容.length > 1000) throw new Error('单条记忆请控制在 1000 字以内')

  const 已有 = 记忆库.按内容查找(内容)
  if (已有) {
    const 重要度 = Math.max(已有.importance, 输入.importance ?? 3)
    const 分类 = 输入.category?.trim() || 已有.category
    const 标签 = 输入.tags?.trim() || 已有.tags
    if (重要度 !== 已有.importance || 分类 !== 已有.category || 标签 !== 已有.tags) {
      记忆库.更新记忆(已有.id, { importance: 重要度, category: 分类, tags: 标签 })
    }
    return { ...已有, importance: 重要度, category: 分类, tags: 标签 }
  }

  return 记忆库.新增记忆({
    content: 内容,
    category: 输入.category,
    tags: 输入.tags,
    importance: Math.min(5, Math.max(1, 输入.importance ?? 3))
  })
}

/** 组装注入系统提示词的记忆块 */
export function 构建记忆上下文(查询: string, 限制 = 8): string {
  const 相关 = 记忆库.相关记忆(查询, 限制)
  const 重要 = 记忆库.重要记忆(4)

  const 合并 = new Map<number, 记忆条目>()
  for (const 条目 of 相关) 合并.set(条目.id, 条目)
  // 相关记忆不足时，用高重要度记忆补位（常驻偏好不能因为一句话没命中就消失）
  for (const 条目 of 重要) {
    if (合并.size >= Math.max(3, 限制)) break
    if (!合并.has(条目.id)) 合并.set(条目.id, 条目)
  }

  const 列表 = Array.from(合并.values()).slice(0, 限制)
  if (列表.length === 0) return ''

  记忆库.标记使用(列表.map((条目) => 条目.id))
  const 行 = 列表.map((条目) => `- [${条目.category}｜重要度 ${条目.importance}] ${条目.content}`)
  return `## 长期记忆（按字面相关度优先，其余为高重要度常驻）\n${行.join('\n')}`
}

/** 从一段对话里自动抽取值得长期记住的信息（失败时静默返回 0） */
export async function 自动提取记忆(设置: 应用设置, 对话片段: string): Promise<number> {
  const 文本 = 对话片段.trim()
  if (文本.length < 20) return 0

  try {
    const 回复 = await 一次性对话(
      设置,
      [
        {
          role: 'system',
          content:
            '你是记忆抽取器。只抽取“跨会话仍然有用的用户信息”：身份、长期偏好、工作项目、技术栈、禁忌与硬性要求。' +
            '不要抽取“对 AI 做事方式的长期指令或规范句”（那类由规范沉淀单独收集，避免同一句话存两处）。' +
            '不抽取一次性的任务内容、寒暄、模型自己的推测。没有可抽取内容时输出 {"记忆":[]}。'
        },
        {
          role: 'user',
          content:
            `对话片段：\n${文本.slice(0, 6000)}\n\n` +
            '请输出严格 JSON：{"记忆":[{"content":"一句话陈述","category":"偏好|事实|项目|禁忌","tags":"逗号分隔","importance":1到5}]}' +
            '，最多 5 条，不要输出任何解释文字。'
        }
      ],
      { temperature: 0.2, maxTokens: 800, 用途: '记忆' }
    )

    const 数据 = 尝试解析JSON<{
      记忆?: Array<{ content?: string; category?: string; tags?: string; importance?: number }>
    }>(回复)
    const 列表 = Array.isArray(数据?.记忆) ? 数据!.记忆! : []
    let 写入数 = 0
    for (const 项 of 列表.slice(0, 5)) {
      const 内容 = String(项.content ?? '').trim()
      if (!内容 || 内容.length > 300) continue
      try {
        记住({
          content: 内容,
          category: 项.category,
          tags: 项.tags,
          importance: 项.importance
        })
        写入数 += 1
      } catch {
        continue
      }
    }
    return 写入数
  } catch {
    return 0
  }
}
