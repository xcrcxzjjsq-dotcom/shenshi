import { createHash } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import tls from 'node:tls'
import { TextDecoder } from 'node:util'
import { safeStorage } from 'electron'
import { 数据子目录 } from '../基础/数据根'
import { 广播全部, 频道 } from '../基础/事件总线'
import { 解析ICS事件 } from './日历解析'
import type {
  连接器信息,
  连接器写入,
  连接器类型,
  连接器条目,
  连接器测试结果,
  连接器同步结果
} from '../../共享/类型'

interface 存储记录 extends Omit<连接器信息, '条目数'> {
  密码密文?: string
}

interface 库文件 {
  版本: 1
  列表: 存储记录[]
}

interface 条目库文件 {
  版本: 1
  条目: Record<string, 连接器条目[]>
}

const 最大条目 = 300
const 拉取超时ms = 20000
const 同步中 = new Set<string>()
let 调度计时: NodeJS.Timeout | null = null

function 库目录(): string {
  return 数据子目录('连接器')
}

function 配置文件(): string {
  return path.join(库目录(), '连接器.json')
}

function 条目文件(): string {
  return path.join(库目录(), '条目.json')
}

function 读JSON<T>(文件: string, 默认: T): T {
  try {
    if (!fs.existsSync(文件)) return 默认
    return JSON.parse(fs.readFileSync(文件, 'utf-8')) as T
  } catch (错误) {
    // 配置损坏时先备份原文件，避免下次保存用残缺内存覆盖磁盘导致其余记录永久丢失
    try {
      fs.copyFileSync(文件, `${文件}.损坏-${Date.now()}`)
    } catch {
      // 备份失败不阻断流程
    }
    console.warn(`读取配置失败，已备份损坏文件：${文件}`, 错误)
    return 默认
  }
}

function 写JSON(文件: string, 值: unknown): void {
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  const 临时 = `${文件}.tmp`
  fs.writeFileSync(临时, JSON.stringify(值, null, 2), 'utf-8')
  fs.renameSync(临时, 文件)
}

function 读库(): 库文件 {
  const 结果 = 读JSON<库文件>(配置文件(), { 版本: 1, 列表: [] })
  if (!结果 || !Array.isArray(结果.列表)) return { 版本: 1, 列表: [] }
  return { 版本: 1, 列表: 结果.列表.filter((项) => 项 && typeof 项.id === 'string') }
}

function 读条目库(): 条目库文件 {
  const 结果 = 读JSON<条目库文件>(条目文件(), { 版本: 1, 条目: {} })
  if (!结果 || typeof 结果.条目 !== 'object' || !结果.条目) return { 版本: 1, 条目: {} }
  return { 版本: 1, 条目: 结果.条目 }
}

function 公开(项: 存储记录, 条目数: number): 连接器信息 {
  return {
    id: 项.id,
    名称: 项.名称,
    类型: 项.类型,
    地址: 项.地址,
    用户名: 项.用户名,
    有密码: Boolean(项.密码密文),
    启用: Boolean(项.启用),
    参数: 项.参数 ?? {},
    同步间隔分钟: Number(项.同步间隔分钟) || 0,
    创建时间: Number(项.创建时间) || 0,
    更新时间: Number(项.更新时间) || 0,
    最近同步: 项.最近同步,
    最近结果: 项.最近结果,
    最近错误: 项.最近错误,
    条目数
  }
}

function 规范类型(值: unknown): 连接器类型 {
  const 类型 = String(值 || '') as 连接器类型
  if (['RSS', 'WebDAV', 'CalDAV', 'IMAP', 'SMTP', '自定义HTTP', '飞书', 'Slack'].includes(类型)) return 类型
  throw new Error('连接器类型只能是 RSS、WebDAV、CalDAV、IMAP、SMTP、自定义 HTTP、飞书或 Slack')
}

function 规范地址(类型: 连接器类型, 地址: string): string {
  const 原值 = 地址.trim()
  const 默认地址 =
    类型 === '飞书' ? 'https://open.feishu.cn/open-apis' : 类型 === 'Slack' ? 'https://slack.com/api' : ''
  const 值 = 原值 || 默认地址
  if (!值) throw new Error('连接器地址不能为空')
  if (值.length > 500) throw new Error('连接器地址过长')
  if (类型 === 'IMAP' || 类型 === 'SMTP') return 值
  let 网址: URL
  try {
    网址 = new URL(值)
  } catch {
    throw new Error('地址必须是完整的 http:// 或 https:// URL')
  }
  if (!['http:', 'https:'].includes(网址.protocol)) throw new Error('地址只支持 http:// 或 https://')
  return 网址.toString()
}

function 加密密码(密码: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统凭据加密不可用，无法保存连接器密码')
  return safeStorage.encryptString(密码).toString('base64')
}

function 解密密码(密文: string): string {
  try {
    if (!密文) return ''
    return safeStorage.decryptString(Buffer.from(密文, 'base64'))
  } catch {
    return ''
  }
}

