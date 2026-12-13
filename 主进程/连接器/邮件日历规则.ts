import type { 连接器信息, 连接器条目 } from '../../共享/类型'

export type 邮件日历连接器类型 = 'SMTP' | 'CalDAV'

export interface 时间范围 {
  起?: number
  止?: number
}

const 默认待办上限 = 20
const 最大待办上限 = 100
const 最长邮件正文 = 500_000

export function 是邮箱地址(值: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(值 || '').trim())
}

export function 选择启用连接器(
  列表: 连接器信息[],
  类型: 邮件日历连接器类型,
  指定 = ''
): 连接器信息 {
  const 词 = String(指定 || '').trim()
  const 候选 = 列表.filter((项) => 项.类型 === 类型 && 项.启用)
  if (词) {
    const 命中 = 候选.find((项) => 项.id === 词 || 项.名称 === 词)
    if (命中) return 命中
    const 存在 = 列表.find((项) => 项.id === 词 || 项.名称 === 词)
    if (!存在) throw new Error(`没有找到连接器「${词}」`)
    if (存在.类型 !== 类型) {
      throw new Error(`连接器「${存在.名称}」不是${类型 === 'SMTP' ? ' SMTP 发信' : ' CalDAV 日历'}连接器`)
    }
    throw new Error(`连接器「${存在.名称}」已停用；请先在 设置 → 连接器 启用`)
  }
  if (候选.length === 1) return 候选[0]
  const 名称 = 类型 === 'SMTP' ? 'SMTP 发信' : 'CalDAV 日历'
  if (候选.length === 0) {
    throw new Error(`本机没有启用的 ${名称}连接器；请先在 设置 → 连接器 添加并启用`)
  }
  throw new Error(`有 ${候选.length} 个启用的${名称}连接器，请用 connector 指定：${候选.map((项) => 项.名称).join('、')}`)
}

function 解析时间(文本: string, 名称: string): number | undefined {
  const 值 = String(文本 || '').trim()
  if (!值) return undefined
  const 时间 = Date.parse(值)
  if (!Number.isFinite(时间)) throw new Error(`${名称}格式不正确，请用 ISO 时间，例如 2026-12-14T10:00:00+08:00`)
  return 时间
}

export function 解析时间范围(起文本 = '', 止文本 = ''): 时间范围 {
  const 起 = 解析时间(起文本, '开始时间')
  const 止 = 解析时间(止文本, '结束时间')
  if (起 !== undefined && 止 !== undefined && 止 < 起) throw new Error('结束时间不能早于开始时间')
  return { ...(起 !== undefined ? { 起 } : {}), ...(止 !== undefined ? { 止 } : {}) }
}

export function 解析事件起止(起文本: string, 止文本 = ''): { 开始: number; 结束: number } {
  const 开始 = 解析时间(起文本, '开始时间')
  if (开始 === undefined) throw new Error('开始时间不能为空')
  const 结束 = 解析时间(止文本, '结束时间') ?? 开始 + 60 * 60 * 1000
  if (结束 <= 开始) throw new Error('结束时间必须晚于开始时间')
  return { 开始, 结束 }
}

export function 取日程上限(值: unknown): number {
  const 数 = Number(值)
  const 基 = Number.isFinite(数) ? Math.round(数) : 默认待办上限
  return Math.max(1, Math.min(最大待办上限, 基))
}

export function 筛选日程(条目: 连接器条目[], 范围: 时间范围 = {}, 上限 = 默认待办上限): 连接器条目[] {
  const 起 = 范围.起 ?? Number.NEGATIVE_INFINITY
  const 止 = 范围.止 ?? Number.POSITIVE_INFINITY
  const 限制 = Math.max(1, Math.min(最大待办上限, Math.round(上限)))
  return 条目
    .filter((项) => typeof 项.时间 === 'number' && Number.isFinite(项.时间) && 项.时间 >= 起 && 项.时间 <= 止)
    .slice()
    .sort((甲, 乙) => (甲.时间 ?? 0) - (乙.时间 ?? 0))
    .slice(0, 限制)
}

export function 格式化日程(项: 连接器条目, 连接器名称: string): string {
  const 时间 = 项.时间 ? new Date(项.时间).toLocaleString('zh-CN', { hour12: false }) : '时间未知'
  const 摘要 = String(项.摘要 || '').trim()
  const 来源 = [连接器名称, 项.来源, 项.作者].filter(Boolean).join(' · ')
  return `${时间} · ${来源 || '日历'}\n${项.标题}${摘要 ? `\n${摘要}` : ''}${项.链接 ? `\n${项.链接}` : ''}`
}

export function 校验邮件正文(值: string): string {
  const 正文 = String(值 ?? '')
  if (正文.length > 最长邮件正文) throw new Error('邮件正文超过 500KB')
  return 正文
}
