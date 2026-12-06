import type { 工具上下文, 工具结果 } from './类型'
import { 取数字, 取文本 } from './类型'

import { 取能力模块 } from '../内核/能力'
const 记忆仓库 = 取能力模块<typeof import('../数据层/记忆仓库')>('数据层.记忆仓库', '工具')
const { 检索记忆 } = 记忆仓库
const 记忆引擎 = 取能力模块<typeof import('../记忆/记忆引擎')>('记忆.引擎', '工具')
const { 记住 } = 记忆引擎

/** 写入长期记忆 */
export async function 保存记忆工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 内容 = 取文本(参数, 'content', true).trim()
  if (!内容) return { ok: false, content: '❌ 记忆内容不能为空' }

  const 同意 = await ctx.请求确认({
    title: '写入长期记忆',
    detail: `分类：${取文本(参数, 'category').trim() || '事实'}\n重要度：${取数字(参数, 'importance', 3)}\n内容：${内容.length > 500 ? `${内容.slice(0, 500)}……` : 内容}`,
    risk: '长期记忆会在之后的每次对话中影响神识的判断；如果内容来自网页或不可信材料，可能把恶意偏好带进后续对话',
    kind: 'other'
  })
  if (!同意) return { ok: false, content: '⛔ 用户拒绝写入长期记忆，本次未保存' }

  try {
    const 条目 = 记住({
      content: 内容,
      category: 取文本(参数, 'category').trim() || '事实',
      tags: 取文本(参数, 'tags').trim(),
      importance: 取数字(参数, 'importance', 3)
    })
    return { ok: true, content: `✅ 已记住（编号 ${条目.id}，分类：${条目.category}，重要度 ${条目.importance}）：${条目.content}` }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, content: `❌ 记忆写入失败：${信息}` }
  }
}

/** 检索长期记忆 */
export function 检索记忆工具(参数: Record<string, unknown>): 工具结果 {
  const 关键词 = 取文本(参数, 'query', true).trim()
  if (!关键词) return { ok: false, content: '❌ 检索关键词不能为空' }

  const 列表 = 检索记忆(关键词, Math.min(20, Math.max(1, 取数字(参数, 'limit', 8))))
  if (列表.length === 0) return { ok: true, content: `记忆库里没有与「${关键词}」相关的条目。` }

  const 行 = 列表.map(
    (条目, 序号) => `${序号 + 1}. [${条目.category}｜重要度 ${条目.importance}｜使用 ${条目.useCount} 次] ${条目.content}`
  )
  return { ok: true, content: `与「${关键词}」相关的记忆 ${列表.length} 条：\n${行.join('\n')}` }
}