function 新id(): string {
  return `con-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function 规范化参数(值: Record<string, string> | undefined): Record<string, string> {
  const 结果: Record<string, string> = {}
  for (const [键, 原文] of Object.entries(值 ?? {})) {
    const 名称 = String(键 || '').trim().slice(0, 40)
    if (!名称) continue
    结果[名称] = String(原文 ?? '').slice(0, 4000)
  }
  return 结果
}

export function 列出连接器(): 连接器信息[] {
  const 库 = 读库()
  const 条目库 = 读条目库()
  return 库.列表
    .map((项) => 公开(项, (条目库.条目[项.id] ?? []).length))
    .sort((甲, 乙) => 乙.更新时间 - 甲.更新时间)
}

export function 读取连接器(id: string): 存储记录 | undefined {
  return 读库().列表.find((项) => 项.id === id)
}

export function 保存连接器(输入: 连接器写入): 连接器信息 {
  const 库 = 读库()
  const 名称 = String(输入.名称 || '').trim()
  if (!名称) throw new Error('连接器名称不能为空')
  if (名称.length > 40) throw new Error('连接器名称最多 40 字')
  const 类型 = 规范类型(输入.类型)
  const 地址 = 规范地址(类型, String(输入.地址 || ''))
  const 旧 = 输入.id ? 库.列表.find((项) => 项.id === 输入.id) : undefined
  if (输入.id && !旧) throw new Error('要修改的连接器已不存在')
  const 间隔 = Math.max(0, Math.min(1440, Math.round(Number(输入.同步间隔分钟) || 0)))
  const 记录: 存储记录 = {
    id: 旧?.id || 新id(),
    名称,
    类型,
    地址,
    用户名: String(输入.用户名 || '').trim().slice(0, 200),
    有密码: false,
    启用: 输入.启用 === undefined ? 旧?.启用 ?? true : Boolean(输入.启用),
    参数: 规范化参数(输入.参数),
    同步间隔分钟: 间隔,
    创建时间: 旧?.创建时间 ?? Date.now(),
    更新时间: Date.now(),
    最近同步: 旧?.最近同步,
    最近结果: 旧?.最近结果,
    最近错误: 旧?.最近错误,
    密码密文: 输入.清空密码 ? undefined : 旧?.密码密文
  }
  const 新密码 = String(输入.密码 ?? '')
  if (!输入.清空密码 && 新密码) 记录.密码密文 = 加密密码(新密码)
  // 地址或类型变了，旧的连通状态不再可信
  if (旧 && (旧.地址 !== 记录.地址 || 旧.类型 !== 记录.类型)) {
    记录.最近同步 = undefined
    记录.最近结果 = undefined
    记录.最近错误 = undefined
  }
  const 结果 = 旧 ? 库.列表.map((项) => (项.id === 旧.id ? 记录 : 项)) : [...库.列表, 记录]
  写JSON(配置文件(), { 版本: 1, 列表: 结果 })
  const 条目库 = 读条目库()
  return 公开(记录, (条目库.条目[记录.id] ?? []).length)
}

export function 删除连接器(id: string): 连接器信息[] {
  const 库 = 读库()
  const 剩余 = 库.列表.filter((项) => 项.id !== id)
  写JSON(配置文件(), { 版本: 1, 列表: 剩余 })
  const 条目库 = 读条目库()
  delete 条目库.条目[id]
  写JSON(条目文件(), 条目库)
  return 列出连接器()
}

export function 读取连接器条目(id?: string): 连接器条目[] {
  const 条目库 = 读条目库()
  if (id) return (条目库.条目[id] ?? []).slice().sort((甲, 乙) => (乙.时间 ?? 0) - (甲.时间 ?? 0))
  return Object.values(条目库.条目)
    .flat()
    .slice()
    .sort((甲, 乙) => (乙.时间 ?? 0) - (甲.时间 ?? 0))
}

/** 供 Agent 只读检索；不返回任何账号或凭据信息。停用中的传音不再对外提供缓存 */
export function 搜索连接器条目(关键词: string, 限制 = 8): Array<连接器条目 & { 连接器名称: string }> {
  const 词 = 关键词.trim().toLowerCase()
  const 配置 = 读库().列表.filter((项) => 项.启用)
  const 名称表 = new Map(配置.map((项) => [项.id, 项.名称]))
  const 全部 = 读取连接器条目().filter((项) => 名称表.has(项.连接器id))
  const 匹配 = 词
    ? 全部.filter((项) => `${项.标题}\n${项.摘要}\n${项.来源 ?? ''}\n${项.作者 ?? ''}`.toLowerCase().includes(词))
    : 全部
  return 匹配.slice(0, Math.max(1, Math.min(30, 限制))).map((项) => ({
    ...项,
    连接器名称: 名称表.get(项.连接器id) || '已删除的连接器'
  }))
}function 超时请求(地址: string, 选项: RequestInit = {}, 超时 = 拉取超时ms): Promise<Response> {
  const 控制器 = new AbortController()
  const 计时 = setTimeout(() => 控制器.abort(), 超时)
  return fetch(地址, { ...选项, signal: 控制器.signal }).finally(() => clearTimeout(计时))
}

/** 读取响应正文：先看 content-length 声明，超限直接失败；声明缺失时流式累计，超过 上限 即中止 */
async function 读取有上限正文(响应: Response, 上限: number): Promise<string> {
  const 声明长度 = Number(响应.headers.get('content-length'))
  if (Number.isFinite(声明长度) && 声明长度 > 上限) {
    throw new Error(`响应体声明 ${声明长度} 字节，超过 ${上限} 字节上限`)
  }
  const 流 = 响应.body
  if (!流) return ''
  const 读取器 = 流.getReader()
  const 块们: Buffer[] = []
  let 已收 = 0
  try {
    for (;;) {
      const { done, value: 值 } = await 读取器.read()
      if (done) break
      已收 += 值.byteLength
      if (已收 > 上限) throw new Error(`响应体超过 ${上限} 字节上限`)
      块们.push(Buffer.from(值))
    }
  } finally {
    读取器.releaseLock()
  }
  return Buffer.concat(块们).toString('utf-8')
}

function 认证头(项: 存储记录): Record<string, string> {
  if (!项.用户名) return {}
  const 密码 = 解密密码(项.密码密文 ?? '')
  return { Authorization: `Basic ${Buffer.from(`${项.用户名}:${密码}`, 'utf-8').toString('base64')}` }
}

function 去标签(文本: string): string {
  return 文本
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_全, 数: string) => String.fromCharCode(Number(数) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_全, 数: string) => String.fromCharCode(parseInt(数, 16) || 32))
    .replace(/\s+/g, ' ')
    .trim()
}

function 取标签(正文: string, 标签: string): string {
  const 匹配 = 正文.match(new RegExp(`<${标签}\\b[^>]*>([\\s\\S]*?)</${标签}>`, 'i'))
  if (!匹配) return ''
  return 去标签(匹配[1].replace(/<![CDATA[\s\S]*?\]\]>/g, (块) => 块.slice(9, -3)))
}

function 解析时间(值: string | undefined): number | undefined {
  if (!值) return undefined
  const 数 = Date.parse(值)
  return Number.isFinite(数) ? 数 : undefined
}

function 条目id(连接器id: string, 链接: string | undefined, 标题: string, 时间: number | undefined): string {
  const 键 = `${连接器id}|${链接 || ''}|${标题}|${时间 ?? ''}`
  return createHash('sha1').update(键).digest('hex').slice(0, 16)
}

function 归一条目(
  连接器id: string,
  源: string,
  标题原文: string,
  摘要原文: string,
  链接: string | undefined,
  时间原文: string | number | undefined,
  作者?: string
): 连接器条目 {
  const 标题 = 去标签(标题原文 || '').slice(0, 180) || '（无标题）'
  const 摘要 = 去标签(摘要原文 || '').slice(0, 1200)
  const 时间 = typeof 时间原文 === 'number' ? 时间原文 : 解析时间(时间原文)
  return {
    id: 条目id(连接器id, 链接, 标题, 时间),
    连接器id,
    标题,
    摘要,
    链接,
    时间,
    来源: 源,
    作者: 作者 ? 去标签(作者).slice(0, 120) : undefined
  }
}

async function 拉取飞书(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  const appId = String(项.用户名 || '').trim()
  const appSecret = 解密密码(项.密码密文 ?? '')
  if (!appId || !appSecret) throw new Error('飞书连接器需要填写 App ID（用户名）和 App Secret（密码）')
  const 基址 = 项.地址.replace(/\/+$/, '')
  const 令牌响应 = await 超时请求(`${基址}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret })
  })
  const 令牌文本 = await 令牌响应.text()
  if (!令牌响应.ok) throw new Error(`飞书获取 tenant_access_token 失败：HTTP ${令牌响应.status} ${令牌文本.slice(0, 200)}`)
  let 令牌数据: { code?: number; msg?: string; tenant_access_token?: string }
  try {
    令牌数据 = JSON.parse(令牌文本)
  } catch {
    throw new Error('飞书令牌接口返回不是合法 JSON')
  }
  if (Number(令牌数据.code || 0) !== 0 || !令牌数据.tenant_access_token) {
    throw new Error(`飞书鉴权失败：${令牌数据.msg || `code ${令牌数据.code}`}`)
  }
  const 响应 = await 超时请求(`${基址}/im/v1/chats?page_size=${Math.max(1, Math.min(50, 限制))}`, {
    headers: { Authorization: `Bearer ${令牌数据.tenant_access_token}`, Accept: 'application/json' }
  })
  const 文本 = await 响应.text()
  if (!响应.ok) throw new Error(`飞书群列表返回 HTTP ${响应.status}：${文本.slice(0, 300)}`)
  let 解析: { code?: number; msg?: string; data?: { items?: Array<Record<string, unknown>> } }
  try {
    解析 = JSON.parse(文本)
  } catch {
    throw new Error('飞书群列表返回不是合法 JSON')
  }
  if (Number(解析.code || 0) !== 0) throw new Error(`飞书群列表失败：${解析.msg || `code ${解析.code}`}`)
  const 群们 = (解析.data?.items ?? []).slice(0, 限制)
  if (群们.length === 0) throw new Error('飞书鉴权成功，但机器人还没有加入任何群')
  return 群们.map((群) => {
    const 编号 = String(群.chat_id || '')
    const 名称 = String(群.name || 群.chat_id || '飞书群')
    const 描述 = String(群.description || '飞书群；可用 chat_id 继续接入消息')
    return 归一条目(项.id, '飞书', 名称, 描述, `https://applink.feishu.cn/client/chat/open?chatId=${encodeURIComponent(编号)}`, Date.now(), 编号)
  })
}

async function 拉取Slack(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  const 令牌 = 解密密码(项.密码密文 ?? '')
  if (!令牌) throw new Error('Slack 连接器需要填写 Bot Token（密码）')
  const 基址 = 项.地址.replace(/\/+$/, '')
  const 表单 = new URLSearchParams({
    limit: String(Math.max(1, Math.min(100, 限制))),
    types: 'public_channel,private_channel',
    exclude_archived: 'true'
  })
  const 响应 = await 超时请求(`${基址}/conversations.list`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${令牌}`,
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      Accept: 'application/json'
    },
    body: 表单.toString()
  })
  const 文本 = await 响应.text()
  if (!响应.ok) throw new Error(`Slack 返回 HTTP ${响应.status}：${文本.slice(0, 300)}`)
  let 解析: { ok?: boolean; error?: string; channels?: Array<Record<string, unknown>> }
  try {
    解析 = JSON.parse(文本)
  } catch {
    throw new Error('Slack 返回不是合法 JSON')
  }
  if (!解析.ok) throw new Error(`Slack 鉴权失败：${解析.error || '未知错误'}`)
  const 频道们 = (解析.channels ?? []).slice(0, 限制)
  if (频道们.length === 0) throw new Error('Slack 鉴权成功，但没有可见频道')
  return 频道们.map((频道) => {
    const 编号 = String(频道.id || '')
    const 名称 = `#${String(频道.name || 编号 || 'channel')}`
    const 主题 = String((频道.topic as { value?: string } | undefined)?.value || (频道.purpose as { value?: string } | undefined)?.value || 'Slack 频道')
    return 归一条目(项.id, 'Slack', 名称, 主题, `https://slack.com/app_redirect?channel=${encodeURIComponent(编号)}`, Date.now(), 编号)
  })
}

