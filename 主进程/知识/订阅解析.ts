/**
 * 订阅源与 Notion 属性的纯解析函数：不碰数据库、不碰网络，便于单独测试。
 */

export function 冲掉HTML(文本: string): string {
  return String(文本 || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, 码: string) => String.fromCodePoint(Number(码)))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function XML标签(块: string, 标签: string): string {
  const 匹配 = new RegExp(`<${标签}(?:\\s[^>]*)?>([\\s\\S]*?)</${标签}>`, 'i').exec(块)
  return 匹配 ? 冲掉HTML(匹配[1]) : ''
}

export function RSS地址项(块: string): string {
  const 文本 = XML标签(块, 'link')
  if (文本) return 文本
  const 属性 = /<link[^>]+href=["']([^"']+)["']/i.exec(块)
  return 属性 ? 属性[1] : ''
}

/** 解析 RSS 2.0 / Atom；不依赖第三方 XML 库，容错优先 */
export function 解析订阅源(xml: string, 源名: string): Array<{ 标题: string; 链接: string; 正文: string; 时间: number }> {
  const 条目们: Array<{ 标题: string; 链接: string; 正文: string; 时间: number }> = []
  const 模式 = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let 匹配: RegExpExecArray | null
  while ((匹配 = 模式.exec(xml)) && 条目们.length < 80) {
    const 块 = 匹配[2]
    const 标题 = XML标签(块, 'title') || `${源名} 条目 ${条目们.length + 1}`
    const 链接 = RSS地址项(块)
    const 正文 = XML标签(块, 'content:encoded') || XML标签(块, 'content') || XML标签(块, 'description') || XML标签(块, 'summary')
    const 日期 = XML标签(块, 'pubDate') || XML标签(块, 'published') || XML标签(块, 'updated')
    const 时间 = 日期 ? Date.parse(日期) : Date.now()
    条目们.push({ 标题: 标题.slice(0, 200), 链接, 正文, 时间: Number.isFinite(时间) ? 时间 : Date.now() })
  }
  return 条目们
}

export function Notion文本(值: unknown): string {
  if (!值 || typeof 值 !== 'object') return ''
  const 对象 = 值 as Record<string, unknown>
  const 类型 = String(对象.type || '')
  if (类型 === 'title' || 类型 === 'rich_text') {
    const 段 = 对象[类型]
    if (Array.isArray(段)) return 段.map((项) => String((项 as { plain_text?: string }).plain_text || '')).join('')
  }
  if (类型 === 'select') return String((对象.select as { name?: string } | null)?.name || '')
  if (类型 === 'multi_select') {
    return (Array.isArray(对象.multi_select) ? 对象.multi_select : [])
      .map((项) => String((项 as { name?: string }).name || ''))
      .join('、')
  }
  if (类型 === 'date') {
    const 日 = 对象.date as { start?: string; end?: string } | null
    return 日 ? `${日.start || ''}${日.end ? ` ~ ${日.end}` : ''}` : ''
  }
  if (类型 === 'number') return String(对象.number ?? '')
  if (类型 === 'url' || 类型 === 'email' || 类型 === 'phone_number') return String(对象[类型] || '')
  if (类型 === 'formula') {
    const 公式 = 对象.formula as { string?: string; number?: number; boolean?: boolean } | undefined
    return String(公式?.string ?? 公式?.number ?? 公式?.boolean ?? '')
  }
  if (类型 === 'people') {
    return (Array.isArray(对象.people) ? 对象.people : [])
      .map((项) => String((项 as { name?: string }).name || ''))
      .join('、')
  }
  if (类型 === 'checkbox') return 对象.checkbox ? '是' : '否'
  if (类型 === 'relation') {
    return (Array.isArray(对象.relation) ? 对象.relation : [])
      .map((项) => String((项 as { id?: string }).id || ''))
      .join('、')
  }
  return ''
}
