/**
 * Notion 页面/块到纯文本的转换。
 *
 * 从 `同步.ts` 抽出为不依赖 Electron 能力的纯函数：
 * 同步流程仍调用这里，测试可以直接覆盖标题、属性和块格式。
 */
import { Notion文本 } from './订阅解析'

export function Notion页面标题(页面: Record<string, unknown>): string {
  const 属性 = 页面.properties as Record<string, unknown> | undefined
  if (属性) {
    for (const 值 of Object.values(属性)) {
      const 标题 = Notion文本(值)
      const 类型 = String((值 as { type?: string } | null)?.type || '')
      if (类型 === 'title' && 标题.trim()) return 标题.trim()
    }
  }
  return '未命名页面'
}

export function Notion属性文本(页面: Record<string, unknown>): string {
  const 属性 = 页面.properties as Record<string, unknown> | undefined
  if (!属性) return ''
  const 行们: string[] = []
  for (const [名, 值] of Object.entries(属性)) {
    const 文本 = Notion文本(值).trim()
    if (文本) 行们.push(`${名}：${文本}`)
  }
  return 行们.join('\n')
}

export function Notion块文本(块: Record<string, unknown>): string {
  const 类型 = String(块.type || '')
  const 值 = 块[类型] as { rich_text?: Array<{ plain_text?: string }>; title?: string; url?: string } | undefined
  if (!值) {
    if (类型 === 'divider') return '---'
    return ''
  }
  const 文本 = Array.isArray(值.rich_text)
    ? 值.rich_text.map((项) => String(项.plain_text || '')).join('')
    : 值.title || 值.url || ''
  if (!文本.trim()) return ''
  if (类型 === 'heading_1') return `# ${文本}`
  if (类型 === 'heading_2') return `## ${文本}`
  if (类型 === 'heading_3') return `### ${文本}`
  if (类型 === 'bulleted_list_item') return `- ${文本}`
  if (类型 === 'numbered_list_item') return `1. ${文本}`
  if (类型 === 'to_do') return `- [ ] ${文本}`
  if (类型 === 'quote') return `> ${文本}`
  if (类型 === 'code') return `\`\`\`\n${文本}\n\`\`\``
  return 文本
}