async function 拉取RSS(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  // 私有源常需要 Basic 认证或自定义请求头，之前只带 Accept，用户填的凭据等于没用上
  const 响应 = await 超时请求(项.地址, {
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      ...解析请求头(项),
      ...认证头(项)
    },
    redirect: 'follow'
  })
  if (!响应.ok) throw new Error(`HTTP ${响应.status} ${响应.statusText}`)
  const 正文 = await 读取有上限正文(响应, 8_000_000)
  const 块们 =
    正文.match(/<item\b[\s\S]*?<\/item>/gi)?.slice(0, 限制) ??
    正文.match(/<entry\b[\s\S]*?<\/entry>/gi)?.slice(0, 限制) ??
    []
  if (块们.length === 0) throw new Error('返回内容里没有 RSS item 或 Atom entry')
  return 块们.map((块) => {
    const 链接 =
      块.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] ||
      取标签(块, 'link') ||
      undefined
    return 归一条目(
      项.id,
      'RSS',
      取标签(块, 'title'),
      取标签(块, 'description') || 取标签(块, 'summary') || 取标签(块, 'content'),
      链接,
      取标签(块, 'pubDate') || 取标签(块, 'published') || 取标签(块, 'updated'),
      取标签(块, 'author') || 取标签(块, 'dc:creator')
    )
  })
}

function 解析DAV(项: 存储记录, 正文: string, 限制: number, 来源: 'WebDAV' | 'CalDAV'): 连接器条目[] {
  const 响应块们 =
    正文.match(/<(?:[A-Za-z0-9_-]+:)?response\b[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?response>/gi) ?? []
  const 条目: 连接器条目[] = []
  for (const 块 of 响应块们.slice(0, 限制 + 1)) {
    const 链接原文 = 块.match(/<(?:[A-Za-z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?href>/i)?.[1] ?? ''
    const 名称 = 块.match(/<(?:[A-Za-z0-9_-]+:)?displayname\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?displayname>/i)?.[1] ?? ''
    const 长度 = 块.match(/<(?:[A-Za-z0-9_-]+:)?getcontentlength\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?getcontentlength>/i)?.[1] ?? ''
    const 修改 = 块.match(/<(?:[A-Za-z0-9_-]+:)?getlastmodified\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?getlastmodified>/i)?.[1] ?? ''
    const 是集合 = /<(?:[A-Za-z0-9_-]+:)?collection\b/i.test(块)
    const 原始链接 = 去标签(链接原文)
    if (!原始链接) continue
    let 链接 = 原始链接
    try {
      链接 = new URL(原始链接, 项.地址).toString()
    } catch {
      // 保留原始 href
    }
    let 标题 = 去标签(名称) || 链接.split('/').filter(Boolean).pop() || 链接
    try {
      标题 = decodeURIComponent(标题)
    } catch {
      // href 里有非法的百分号编码，保留原文
    }
    if (是集合 && 标题 === 去标签(名称) && !名称) continue
    const 摘要 = 是集合
      ? `${来源} 集合`
      : `${来源} 资源${长度 ? `，${Number(长度).toLocaleString('zh-CN')} 字节` : ''}`
    条目.push(归一条目(项.id, 来源, 标题, 摘要, 是集合 ? undefined : 链接, 修改, undefined))
  }
  if (条目.length === 0) throw new Error('PROPFIND 返回里没有可识别的资源')
  return 条目.slice(0, 限制)
}

/** CalDAV 先列资源，再逐个取 ICS；条目时间用 DTSTART，不用文件修改时间 */
async function 拉取CalDAV日程(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  const 资源们 = await 拉取DAV资源(项, Math.min(300, Math.max(1, 限制 + 10)), 'CalDAV')
  const 链接们 = [...new Set(资源们.map((条) => 条.链接).filter((链接): 链接 is string => Boolean(链接)))]
  if (链接们.length === 0) throw new Error('CalDAV 日历里没有可读取的事件资源')
  const 事件们: 连接器条目[] = []
  const 已见 = new Set<string>()
  for (const 链接 of 链接们.slice(0, Math.max(1, 限制 + 10))) {
    try {
      const 响应 = await 超时请求(链接, {
        method: 'GET',
        headers: { ...解析请求头(项), ...认证头(项) }
      })
      if (!响应.ok) continue
      for (const 事件 of 解析ICS事件(await 响应.text())) {
        const 时间 = new Date(事件.开始).toLocaleString('zh-CN', { hour12: false })
        const 摘要 = [时间, 事件.地点 ? `地点：${事件.地点}` : '', 事件.说明 || ''].filter(Boolean).join(' · ')
        const 条目 = 归一条目(项.id, 'CalDAV', 事件.标题, 摘要, 事件.链接 || 链接, 事件.开始)
        if (已见.has(条目.id)) continue
        已见.add(条目.id)
        事件们.push(条目)
      }
    } catch {
      // 单个 .ics 读取失败不拖垮整个日历；全部失败时在末尾明确报错
    }
    if (事件们.length >= 限制) break
  }
  if (事件们.length === 0) throw new Error('CalDAV 日历没有可读取的事件')
  return 事件们
    .sort((甲, 乙) => (甲.时间 ?? 0) - (乙.时间 ?? 0))
    .slice(0, 限制)
}

async function 拉取DAV资源(项: 存储记录, 限制: number, 来源: 'WebDAV' | 'CalDAV'): Promise<连接器条目[]> {
  const 响应 = await 超时请求(项.地址, {
    method: 'PROPFIND',
    headers: {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
      ...解析请求头(项),
      ...认证头(项)
    },
    body:
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<d:propfind xmlns:d="DAV:"><d:prop>' +
      '<d:displayname/><d:getcontentlength/><d:getlastmodified/><d:resourcetype/>' +
      '</d:prop></d:propfind>'
  })
  if (![200, 207].includes(响应.status)) throw new Error(`PROPFIND 返回 HTTP ${响应.status} ${响应.statusText}`)
  return 解析DAV(项, await 响应.text(), 限制, 来源)
}

class 行会话 {
  protected 套接字: tls.TLSSocket | net.Socket
  protected 缓冲 = ''
  protected 待处理行: string[] = []
  protected 等待者: Array<{
    判定: (行: string) => boolean
    完成: (文本: string) => void
    失败: (错误: Error) => void
    计时: NodeJS.Timeout
  }> = []
  protected 关闭错误: Error | null = null
  private 数据监听 = (块: string) => this.喂(块)
  private 错误监听 = (错误: Error) => this.断开(错误)
  private 关闭监听 = () => this.断开(new Error('连接已关闭'))

  constructor(套接字: tls.TLSSocket | net.Socket) {
    this.套接字 = 套接字
    this.绑定(套接字)
  }

  private 绑定(套接字: tls.TLSSocket | net.Socket): void {
    套接字.setEncoding('utf8')
    套接字.on('data', this.数据监听)
    套接字.on('error', this.错误监听)
    套接字.on('close', this.关闭监听)
  }

  /** STARTTLS 升级后把后续数据接到新套接字；旧连接不再触发关闭错误 */
  换套接字(新套接字: tls.TLSSocket): void {
    const 旧 = this.套接字
    旧.removeListener('data', this.数据监听)
    旧.removeListener('error', this.错误监听)
    旧.removeListener('close', this.关闭监听)
    this.套接字 = 新套接字
    this.缓冲 = ''
    this.绑定(新套接字)
  }

  protected 喂(块: string): void {
    this.缓冲 += 块
    let 换行 = this.缓冲.indexOf('\n')
    while (换行 >= 0) {
      const 行 = this.缓冲.slice(0, 换行).replace(/\r$/, '')
      this.缓冲 = this.缓冲.slice(换行 + 1)
      this.分发(行)
      换行 = this.缓冲.indexOf('\n')
    }
  }

  protected 分发(行: string): void {
    for (let 位 = 0; 位 < this.等待者.length; 位 += 1) {
      const 等待 = this.等待者[位]
      if (!等待.判定(行)) continue
      this.等待者.splice(位, 1)
      clearTimeout(等待.计时)
      等待.完成(行)
      return
    }
    // 欢迎语可能在注册等待者之前就到了；先排队，别丢
    this.待处理行.push(行)
    if (this.待处理行.length > 500) this.待处理行.shift()
  }

  protected 断开(错误: Error): void {
    if (this.关闭错误) return
    this.关闭错误 = 错误
    for (const 等待 of this.等待者.splice(0)) {
      clearTimeout(等待.计时)
      等待.失败(错误)
    }
  }

  /** 等一行满足条件；同时保留后续行交给下一次等待 */
  等(判定: (行: string) => boolean, 毫秒 = 15000): Promise<string> {
    if (this.关闭错误) return Promise.reject(this.关闭错误)
    const 已到 = this.待处理行.findIndex(判定)
    if (已到 >= 0) return Promise.resolve(this.待处理行.splice(已到, 1)[0])
    return new Promise((完成, 失败) => {
      const 计时 = setTimeout(() => {
        const 位 = this.等待者.findIndex((项) => 项.计时 === 计时)
        if (位 >= 0) this.等待者.splice(位, 1)
        失败(new Error('等待服务器响应超时'))
      }, 毫秒)
      this.等待者.push({ 判定, 完成, 失败, 计时 })
    })
  }

  async 等多行(开始: (行: string) => boolean, 结束: (行: string) => boolean, 毫秒 = 15000): Promise<string[]> {
    const 行们: string[] = []
    let 已开始 = false
    while (true) {
      const 行 = await this.等((值) => (已开始 ? true : 开始(值) || 结束(值)), 毫秒)
      行们.push(行)
      已开始 = true
      if (结束(行)) return 行们
    }
  }
}

class IMAP会话 extends 行会话 {
  private 序号 = 0

  constructor(套接字: tls.TLSSocket) {
    super(套接字)
  }

  async 命令(文本: string, 毫秒 = 15000): Promise<string[]> {
    this.序号 += 1
    const 标记 = `a${this.序号}`
    this.套接字.write(`${标记} ${文本}\r\n`)
    return this.等多行(
      (行) => 行.startsWith('* '),
      (行) => 行.startsWith(`${标记} `),
      毫秒
    )
  }

  async 登录(用户名: string, 密码: string): Promise<void> {
    const 响应 = await this.命令(`LOGIN "${转义IMAP(用户名)}" "${转义IMAP(密码)}"`)
    const 末行 = 响应[响应.length - 1] || ''
    if (!/^[^ ]+ OK/i.test(末行)) throw new Error(`IMAP 登录失败：${末行.slice(0, 160)}`)
  }

  async 邮箱(): Promise<string[]> {
    const 响应 = await this.命令('LIST "" "*"')
    const 名称: string[] = []
    for (const 行 of 响应) {
      if (!/^\* LIST /i.test(行)) continue
      const 匹配 = 行.match(/(?:"((?:\\.|[^"])*)"|NIL)\s*$/i)
      if (!匹配) continue
      const 值 = 匹配[1] !== undefined ? 匹配[1].replace(/\\(["\\])/g, '$1') : ''
      if (值) 名称.push(值)
    }
    return 名称
  }

  async 选取(名称: string): Promise<number> {
    const 响应 = await this.命令(`EXAMINE "${转义IMAP(名称)}"`)
    const 末行 = 响应[响应.length - 1] || ''
    if (!/^[^ ]+ OK/i.test(末行)) throw new Error(`IMAP 打开邮箱失败：${末行.slice(0, 160)}`)
    const 存在 = 响应.join('\n').match(/^\* (\d+) EXISTS$/im)
    return 存在 ? Number(存在[1]) : 0
  }

  /** 拉邮件头与正文前 4KB；BODY.PEEK 不会改变已读标记 */
  async 邮件头(起: number, 止: number): Promise<string[]> {
    return this.命令(`FETCH ${起}:${止} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE CONTENT-TRANSFER-ENCODING CONTENT-TYPE)] BODY.PEEK[TEXT]<0.4096>)`)
  }

  async 关闭(): Promise<void> {
    try {
      await this.命令('LOGOUT', 3000)
    } catch {
      // 已断开就不必再等
    }
    this.套接字.destroy()
  }
}

function 转义IMAP(值: string): string {
  return String(值 || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function 解码邮件字节(字节: Uint8Array, 字符集: string): string {
  try {
    return new TextDecoder(字符集.trim().toLowerCase() || 'utf-8', { fatal: false }).decode(字节)
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(字节)
  }
}

function 解码邮件头(值: string): string {
  return String(值 || '')
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]+)\?=/g, (_, 字符集: string, 编码: string, 文本: string) => {
      try {
        if (编码.toUpperCase() === 'B') return 解码邮件字节(Buffer.from(文本, 'base64'), 字符集)
        const 字节: number[] = []
        for (let 位 = 0; 位 < 文本.length; 位 += 1) {
          const 字 = 文本[位]
          if (字 === '=' && /^[0-9A-Fa-f]{2}$/.test(文本.slice(位 + 1, 位 + 3))) {
            字节.push(parseInt(文本.slice(位 + 1, 位 + 3), 16))
            位 += 2
          } else if (字 === '_') {
            字节.push(32)
          } else {
            字节.push(字.charCodeAt(0))
          }
        }
        return 解码邮件字节(Uint8Array.from(字节), 字符集)
      } catch {
        return 文本
      }
    })
    .replace(/\r?\n/g, ' ')
    .trim()
}

function 解析邮件头块(行们: string[]): Record<string, string> {
  const 头: Record<string, string> = {}
  let 当前 = ''
  for (const 行 of 行们) {
    if (!行.trim()) {
      当前 = ''
      continue
    }
    if (/^[ \t]/.test(行) && 当前) {
      头[当前] = `${头[当前]} ${行.trim()}`
      continue
    }
    const 匹配 = 行.match(/^([^:]+):\s*(.*)$/)
    if (!匹配) {
      当前 = ''
      continue
    }
    当前 = 匹配[1].trim().toLowerCase()
    头[当前] = 匹配[2]
  }
  return 头
}

function 解析IMAP时间(原文: string): number | undefined {
  const 匹配 = 原文.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})/)
  if (!匹配) return undefined
  const 月 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(匹配[2].toLowerCase())
  if (月 < 0) return undefined
  const 偏移 = (Number(匹配[8]) * 60 + Number(匹配[9])) * 60000 * (匹配[7] === '-' ? -1 : 1)
  return Date.UTC(Number(匹配[3]), 月, Number(匹配[1]), Number(匹配[4]), Number(匹配[5]), Number(匹配[6])) - 偏移
}

function 解析IMAP邮件(行们: string[], 项: 存储记录): 连接器条目[] {
  const 条目: 连接器条目[] = []
  let 当前: { 头: string[]; 内部时间: string; uid: string; 正文: string[]; 进入正文: boolean } | null = null
  const 收尾 = () => {
    if (!当前) return
    const 头 = 解析邮件头块(当前.头)
    const 主题 = 解码邮件头(头.subject || '') || '（无主题）'
    const 发件人 = 解码邮件头(头.from || '')
    const 时间 = 解析IMAP时间(当前.内部时间) ?? 解析时间(头.date || '')
    const 正文原文 = 当前.正文
      .join('\n')
      .replace(/^\{[0-9]+\}$/gm, '')
      .trim()
    const 编码 = String(头['content-transfer-encoding'] || '').toLowerCase()
    let 正文 = 正文原文
    try {
      if (编码.includes('base64')) 正文 = Buffer.from(正文.replace(/\s+/g, ''), 'base64').toString('utf-8')
      else if (编码.includes('quoted-printable')) {
        // QP 是字节级编码：先按字节收集（=XX 转字节、_ 转空格、软换行丢弃），
        // 再整体按 UTF-8 解码；直接对码点 String.fromCharCode 会让多字节 UTF-8 乱码
        const 清理软换行 = 正文.replace(/=\r?\n/g, '')
        const 原始 = Buffer.from(清理软换行, 'utf-8')
        const 字节们: Buffer[] = []
        for (let i = 0; i < 原始.length; i++) {
          const 字节 = 原始[i]
          if (字节 === 0x3d /* '=' */ && i + 3 <= 原始.length) {
            const 码 = 原始.toString('hex', i + 1, i + 3)
            if (/^[0-9A-Fa-f]{2}$/.test(码)) {
              字节们.push(Buffer.from([parseInt(码, 16)]))
              i += 2
              continue
            }
          }
          字节们.push(Buffer.from([字节 === 0x5f /* '_' */ ? 0x20 : 字节]))
        }
        正文 = Buffer.concat(字节们).toString('utf-8')
      }
    } catch {
      // 解码失败时保留原文
    }
    正文 = 去标签(正文).replace(/\s+/g, ' ').trim().slice(0, 600)
    const 摘要 = `${发件人 ? `来自 ${发件人}；` : ''}${正文 || 'IMAP 已读取邮件头，正文为空或不是纯文本'}`
    条目.push(归一条目(项.id, 'IMAP', 主题, 摘要, undefined, 时间, 发件人 || undefined))
    当前 = null
  }
  for (const 行 of 行们) {
    if (/^\* \d+ FETCH \(/i.test(行)) {
      收尾()
      const 日期 = 行.match(/INTERNALDATE "([^"]+)"/i)
      const uid = 行.match(/\bUID (\d+)/i)
      当前 = { 头: [], 内部时间: 日期?.[1] ?? '', uid: uid?.[1] ?? '', 正文: [], 进入正文: false }
      continue
    }
    if (!当前) continue
    if (行 === ')') {
      收尾()
      continue
    }
    if (!当前.进入正文) {
      if (!行.trim()) {
        当前.进入正文 = true
        continue
      }
      当前.头.push(行)
    } else {
      当前.正文.push(行)
    }
  }
  收尾()
  return 条目
}

function 解析邮件主机(项: 存储记录): { 主机: string; 端口: number; tls: boolean } {
  const 原文 = 项.地址.trim()
  let 主机 = 原文
  let 端口 = 993
  let 安全 = true
  if (/^imaps:\/\//i.test(原文)) {
    主机 = 原文.replace(/^imaps:\/\//i, '')
    端口 = 993
    安全 = true
  } else if (/^imap:\/\//i.test(原文)) {
    主机 = 原文.replace(/^imap:\/\//i, '')
    端口 = 143
    安全 = false
  }
  const 匹配 = 主机.match(/:(\d+)$/)
  if (匹配) {
    端口 = Number(匹配[1])
    主机 = 主机.slice(0, 匹配.index)
  }
  if (!主机 || /\s/.test(主机)) throw new Error('IMAP 地址格式应为 host:993 或 imaps://host')
  if (!安全 || 端口 === 143) throw new Error('IMAP 连接器只支持 TLS；请把地址写成 host:993 或 imaps://host')
  return { 主机, 端口, tls: true }
}

function 连接TLS(主机: string, 端口: number): Promise<tls.TLSSocket> {
  return new Promise((完成, 失败) => {
    const 套接字 = tls.connect({ host: 主机, port: 端口, servername: 主机, rejectUnauthorized: true }, () => {
      套接字.removeListener('error', 失败)
      完成(套接字)
    })
    套接字.setTimeout(15000, () => {
      套接字.destroy()
      失败(new Error('连接超时'))
    })
    套接字.once('error', 失败)
  })
}

/** STARTTLS 前的明文连接；只用于 587/25 等先明文再升级的 SMTP */
function 连接明文(主机: string, 端口: number): Promise<net.Socket> {
  return new Promise((完成, 失败) => {
    const 套接字 = net.connect({ host: 主机, port: 端口 }, () => {
      套接字.removeListener('error', 失败)
      完成(套接字)
    })
    套接字.setTimeout(15000, () => {
      套接字.destroy()
      失败(new Error('连接超时'))
    })
    套接字.once('error', 失败)
  })
}

function 升级TLS(套接字: net.Socket, 主机: string): Promise<tls.TLSSocket> {
  return new Promise((完成, 失败) => {
    const 安全 = tls.connect({ socket: 套接字, servername: 主机, rejectUnauthorized: true }, () => {
      安全.removeListener('error', 失败)
      完成(安全)
    })
    安全.setTimeout(15000, () => {
      安全.destroy()
      失败(new Error('TLS 握手超时'))
    })
    安全.once('error', 失败)
  })
}

async function 拉取IMAP(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  const { 主机, 端口 } = 解析邮件主机(项)
  const 套接字 = await 连接TLS(主机, 端口)
  const 会话 = new IMAP会话(套接字)
  try {
    const 欢迎 = await 会话.等((行) => /^\* OK/i.test(行), 15000).catch((错误) => {
      throw new Error(`IMAP 服务器没有返回 OK 欢迎语：${错误 instanceof Error ? 错误.message : String(错误)}`)
    })
    if (!欢迎) throw new Error('IMAP 欢迎语为空')
    await 会话.登录(项.用户名 ?? '', 解密密码(项.密码密文 ?? ''))
    const 邮箱 = await 会话.邮箱()
    if (邮箱.length === 0) throw new Error('IMAP 登录成功，但没有列出任何邮箱')
    const 总数 = await 会话.选取('INBOX')
    if (总数 > 0) {
      const 取数 = Math.min(限制, 5, 总数)
      const 首封 = 总数 - 取数 + 1
      const 响应 = await 会话.邮件头(首封, 总数)
      const 邮件 = 解析IMAP邮件(响应, 项)
      if (邮件.length === 0) throw new Error(`IMAP INBOX 有 ${总数} 封邮件，但未能解析出邮件头`)
      return 邮件
    }
    return 邮箱.slice(0, 限制).map((名称) =>
      归一条目(项.id, 'IMAP', 名称, 'IMAP 邮件文件夹；INBOX 暂无邮件，未读取正文', undefined, Date.now())
    )
  } finally {
    await 会话.关闭().catch(() => undefined)
  }
}

class SMTP会话 extends 行会话 {
  constructor(套接字: tls.TLSSocket | net.Socket) {
    super(套接字)
  }

  async 命令(文本: string, 期望: number, 毫秒 = 15000): Promise<string> {
    this.套接字.write(`${文本}\r\n`)
     const 行们 = await this.等多行(
      (行) => /^\d{3}[ -]/.test(行),
      (行) => /^\d{3} /.test(行),
      毫秒
    )
    const 末行 = 行们[行们.length - 1] || ''
    if (Number(末行.slice(0, 3)) !== 期望) throw new Error(`SMTP 期望 ${期望}，实际：${末行.slice(0, 160)}`)
    return 行们.join('\n')
  }

  async 关闭(): Promise<void> {
    try {
      await this.命令('QUIT', 221, 3000)
    } catch {
      // 已断开就不必再等
    }
    this.套接字.destroy()
  }

  /** DATA 之后写入整封邮件并等待 250；正文必须已按 RFC 5321 做点转义 */
  async 发送正文(正文: string): Promise<string> {
    this.套接字.write(正文)
    const 行们 = await this.等多行(
      (行) => /^\d{3}[ -]/.test(行),
      (行) => /^\d{3} /.test(行),
      30000
    )
    const 末行 = 行们[行们.length - 1] || ''
    if (Number(末行.slice(0, 3)) !== 250) throw new Error(`SMTP 发信失败：${末行.slice(0, 200)}`)
    return 行们.join('\n')
  }
}

function 解析SMTP主机(项: 存储记录): { 主机: string; 端口: number; 直接TLS: boolean } {
  const 原文 = 项.地址.trim()
  let 主机 = 原文
  let 端口 = 465
  let 直接TLS = true
  if (/^smtps:\/\//i.test(原文)) {
    主机 = 原文.replace(/^smtps:\/\//i, '')
    端口 = 465
    直接TLS = true
  } else if (/^smtp:\/\//i.test(原文)) {
    主机 = 原文.replace(/^smtp:\/\//i, '')
    端口 = 587
    直接TLS = false
  }
  const 匹配 = 主机.match(/:(\d+)$/)
  if (匹配) {
    端口 = Number(匹配[1])
    主机 = 主机.slice(0, 匹配.index)
    直接TLS = 端口 === 465
  }
  if (!主机 || /\s/.test(主机)) throw new Error('SMTP 地址格式应为 host:465、host:587 或 smtps://host')
  if (![465, 587, 25].includes(端口)) throw new Error('SMTP 只支持 465 隐式 TLS，或 587/25 STARTTLS')
  return { 主机, 端口, 直接TLS }
}

function 解析SMTP认证(握手: string): string[] {
  const 机制 = new Set<string>()
  for (const 行 of 握手.split(/\r?\n/)) {
    const 匹配 = 行.match(/^250[- ]AUTH[ =](.+)$/i)
    if (!匹配) continue
    for (const 项 of 匹配[1].trim().split(/\s+/)) {
      const 名称 = 项.toUpperCase()
      if (名称) 机制.add(名称)
    }
  }
  return [...机制]
}

async function 测试SMTP(项: 存储记录): Promise<string> {
  const { 主机, 端口, 直接TLS } = 解析SMTP主机(项)
  const 明文 = 直接TLS ? null : await 连接明文(主机, 端口)
  const 套接字 = 直接TLS ? await 连接TLS(主机, 端口) : 明文!
  const 会话 = new SMTP会话(套接字)
  try {
    const 欢迎 = await 会话.等((行) => /^\d{3}/.test(行), 15000)
    if (!/^220/.test(欢迎)) throw new Error(`SMTP 欢迎语异常：${欢迎.slice(0, 160)}`)
    let 握手 = await 会话.命令('EHLO shenshi.local', 250)
    if (!直接TLS) {
      if (!/STARTTLS/i.test(握手)) throw new Error('SMTP 服务器没有在 EHLO 中声明 STARTTLS，无法升级加密连接')
      await 会话.命令('STARTTLS', 220)
      const 安全 = await 升级TLS(明文!, 主机)
      会话.换套接字(安全)
      握手 = await 会话.命令('EHLO shenshi.local', 250)
    }
    let 使用认证 = ''
    if (项.用户名) {
      const 可选 = 解析SMTP认证(握手)
      if (可选.length === 0) {
        throw new Error(`SMTP 服务器没有声明 AUTH 登录能力（${主机}:${端口}），该端口可能只允许收信`)
      }
      if (可选.includes('PLAIN')) 使用认证 = 'PLAIN'
      else if (可选.includes('LOGIN')) 使用认证 = 'LOGIN'
      else throw new Error(`SMTP 服务器只声明 AUTH ${可选.join('/')}，本应用目前支持 PLAIN 与 LOGIN`)

      const 密码 = 解密密码(项.密码密文 ?? '')
      if (使用认证 === 'PLAIN') {
        const 凭据 = Buffer.from(`\u0000${项.用户名}\u0000${密码}`, 'utf-8').toString('base64')
        try {
          await 会话.命令(`AUTH PLAIN ${凭据}`, 235)
        } catch (错误) {
          const 原因 = 错误 instanceof Error ? 错误.message.replace(/^SMTP 期望 235，实际：/, '') : String(错误)
          throw new Error(`SMTP 登录失败：${原因}`)
        }
      } else {
        let 认证: string
        try {
          认证 = await 会话.命令('AUTH LOGIN', 334)
        } catch (错误) {
          throw new Error(`SMTP 服务器不接受 AUTH LOGIN：${错误 instanceof Error ? 错误.message : String(错误)}`)
        }
        if (!/^334/.test(认证)) throw new Error('SMTP 服务器不接受 AUTH LOGIN')
        await 会话.命令(Buffer.from(项.用户名, 'utf-8').toString('base64'), 334)
        try {
          await 会话.命令(Buffer.from(密码, 'utf-8').toString('base64'), 235)
        } catch (错误) {
          const 原因 = 错误 instanceof Error ? 错误.message.replace(/^SMTP 期望 235，实际：/, '') : String(错误)
          throw new Error(`SMTP 登录失败：${原因}`)
        }
      }
    }
    return 使用认证
  } finally {
    await 会话.关闭().catch(() => undefined)
  }
}

export async function 发送连接器邮件(id: string, 输入: import('../../共享/类型').连接器发信输入): Promise<import('../../共享/类型').连接器发信结果> {
  const 开始 = Date.now()
  try {
    const 项 = 读取连接器(id)
    if (!项) throw new Error('连接器不存在')
    if (项.类型 !== 'SMTP') throw new Error('只有 SMTP 连接器可以发信')
    if (!项.启用) throw new Error('SMTP 连接器已停用')
    const 收件人 = String(输入.收件人 || '').trim()
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(收件人)) throw new Error('收件人邮箱格式不正确')
    const 主题 = String(输入.主题 || '').replace(/[\r\n]+/g, ' ').trim()
    const 正文 = String(输入.正文 || '')
    if (!主题) throw new Error('邮件主题不能为空')
    if (正文.length > 500_000) throw new Error('邮件正文超过 500KB')

    const { 主机, 端口, 直接TLS } = 解析SMTP主机(项)
    const 明文 = 直接TLS ? null : await 连接明文(主机, 端口)
    const 套接字 = 直接TLS ? await 连接TLS(主机, 端口) : 明文!
    const 会话 = new SMTP会话(套接字)
    try {
      const 欢迎 = await 会话.等((行) => /^\d{3}/.test(行), 15000)
      if (!/^220/.test(欢迎)) throw new Error(`SMTP 欢迎语异常：${欢迎.slice(0, 160)}`)
      let 握手 = await 会话.命令('EHLO shenshi.local', 250)
      if (!直接TLS) {
        if (!/STARTTLS/i.test(握手)) throw new Error('SMTP 服务器没有声明 STARTTLS')
        await 会话.命令('STARTTLS', 220)
        const 安全 = await 升级TLS(明文!, 主机)
        会话.换套接字(安全)
        握手 = await 会话.命令('EHLO shenshi.local', 250)
      }
      if (项.用户名) {
        const 可选 = 解析SMTP认证(握手)
        const 密码 = 解密密码(项.密码密文 ?? '')
        if (可选.includes('PLAIN')) {
          const 凭据 = Buffer.from(`\u0000${项.用户名}\u0000${密码}`, 'utf-8').toString('base64')
          await 会话.命令(`AUTH PLAIN ${凭据}`, 235)
        } else if (可选.includes('LOGIN')) {
          await 会话.命令('AUTH LOGIN', 334)
          await 会话.命令(Buffer.from(项.用户名, 'utf-8').toString('base64'), 334)
          await 会话.命令(Buffer.from(密码, 'utf-8').toString('base64'), 235)
        } else {
          throw new Error(`SMTP 服务器没有可用的 AUTH 机制（${可选.join('/') || '无'}）`)
        }
      }
      const 发件人 = String(项.用户名 || '').trim()
      if (!发件人) throw new Error('SMTP 连接器需要填写发件邮箱（用户名）')
      const 纯邮箱 = 发件人.match(/<([^>]+)>/)?.[1] || 发件人
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(纯邮箱)) throw new Error('发件邮箱格式不正确')
      await 会话.命令(`MAIL FROM:<${纯邮箱}>`, 250)
      await 会话.命令(`RCPT TO:<${收件人}>`, 250).catch(async (错误) => {
        // 部分服务器对 RCPT 返回 251
        if (错误 instanceof Error && /期望 250，实际：251/.test(错误.message)) return
        throw 错误
      })
      await 会话.命令('DATA', 354)
      const 编码正文 = Buffer.from(正文, 'utf-8').toString('base64').replace(/(.{76})/g, '$1\r\n')
      const 头 = [
        `From: <${纯邮箱}>`,
        `To: <${收件人}>`,
        `Subject: =?UTF-8?B?${Buffer.from(主题, 'utf-8').toString('base64')}?=`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@shenshi.local>`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        ''
      ].join('\r\n')
      await 会话.发送正文(`${头}\r\n${编码正文}\r\n.\r\n`)
      return { ok: true, message: `邮件已发送给 ${收件人}`, 耗时ms: Date.now() - 开始 }
    } finally {
      await 会话.关闭().catch(() => undefined)
    }
  } catch (错误) {
    return { ok: false, message: `发信失败：${错误 instanceof Error ? 错误.message : String(错误)}`, 耗时ms: Date.now() - 开始 }
  }
}

function 解析请求头(项: 存储记录): Record<string, string> {
  const 头: Record<string, string> = {}
  const 原文 = 项.参数?.请求头 || ''
  if (!原文.trim()) return 头
  try {
    const 解析 = JSON.parse(原文) as Record<string, unknown>
    if (解析 && typeof 解析 === 'object') {
      for (const [键, 值] of Object.entries(解析)) {
        const 名称 = String(键 || '').trim()
        if (名称 && !/[\r\n]/.test(名称)) 头[名称] = String(值 ?? '')
      }
      return 头
    }
  } catch {
    // 允许 Key: Value 逐行写法
  }
  for (const 行 of 原文.split(/\r?\n/)) {
    const 位 = 行.indexOf(':')
    if (位 <= 0) continue
    const 名称 = 行.slice(0, 位).trim()
    const 值 = 行.slice(位 + 1).trim()
    if (名称 && !/[\r\n]/.test(名称)) 头[名称] = 值
  }
  return 头
}

function 取对象数组(值: unknown): Record<string, unknown>[] {
  if (Array.isArray(值)) return 值.filter((项): 项 is Record<string, unknown> => Boolean(项) && typeof 项 === 'object')
  if (!值 || typeof 值 !== 'object') return []
  const 对象 = 值 as Record<string, unknown>
  for (const 键 of ['items', 'results', 'data', 'list', 'entries']) {
    const 子 = 对象[键]
    if (Array.isArray(子)) return 取对象数组(子)
  }
  return [对象]
}

function 取字段(项: Record<string, unknown>, 键们: string[]): string {
  for (const 键 of 键们) {
    const 值 = 项[键]
    if (typeof 值 === 'string' && 值.trim()) return 值
    if (typeof 值 === 'number' && Number.isFinite(值)) return String(值)
  }
  return ''
}

async function 拉取HTTP(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  const 头: Record<string, string> = { Accept: 'application/json, text/plain, */*', ...解析请求头(项), ...认证头(项) }
  const 响应 = await 超时请求(项.地址, { headers: 头 })
  if (!响应.ok) throw new Error(`HTTP ${响应.status} ${响应.statusText}`)
  const 类型 = 响应.headers.get('content-type') ?? ''
  const 正文 = await 读取有上限正文(响应, 8_000_000)
  if (!类型.includes('json') && !/^[\[{]/.test(正文.trim())) {
    if (/<item\b|<entry\b/i.test(正文)) {
      const 原地址 = 项.地址
      // Atom 用 <entry>，之前只认 <item>，Atom 源会掉进 JSON 解析并报「不是合法 JSON」
      const 结果 =
        正文.match(/<item\b[\s\S]*?<\/item>/gi)?.slice(0, 限制) ??
        正文.match(/<entry\b[\s\S]*?<\/entry>/gi)?.slice(0, 限制) ??
        []
      if (结果.length === 0) throw new Error('返回内容里没有 RSS item 或 Atom entry')
      return 结果.map((块) =>
        归一条目(
          项.id,
          '自定义HTTP',
          取标签(块, 'title'),
          取标签(块, 'description') || 取标签(块, 'summary') || 取标签(块, 'content'),
          块.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] || 取标签(块, 'link') || 原地址,
          取标签(块, 'pubDate') || 取标签(块, 'published') || 取标签(块, 'updated')
        )
      )
    }
    throw new Error('自定义 HTTP 连接器需要返回 JSON 数组或 RSS/Atom')
  }
  let 解析: unknown
  try {
    解析 = JSON.parse(正文)
  } catch {
    throw new Error('返回内容不是合法 JSON')
  }
  const 数组 = 取对象数组(解析).slice(0, 限制)
  if (数组.length === 0) throw new Error('JSON 里没有可识别的条目')
  return 数组.map((对象) => {
    const 标题 = 取字段(对象, ['title', 'name', 'subject', 'headline', 'label']) || '（无标题）'
    const 摘要 = 取字段(对象, ['summary', 'description', 'content', 'snippet', 'text', 'body'])
    const 链接 = 取字段(对象, ['link', 'url', 'html_url', 'web_url', 'permalink']) || 项.地址
    const 时间 = 取字段(对象, ['date', 'published', 'updated', 'created_at', 'createdAt', 'time', 'timestamp'])
    const 作者 = 取字段(对象, ['author', 'user', 'creator', 'from'])
    return 归一条目(项.id, '自定义HTTP', 标题, 摘要 || JSON.stringify(对象).slice(0, 600), 链接, 时间, 作者)
  })
}

async function 拉取一次(项: 存储记录, 限制: number): Promise<连接器条目[]> {
  if (项.类型 === 'RSS') return 拉取RSS(项, 限制)
  if (项.类型 === 'WebDAV') return 拉取DAV资源(项, 限制, 'WebDAV')
  if (项.类型 === 'CalDAV') return 拉取CalDAV日程(项, 限制)
  if (项.类型 === 'IMAP') return 拉取IMAP(项, 限制)
  if (项.类型 === '自定义HTTP') return 拉取HTTP(项, 限制)
  if (项.类型 === '飞书') return 拉取飞书(项, 限制)
  if (项.类型 === 'Slack') return 拉取Slack(项, 限制)
  throw new Error('SMTP 连接器只用于发信连通性测试，不产生条目')
}

function 合并存储连接器(输入: 连接器写入): 存储记录 {
  const 旧 = 输入.id ? 读取连接器(输入.id) : undefined
  const 名称 = String(输入.名称 || 旧?.名称 || '').trim()
  if (!名称) throw new Error('连接器名称不能为空')
  const 类型 = 规范类型(输入.类型 || 旧?.类型)
  const 地址 = 规范地址(类型, String(输入.地址 || 旧?.地址 || ''))
  let 密码密文 = 输入.清空密码 ? undefined : 旧?.密码密文
  if (!输入.清空密码 && String(输入.密码 ?? '')) 密码密文 = 加密密码(String(输入.密码))
  return {
    id: 旧?.id || 新id(),
    名称,
    类型,
    地址,
    用户名: String(输入.用户名 ?? 旧?.用户名 ?? '').trim(),
    有密码: Boolean(密码密文),
    启用: 输入.启用 === undefined ? 旧?.启用 ?? true : Boolean(输入.启用),
    参数: 规范化参数(输入.参数 ?? 旧?.参数),
    同步间隔分钟: Math.max(0, Math.min(1440, Math.round(Number(输入.同步间隔分钟 ?? 旧?.同步间隔分钟) || 0))),
    创建时间: 旧?.创建时间 ?? Date.now(),
    更新时间: Date.now(),
    最近同步: 旧?.最近同步,
    最近结果: 旧?.最近结果,
    最近错误: 旧?.最近错误,
    密码密文
  }
}

export async function 上传连接器文件(
  id: string,
  输入: import('../../共享/类型').连接器上传输入
): Promise<import('../../共享/类型').连接器动作结果> {
  const 开始 = Date.now()
  try {
    const 项 = 读取连接器(id)
    if (!项) throw new Error('连接器不存在')
    if (项.类型 !== 'WebDAV') throw new Error('只有 WebDAV 连接器支持上传文件')
    if (!项.启用) throw new Error('连接器已停用')
    const 本地路径 = path.resolve(String(输入.本地路径 || ''))
    if (!本地路径 || !fs.existsSync(本地路径) || !fs.statSync(本地路径).isFile()) throw new Error('本地文件不存在')
    const 大小 = fs.statSync(本地路径).size
    if (大小 > 200 * 1024 * 1024) throw new Error('单个上传文件不能超过 200MB')
    const 远程原文 = String(输入.远程路径 || path.basename(本地路径)).trim()
    if (!远程原文) throw new Error('远程路径不能为空')
    const 远程 = new URL(远程原文.replace(/^\/+/, ''), 项.地址.endsWith('/') ? 项.地址 : `${项.地址}/`)
    const 响应 = await 超时请求(远程.toString(), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(大小),
        ...认证头(项)
      },
      body: new Uint8Array(fs.readFileSync(本地路径))
    }, 120000)
    const 文本 = await 响应.text().catch(() => '')
    if (![200, 201, 204].includes(响应.status)) {
      throw new Error(`WebDAV 上传返回 HTTP ${响应.status} ${响应.statusText}${文本 ? `：${文本.slice(0, 200)}` : ''}`)
    }
    return { ok: true, message: `已上传 ${path.basename(本地路径)}（${(大小 / 1024).toFixed(1)} KB）`, 耗时ms: Date.now() - 开始, 地址: 远程.toString() }
  } catch (错误) {
    return { ok: false, message: `上传失败：${错误 instanceof Error ? 错误.message : String(错误)}`, 耗时ms: Date.now() - 开始 }
  }
}

export async function 创建连接器日历事件(
  id: string,
  输入: import('../../共享/类型').连接器日历事件输入
): Promise<import('../../共享/类型').连接器动作结果> {
  const 开始 = Date.now()
  try {
    const 项 = 读取连接器(id)
    if (!项) throw new Error('连接器不存在')
    if (项.类型 !== 'CalDAV') throw new Error('只有 CalDAV 连接器支持创建日历事件')
    if (!项.启用) throw new Error('连接器已停用')
    const 标题 = String(输入.标题 || '').replace(/[\r\n]+/g, ' ').trim()
    if (!标题) throw new Error('事件标题不能为空')
    const 开始时间 = new Date(String(输入.开始 || ''))
    const 结束时间 = new Date(String(输入.结束 || ''))
    if (Number.isNaN(开始时间.getTime()) || Number.isNaN(结束时间.getTime())) throw new Error('开始/结束时间格式不正确，请用 ISO 时间')
    if (结束时间.getTime() <= 开始时间.getTime()) throw new Error('结束时间必须晚于开始时间')
    const 格式化 = (值: Date) => 值.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
    const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}@shenshi.local`
    const 转义 = (值: string) => String(值 || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ShenShi//CalDAV//CN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${格式化(new Date())}`,
      `DTSTART:${格式化(开始时间)}`,
      `DTEND:${格式化(结束时间)}`,
      `SUMMARY:${转义(标题)}`,
      输入.地点 ? `LOCATION:${转义(String(输入.地点))}` : '',
      输入.说明 ? `DESCRIPTION:${转义(String(输入.说明))}` : '',
      'END:VEVENT',
      'END:VCALENDAR',
      ''
    ].filter(Boolean).join('\r\n')
    const 地址 = new URL(`${uid}.ics`, 项.地址.endsWith('/') ? 项.地址 : `${项.地址}/`)
    const 响应 = await 超时请求(地址.toString(), {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'If-None-Match': '*',
        ...认证头(项)
      },
      body: ics
    })
    const 文本 = await 响应.text().catch(() => '')
    if (![200, 201, 204].includes(响应.status)) {
      throw new Error(`CalDAV 创建事件返回 HTTP ${响应.status} ${响应.statusText}${文本 ? `：${文本.slice(0, 200)}` : ''}`)
    }
    return { ok: true, message: `已创建日历事件「${标题}」`, 耗时ms: Date.now() - 开始, 地址: 地址.toString() }
  } catch (错误) {
    return { ok: false, message: `创建事件失败：${错误 instanceof Error ? 错误.message : String(错误)}`, 耗时ms: Date.now() - 开始 }
  }
}

export async function 测试连接器(输入: 连接器写入): Promise<连接器测试结果> {
  const 开始 = Date.now()
  try {
    const 项 = 合并存储连接器(输入)
    if (项.类型 === 'SMTP') {
      const 认证 = await 测试SMTP(项)
      const 结论 = 认证 ? `SMTP 登录与 TLS 连通正常（AUTH ${认证}）；未发送测试邮件` : 'SMTP TLS 连通正常；未提交账号；未发送测试邮件'
      return { ok: true, message: 结论, 耗时ms: Date.now() - 开始, 条目数: 0 }
    }
    const 条目 = await 拉取一次(项, 3)
    const 说明 =
      项.类型 === 'IMAP'
        ? `IMAP 登录正常，取到 ${条目.length} 条最近条目`
        : `连接正常，取到 ${条目.length} 条样例`
    return { ok: true, message: 说明, 耗时ms: Date.now() - 开始, 条目数: 条目.length }
  } catch (错误) {
    return {
      ok: false,
      message: `连接失败：${错误 instanceof Error ? 错误.message : String(错误)}`,
      耗时ms: Date.now() - 开始
    }
  }
}

export async function 同步连接器(id: string, 发布 = false): Promise<连接器同步结果> {
  if (同步中.has(id)) throw new Error('该连接器正在同步，请等本轮结束')
  同步中.add(id)
  try {
  const 库 = 读库()
  const 项 = 库.列表.find((值) => 值.id === id)
  if (!项) throw new Error('连接器不存在')
  if (!项.启用) throw new Error('连接器已停用；先启用再同步')
  const 开始 = Date.now()
  try {
    const 新条目 = 项.类型 === 'SMTP'
      ? []
      : await 拉取一次(项, 最大条目)
    const 条目库 = 读条目库()
    const 旧 = 条目库.条目[id] ?? []
    // 新增按“新条目 id 与旧 id 集合求差”计算：缓存已满时长度差恒为 0，求差不受截断影响
    const 旧id集 = new Set(旧.map((条) => 条.id))
    const 新增条数 = 新条目.filter((条) => !旧id集.has(条.id)).length
    const 合并 = [...新条目, ...旧]
    const 去重: 连接器条目[] = []
    const 见过 = new Set<string>()
    for (const 条 of 合并) {
      if (见过.has(条.id)) continue
      见过.add(条.id)
      去重.push(条)
    }
    const 保留 = 去重.slice(0, 最大条目)
    // 拉取期间用户可能保存过其他连接器；写回前重读磁盘，以磁盘为基底只覆盖本次同步的条目
    const 当前条目库 = 读条目库()
    当前条目库.条目[id] = 保留
    写JSON(条目文件(), 当前条目库)
    项.最近同步 = Date.now()
    项.最近结果 = 项.类型 === 'SMTP'
      ? 'SMTP 连通正常；该类型不产生条目'
      : `同步成功，新增 ${新增条数} 条，缓存 ${保留.length} 条`
    项.最近错误 = undefined
    项.更新时间 = Date.now()
    const 当前库 = 读库()
    const 同步位置 = 当前库.列表.findIndex((值) => 值.id === id)
    if (同步位置 >= 0) 当前库.列表[同步位置] = 项
    写JSON(配置文件(), { 版本: 1, 列表: 当前库.列表 })
    const 结果: 连接器同步结果 = {
      ok: true,
      message: 项.最近结果,
      新增: 新增条数,
      总数: 保留.length,
      条目: 保留.slice(0, 20)
    }
    if (发布) 广播全部(频道.连接器更新, { id, ok: true, message: 结果.message })
    return 结果
  } catch (错误) {
    项.最近错误 = 错误 instanceof Error ? 错误.message : String(错误)
    项.最近结果 = `同步失败（${Math.round((Date.now() - 开始) / 1000)} 秒）`
    // 失败不推进 更新时间：重试判定按 更新时间 间隔，失败也推进会让重试形同虚设
    // 失败路径同样以磁盘为基底合并，避免覆盖同步期间用户保存的其他连接器
    const 当前库 = 读库()
    const 同步位置 = 当前库.列表.findIndex((值) => 值.id === id)
    if (同步位置 >= 0) 当前库.列表[同步位置] = 项
    写JSON(配置文件(), { 版本: 1, 列表: 当前库.列表 })
    const 结果: 连接器同步结果 = {
      ok: false,
      message: `同步失败：${项.最近错误}`,
      新增: 0,
      总数: (读条目库().条目[id] ?? []).length,
      条目: []
    }
    if (发布) 广播全部(频道.连接器更新, { id, ok: false, message: 结果.message })
    return 结果
  }
  } finally {
    同步中.delete(id)
  }
}

/** 应用运行期间按「同步间隔分钟」拉取；0 表示只手动同步 */
export function 启动连接器调度(检查间隔ms = 60000): void {
  if (调度计时) return
  const 一轮 = async () => {
    const 列表 = 列出连接器()
    const 现在 = Date.now()
    for (const 项 of 列表) {
      if (!项.启用 || 项.类型 === 'SMTP' || 项.同步间隔分钟 <= 0) continue
      const 上次尝试 = 项.更新时间 || 项.创建时间 || 0
      if (现在 - 上次尝试 < 项.同步间隔分钟 * 60000) continue
      try {
        await 同步连接器(项.id, true)
      } catch {
        // 单个连接器失败不打断其他连接器；错误已写进最近错误
      }
    }
  }
  调度计时 = setInterval(() => void 一轮(), Math.max(30000, 检查间隔ms))
  调度计时.unref?.()
  setTimeout(() => void 一轮(), 5000).unref?.()
}

export function 停止连接器调度(): void {
  if (!调度计时) return
  clearInterval(调度计时)
  调度计时 = null
}
