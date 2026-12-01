import { randomUUID } from 'node:crypto'
import { 导入技能原文, 导入技能压缩包, 列出技能, 设置技能启用 } from '../技能/技能库'
import { 读取设置, 保存设置 } from '../数据层/设置仓库'
import type {
  外部插件配置,
  外部市场配置,
  外部市场写入,
  市场接入测试结果,
  市场内容类型,
  市场接入协议,
  技能市场条目,
  技能市场结果,
  插件市场条目,
  插件市场结果,
  技能信息
} from '../../共享/类型'

/**
 * 外部市场适配层。
 *
 * 支持三种接入协议：
 * 1. ClawHub：技能市场，安装 zip 技能包。
 * 2. MCP Registry：插件/工具市场，支持远程 streamable HTTP、npm、PyPI、OCI。
 * 3. 标准 JSON：用户自定义索引，可混合提供技能、插件和 MCP 工具。
 *
 * 这里只做只读检索和把结果转换成神识自己的配置；不执行远端代码。
 * 技能下载后走本地技能导入流程，并默认停用；插件只生成配置，默认不启用。
 */

const 请求超时 = 12_000
const 下载超时 = 20_000
const 结果上限 = 24
const 缓存时长 = 3 * 60 * 1000
const 最大响应字节 = 4 * 1024 * 1024
const 最大技能包字节 = 10 * 1024 * 1024
const 最大市场数 = 20

const 默认市场: 外部市场配置[] = [
  {
    id: 'clawhub',
    名称: 'ClawHub',
    协议: 'ClawHub',
    内容类型: '技能',
    地址: 'https://clawhub.ai',
    令牌: '',
    请求头: '',
    备注: '公开技能市场，安装后默认停用',
    创建时间: 0
  },
  {
    id: 'mcp-registry',
    名称: 'MCP Registry',
    协议: 'MCP Registry',
    内容类型: '插件',
    地址: 'https://registry.modelcontextprotocol.io',
    令牌: '',
    请求头: '',
    备注: 'MCP 官方插件目录，添加后默认停用',
    创建时间: 0
  }
]

interface 缓存项 {
  时间: number
  数据: unknown
}

const 缓存 = new Map<string, 缓存项>()

function 读缓存<T>(键: string): T | null {
  const 项 = 缓存.get(键)
  if (!项) return null
  if (Date.now() - 项.时间 > 缓存时长) {
    缓存.delete(键)
    return null
  }
  return 项.数据 as T
}

function 写缓存(键: string, 数据: unknown): void {
  if (缓存.size > 120) {
    const 最旧 = [...缓存.entries()].sort((甲, 乙) => 甲[1].时间 - 乙[1].时间)[0]
    if (最旧) 缓存.delete(最旧[0])
  }
  缓存.set(键, { 时间: Date.now(), 数据 })
}

function 文本(值: unknown): string {
  return typeof 值 === 'string' ? 值.trim() : ''
}

function 数字(值: unknown): number {
  const 数 = Number(值)
  return Number.isFinite(数) && 数 >= 0 ? 数 : 0
}

function 字符串组(值: unknown): string[] {
  if (!Array.isArray(值)) return []
  return 值.map((项) => 文本(项)).filter(Boolean).slice(0, 8)
}

function 清洗名称(值: unknown, 兜底: string): string {
  const 名 = 文本(值).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').slice(0, 40)
  return 名 || 兜底
}

function 清洗ID(值: unknown, 兜底: string): string {
  const 标识 = 文本(值).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)
  return 标识 || 兜底
}

function 是HTTP地址(值: string): boolean {
  try {
    const 地址 = new URL(值.replace(/\{(?:query|q|limit)\}/gi, '1'))
    return 地址.protocol === 'http:' || 地址.protocol === 'https:'
  } catch {
    return false
  }
}

function 规范地址(值: string): string {
  const 地址 = 文本(值).replace(/\/+$/, '')
  if (!地址) throw new Error('接口地址不能为空')
  if (!是HTTP地址(地址)) throw new Error('接口地址必须是 http:// 或 https:// 地址')
  return 地址
}

function 在集合(值: string, 集合: readonly string[]): boolean {
  return 集合.includes(值)
}

function 合法协议(值: unknown): 市场接入协议 {
  return 在集合(String(值 || ''), ['ClawHub', 'MCP Registry', '标准 JSON'])
    ? (String(值) as 市场接入协议)
    : '标准 JSON'
}

function 合法内容类型(值: unknown): 市场内容类型 {
  return 在集合(String(值 || ''), ['技能', '插件', '工具'])
    ? (String(值) as 市场内容类型)
    : '插件'
}

function 解析请求头(原文: string): Record<string, string> {
  const 文本值 = 文本(原文)
  if (!文本值) return {}
  let 值: unknown
  try {
    值 = JSON.parse(文本值)
  } catch {
    throw new Error('自定义请求头必须是合法 JSON 对象')
  }
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) throw new Error('自定义请求头必须是 JSON 对象')
  const 结果: Record<string, string> = {}
  for (const [键, 值项] of Object.entries(值 as Record<string, unknown>)) {
    if (typeof 值项 !== 'string') throw new Error(`请求头「${键}」的值必须是字符串`)
    if (!/^[a-zA-Z0-9!#$%&'*+.^_`|~-]+$/.test(键)) throw new Error(`请求头名称不合法：${键}`)
    if (/[\r\n]/.test(值项)) throw new Error(`请求头「${键}」不能包含换行`)
    结果[键] = 值项
  }
  return 结果
}

function 规范配置(输入: 外部市场写入 | 外部市场配置, 旧?: 外部市场配置): 外部市场配置 {
  const 名称 = 清洗名称(输入.名称, '')
  if (!名称) throw new Error('市场名称不能为空')
  const 协议 = 合法协议(输入.协议)
  let 内容类型 = 合法内容类型(输入.内容类型)
  if (协议 === 'ClawHub') 内容类型 = '技能'
  if (协议 === 'MCP Registry' && 内容类型 === '技能') 内容类型 = '插件'
  const 地址 = 规范地址(String(输入.地址 || ''))
  const 请求头 = String(输入.请求头 || '').trim()
  解析请求头(请求头)
  const id =
    'id' in 输入 && 文本(输入.id)
      ? 清洗ID(输入.id, randomUUID())
      : 旧?.id || `market-${randomUUID()}`
  return {
    id,
    名称,
    协议,
    内容类型,
    地址,
    令牌: String(输入.令牌 || '').trim().slice(0, 2048),
    请求头: 请求头.slice(0, 4000),
    备注: String(输入.备注 || '').trim().slice(0, 200),
    创建时间: 旧?.创建时间 || ('创建时间' in 输入 ? Number(输入.创建时间) || Date.now() : Date.now())
  }
}

function 解析市场列表(原文: string): 外部市场配置[] {
  const 空 = 文本(原文)
  if (!空) return 默认市场.map((项) => ({ ...项 }))
  let 值: unknown
  try {
    值 = JSON.parse(空)
  } catch {
    return 默认市场.map((项) => ({ ...项 }))
  }
  if (!Array.isArray(值)) return 默认市场.map((项) => ({ ...项 }))
  const 结果: 外部市场配置[] = []
  for (const 项 of 值) {
    if (!项 || typeof 项 !== 'object') continue
    try {
      const 配置 = 规范配置(项 as 外部市场写入)
      if (结果.some((已有) => 已有.id === 配置.id)) 配置.id = `market-${randomUUID()}`
      结果.push(配置)
      if (结果.length >= 最大市场数) break
    } catch {
      // 跳过损坏的单项；其余市场仍可正常使用
    }
  }
  return 结果
}

export function 列出外部市场(): 外部市场配置[] {
  return 解析市场列表(读取设置().外部市场配置)
}

function 取市场(市场id: string): 外部市场配置 {
  const id = 文本(市场id)
  if (!id) throw new Error('缺少市场标识')
  const 配置 = 列出外部市场().find((项) => 项.id === id)
  if (!配置) throw new Error('市场不存在；请在标签栏重新添加')
  return 配置
}

export function 保存外部市场(输入: 外部市场写入): 外部市场配置[] {
  const 现有 = 列出外部市场()
  const 旧 = 现有.find((项) => 项.id === 文本(输入.id))
  if (!旧 && 现有.length >= 最大市场数) throw new Error(`最多接入 ${最大市场数} 个外部市场`)
  const 配置 = 规范配置(输入, 旧)
  if (现有.some((项) => 项.id !== 配置.id && 项.名称.toLowerCase() === 配置.名称.toLowerCase())) {
    throw new Error(`市场名称「${配置.名称}」已存在`)
  }
  const 结果 = 旧 ? 现有.map((项) => (项.id === 配置.id ? 配置 : 项)) : [...现有, 配置]
  const 序列化 = JSON.stringify(结果)
  if (序列化.length > 262144) throw new Error('市场配置超过 256KB 上限；请精简请求头或减少市场数量')
  保存设置({ 外部市场配置: 序列化 })
  return 结果
}

export function 删除外部市场(id: string): 外部市场配置[] {
  const 市场id = 文本(id)
  const 结果 = 列出外部市场().filter((项) => 项.id !== 市场id)
  保存设置({ 外部市场配置: JSON.stringify(结果) })
  return 结果
}

function 请求头(配置: 外部市场配置): Record<string, string> {
  const 结果: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'XiaomDesktop/1.0'
  }
  const 自定义 = 解析请求头(配置.请求头)
  for (const [键, 值] of Object.entries(自定义)) {
    const 已有键 = Object.keys(结果).find((项) => 项.toLowerCase() === 键.toLowerCase())
    if (已有键) delete 结果[已有键]
    结果[键] = 值
  }
  if (配置.令牌 && !Object.keys(结果).some((键) => 键.toLowerCase() === 'authorization')) {
    结果.Authorization = `Bearer ${配置.令牌}`
  }
  return 结果
}

/**
 * 边读边计数，超过上限立即取消读取。
 * 只检查 content-length 不够：chunked 响应可以没有长度，先整包读进内存再判断会留下内存炸弹。
 */
async function 读取受限(响应: Response, 上限: number, 超限文案: string): Promise<Buffer> {
  const 声明长度 = Number(响应.headers.get('content-length') || 0)
  if (Number.isFinite(声明长度) && 声明长度 > 上限) throw new Error(超限文案)
  if (!响应.body) {
    const 缓冲 = Buffer.from(await 响应.arrayBuffer())
    if (缓冲.byteLength > 上限) throw new Error(超限文案)
    return 缓冲
  }
  const 读取器 = 响应.body.getReader()
  const 分块: Uint8Array[] = []
  let 总长 = 0
  try {
    while (true) {
      const { done, value } = await 读取器.read()
      if (done) break
      if (!value) continue
      总长 += value.byteLength
      if (总长 > 上限) {
        await 读取器.cancel().catch(() => undefined)
        throw new Error(超限文案)
      }
      分块.push(value)
    }
  } finally {
    读取器.releaseLock()
  }
  return Buffer.concat(分块.map((项) => Buffer.from(项)), 总长)
}

async function 取JSON<T>(地址: string, 配置: 外部市场配置, 超时 = 请求超时): Promise<T> {
  let 响应: Response
  try {
    响应 = await fetch(地址, {
      method: 'GET',
      headers: 请求头(配置),
      signal: AbortSignal.timeout(超时)
    })
  } catch (错误) {
    const 原因 = 错误 instanceof Error && /timeout|abort/i.test(错误.message) ? '请求超时' : '网络不可达'
    throw new Error(`${配置.名称}${原因}，请检查地址、网络或访问令牌`)
  }
  if (!响应.ok) throw new Error(`${配置.名称}返回 HTTP ${响应.status}，请检查地址或访问令牌`)
  const 缓冲 = await 读取受限(响应, 最大响应字节, `${配置.名称}返回内容超过 4MB 上限`)
  try {
    return JSON.parse(缓冲.toString('utf8')) as T
  } catch {
    throw new Error(`${配置.名称}返回的内容不是合法 JSON`)
  }
}

function 请求根(配置: 外部市场配置, 路径: string): URL {
  return new URL(路径, `${配置.地址.replace(/\/+$/, '')}/`)
}

/** 下载技能时只在同源请求中携带鉴权，避免把令牌发给第三方下载站 */
function 下载请求头(配置: 外部市场配置, 地址: string): Record<string, string> {
  const 基础: Record<string, string> = { Accept: 'application/zip,text/markdown,text/plain' }
  try {
    const 市场源 = new URL(配置.地址.replace(/\{(?:query|q|limit)\}/gi, '1'))
    const 下载源 = new URL(地址)
    if (市场源.origin !== 下载源.origin) return 基础
  } catch {
    return 基础
  }
  return { ...请求头(配置), ...基础 }
}

function 缓存键(配置: 外部市场配置, 类型: string, 词: string, 筛选: string): string {
  return `${类型}:${配置.id}:${配置.地址}:${词}:${筛选}`.toLowerCase()
}

function 技能标识合法(值: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(值)
}

// ---------------------------------------------------------------------------
// ClawHub
// ---------------------------------------------------------------------------

function 取ClawHub技能条目(原始: Record<string, unknown>, 配置: 外部市场配置): 技能市场条目 | null {
  const 原生 = (原始.native || {}) as Record<string, unknown>
  const 原生技能 = (原生.skill || {}) as Record<string, unknown>
  const 作者 = 文本(原始.ownerHandle) || 文本(原生.ownerHandle) || 文本((原始.owner as Record<string, unknown>)?.handle)
  const 标识 = 文本(原始.slug) || 文本(原生技能.slug)
  if (!作者 || !标识) return null
  const 显示名 = 文本(原始.displayName) || 文本(原生技能.displayName) || 标识
  const 简介 =
    文本(原始.summary) || 文本(原生技能.summary) || 文本(原生技能.description) || '（作者未填写简介）'
  const 分类 = 字符串组(原始.categories).length ? 字符串组(原始.categories) : 字符串组(原生技能.categories)
  const 标签 = 字符串组(原始.topics).length ? 字符串组(原始.topics) : 字符串组(原生技能.topics)
  const 统计 = (原始.stats || 原生技能.stats || {}) as Record<string, unknown>
  const 版本对象 = (原始.latestVersion || {}) as Record<string, unknown>
  const 版本标签 = (原始.tags || 原生技能.tags || {}) as Record<string, unknown>
  const 版本 =
    文本(版本对象.version) ||
    (/^\d/.test(文本(原始.version)) ? 文本(原始.version) : '') ||
    (typeof 版本标签.latest === 'string' && /^\d/.test(版本标签.latest) ? 版本标签.latest : '') ||
    '最新'
  const 规范地址 = 文本(原始.canonicalUrl) || `/${作者}/skills/${标识}`
  const 头像 =
    文本((原始.owner as Record<string, unknown>)?.image) || 文本((原生.owner as Record<string, unknown>)?.image)
  const 主页 =
    规范地址.startsWith('http://') || 规范地址.startsWith('https://')
      ? 规范地址
      : `${配置.地址.replace(/\/+$/, '')}${规范地址.startsWith('/') ? 规范地址 : `/${规范地址}`}`
  return {
    id: `${作者}/${标识}`,
    名称: 显示名,
    简介,
    作者,
    作者头像: 头像 || undefined,
    分类,
    标签,
    下载量: 数字(原始.downloads ?? 统计.downloads),
    星标: 数字(统计.stars ?? 统计.starsCount),
    版本,
    来源: 'ClawHub',
    来源地址: 主页,
    市场id: 配置.id,
    市场名称: 配置.名称
  }
}

async function 搜索ClawHub(配置: 外部市场配置, 关键词: string, 分类?: string): Promise<技能市场结果> {
  const 词 = String(关键词 || '').trim().slice(0, 80)
  const 类 = String(分类 || '').trim().toLowerCase()
  const 键 = 缓存键(配置, '技能', 词, 类)
  const 已缓存 = 读缓存<技能市场结果>(键)
  if (已缓存) return 已缓存

  let 原始列表: Record<string, unknown>[] = []
  if (词) {
    const 地址 = 请求根(配置, 'api/v1/search')
    地址.searchParams.set('q', 词)
    地址.searchParams.set('limit', String(结果上限))
    const 结果 = await 取JSON<{ results?: unknown[] }>(地址.toString(), 配置)
    原始列表 = Array.isArray(结果.results) ? (结果.results as Record<string, unknown>[]) : []
  } else {
    const 地址 = 请求根(配置, 'api/v1/skills')
    地址.searchParams.set('limit', String(结果上限))
    地址.searchParams.set('sort', 'downloads')
    if (类) 地址.searchParams.set('category', 类)
    const 结果 = await 取JSON<{ items?: unknown[] }>(地址.toString(), 配置)
    原始列表 = Array.isArray(结果.items) ? (结果.items as Record<string, unknown>[]) : []
  }

  const 条目: 技能市场条目[] = []
  const 已用 = new Set<string>()
  for (const 原始 of 原始列表) {
    const 项 = 取ClawHub技能条目(原始, 配置)
    if (!项 || 已用.has(项.id)) continue
    if (类 && !项.分类.some((值) => 值.toLowerCase() === 类)) continue
    已用.add(项.id)
    条目.push(项)
  }

  const 结果: 技能市场结果 = {
    条目,
    总数: 条目.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的技能` : `${配置.名称} 热门技能`
  }
  写缓存(键, 结果)
  return 结果
}

async function 安装ClawHub技能(配置: 外部市场配置, 条目id: string): Promise<技能信息> {
  const 段 = 条目id.split('/').filter(Boolean)
  if (段.length < 2) throw new Error('技能来源标识不合法')
  const 作者值 = 段[0]
  const 标识值 = 段[1]
  if (!技能标识合法(作者值) || !技能标识合法(标识值)) throw new Error('技能来源标识不合法')

  const 已有 = 列出技能().find((项) => 项.file.toLowerCase() === `${标识值}.md`.toLowerCase())
  if (已有) throw new Error(`「${已有.name}」已在技能库中；请先卸载或删除后再安装`)

  const 地址 = 请求根(配置, 'api/v1/download')
  地址.searchParams.set('slug', 标识值)
  地址.searchParams.set('owner', 作者值)
  let 响应: Response
  try {
    响应 = await fetch(地址.toString(), {
      method: 'GET',
      headers: 下载请求头(配置, 地址.toString()),
      signal: AbortSignal.timeout(下载超时)
    })
  } catch (错误) {
    const 原因 = 错误 instanceof Error && /timeout|abort/i.test(错误.message) ? '请求超时' : '网络不可达'
    throw new Error(`下载技能${原因}，请检查网络后重试`)
  }
  if (!响应.ok) throw new Error(`下载技能失败（HTTP ${响应.status}）`)
  const 缓冲 = await 读取受限(响应, 最大技能包字节, '技能包超过 10MB 上限')
  if (缓冲.byteLength === 0) throw new Error('技能包为空')
  if (缓冲[0] !== 0x50 || 缓冲[1] !== 0x4b) throw new Error('下载内容不是 zip 技能包')

  const 详情 = await 导入技能压缩包(`${标识值}.zip`, 缓冲)
  return 设置技能启用(详情.file, false)
}

// ---------------------------------------------------------------------------
// MCP Registry
// ---------------------------------------------------------------------------

interface 插件候选 {
  条目: 插件市场条目
  排序: number
}

function 参数值组(值: unknown): string[] {
  if (!Array.isArray(值)) return []
  const 结果: string[] = []
  for (const 项 of 值) {
    if (!项 || typeof 项 !== 'object') continue
    const 值文本 = 文本((项 as Record<string, unknown>).value)
    if (值文本) 结果.push(值文本)
  }
  return 结果
}

function 包类型说明(类型: string): string {
  if (类型 === 'npm') return 'Node 包'
  if (类型 === 'pypi') return 'Python 包'
  if (类型 === 'oci') return 'Docker 镜像'
  if (类型 === 'nuget') return '.NET 包'
  return 类型 || '未知'
}

function 生成MCP插件条目(
  原始: Record<string, unknown>,
  序号: number,
  已用名称: Set<string>,
  配置: 外部市场配置
): 插件候选 | null {
  const 元 = (原始._meta || {}) as Record<string, unknown>
  const 官方 = (元['io.modelcontextprotocol.registry/official'] || {}) as Record<string, unknown>
  if (官方.isLatest === false) return null
  if (文本(官方.status) && 文本(官方.status) !== 'active') return null

  const 服务 = (原始.server || {}) as Record<string, unknown>
  const 注册名 = 文本(服务.name)
  if (!注册名) return null

  const 远程组 = Array.isArray(服务.remotes) ? (服务.remotes as Record<string, unknown>[]) : []
  const 包组 = Array.isArray(服务.packages) ? (服务.packages as Record<string, unknown>[]) : []

  let 名称 = 清洗名称(服务.title || 注册名.split('/').pop(), 'MCP 插件')
  const 基础名称 = 名称
  let 后缀 = 2
  while (已用名称.has(名称.toLowerCase())) {
    名称 = 清洗名称(`${基础名称.slice(0, 36)} ${后缀}`, 基础名称)
    后缀 += 1
  }
  已用名称.add(名称.toLowerCase())

  const 简介 = 文本(服务.description) || '（作者未填写简介）'
  const 版本 = 文本(服务.version) || '最新'
  const 仓库 = 文本((服务.repository as Record<string, unknown>)?.url)
  const 官网 = 文本(服务.websiteUrl)
  const 根 = 配置.地址.replace(/\/+$/, '')
  const 来源页面 =
    仓库 ||
    官网 ||
    `${根}/v0.1/servers/${encodeURIComponent(注册名)}/versions/${encodeURIComponent(版本)}`

  let 传输: 'stdio' | 'http' = 'stdio'
  let 包类型 = '未知'
  let 插件配置: 外部插件配置 | null = null
  let 可添加 = true
  let 不可添加原因 = ''
  let 环境变量: string[] = []

  const 可用远程 = 远程组.find((项) => ['streamable-http', 'sse', 'http'].includes(文本(项.type).toLowerCase()) && 文本(项.url))
  const 远程头: Record<string, string> = {}
  if (可用远程 && Array.isArray(可用远程.headers)) {
    for (const 项 of 可用远程.headers as Record<string, unknown>[]) {
      const 名 = 文本(项.name)
      if (名) 远程头[名] = 文本(项.value)
    }
  }
  if (可用远程) {
    传输 = 'http'
    包类型 = 'remote'
    插件配置 = {
      名称,
      传输: 'http',
      命令: '',
      参数: [],
      地址: 文本(可用远程.url),
      环境变量: {},
      请求头: Object.keys(远程头).length > 0 ? 远程头 : undefined,
      启用: false
    }
  }

  if (!插件配置 && 包组.length > 0) {
    可添加 = true
    不可添加原因 = ''
    传输 = 'stdio'
    const 包 = 包组[0]
    const 类型 = 文本(包.registryType).toLowerCase()
    const 标识 = 文本(包.identifier)
    const 包传输 = (包.transport || {}) as Record<string, unknown>
    const 包传输类型 = 文本(包传输.type)
    const 包地址 = 文本(包传输.url)
    包类型 = 类型 || '未知'

    if (类型 === 'npm' && 标识) {
      const 运行参数 = 参数值组(包.runtimeArguments)
      const 包参数 = 参数值组(包.packageArguments)
      const 参数 = 运行参数.length ? [...运行参数] : ['-y']
      参数.push(标识, ...包参数)
      插件配置 = { 名称, 传输: 'stdio', 命令: 'npx', 参数, 地址: '', 环境变量: {}, 启用: false }
    } else if (类型 === 'pypi' && 标识) {
      插件配置 = {
        名称,
        传输: 'stdio',
        命令: 'uvx',
        参数: [标识, ...参数值组(包.packageArguments)],
        地址: '',
        环境变量: {},
        启用: false
      }
    } else if (类型 === 'oci' && 标识) {
      const 运行参数 = 参数值组(包.runtimeArguments)
      const 参数 = 运行参数.length ? [...运行参数] : ['run', '--rm', '-i']
      if (!参数.includes('-i')) 参数.push('-i')
      参数.push(标识, ...参数值组(包.packageArguments))
      插件配置 = { 名称, 传输: 'stdio', 命令: 'docker', 参数, 地址: '', 环境变量: {}, 启用: false }
    } else if (类型 === 'nuget' && 标识) {
      插件配置 = {
        名称,
        传输: 'stdio',
        命令: 'dnx',
        参数: [标识, ...参数值组(包.packageArguments)],
        地址: '',
        环境变量: {},
        启用: false
      }
    } else if (['streamable-http', 'sse', 'http'].includes(包传输类型) && 包地址) {
      传输 = 'http'
      插件配置 = { 名称, 传输: 'http', 命令: '', 参数: [], 地址: 包地址, 环境变量: {}, 启用: false }
    } else {
      可添加 = false
      不可添加原因 = `暂不支持 ${包类型说明(类型)}，请查看来源仓库手动配置`
    }

    if (插件配置) {
      const 环境组 = Array.isArray(包.environmentVariables)
        ? (包.environmentVariables as Record<string, unknown>[])
        : []
      环境变量 = 环境组.map((项) => 文本(项.name)).filter(Boolean)
      const 初始环境: Record<string, string> = {}
      for (const 名 of 环境变量) 初始环境[名] = ''
      插件配置.环境变量 = 初始环境
    }
  }

  if (!插件配置 && !可用远程) {
    const 其它远程 = 远程组.find((项) => 文本(项.url))
    if (其它远程) {
      传输 = 'http'
      包类型 = 'remote'
      插件配置 = {
        名称,
        传输: 'http',
        命令: '',
        参数: [],
        地址: 文本(其它远程.url),
        环境变量: {},
        启用: false
      }
      可添加 = false
      不可添加原因 = `该服务使用 ${文本(其它远程.type) || '非标准'} 传输，当前外部插件通道仅支持 streamable HTTP`
    }
  }

  if (!插件配置 && !不可添加原因) {
    可添加 = false
    不可添加原因 = '该条目没有可用的远程地址或受支持的安装包'
  }

  if (插件配置 && 传输 === 'http') {
    // 请求头已写入插件配置，不再拦截
  }

  const 条目: 插件市场条目 = {
    id: `${注册名}@${版本}`,
    名称,
    简介,
    作者: 注册名.split('/')[0] || 'MCP Registry',
    版本,
    包类型,
    传输,
    仓库: 仓库 || undefined,
    官网: 官网 || undefined,
    来源: 配置.名称,
    来源地址: 来源页面,
    市场id: 配置.id,
    市场名称: 配置.名称,
    内容类型: 配置.内容类型,
    配置:
      插件配置 || {
        名称,
        传输: 'stdio',
        命令: '',
        参数: [],
        地址: '',
        环境变量: {},
        启用: false
      },
    可添加,
    不可添加原因: 不可添加原因 || undefined,
    环境变量
  }
  return { 条目, 排序: 序号 }
}

async function 搜索MCPRegistry(配置: 外部市场配置, 关键词: string, 筛选?: string): Promise<插件市场结果> {
  const 词 = String(关键词 || '').trim().slice(0, 80)
  const 筛 = String(筛选 || '全部').trim()
  const 键 = 缓存键(配置, '插件', 词, 筛)
  const 已缓存 = 读缓存<插件市场结果>(键)
  if (已缓存) return 已缓存

  const 多页 = !词 && 筛 !== '全部'
  const 原始列表: Record<string, unknown>[] = []
  let 游标 = ''
  const 页数 = 多页 ? 2 : 1
  for (let 页 = 0; 页 < 页数; 页 += 1) {
    const 地址 = 请求根(配置, 'v0.1/servers')
    if (词) 地址.searchParams.set('search', 词)
    地址.searchParams.set('limit', String(多页 ? 100 : 结果上限))
    if (游标) 地址.searchParams.set('cursor', 游标)
    const 结果 = await 取JSON<{ servers?: unknown[]; metadata?: { nextCursor?: unknown } }>(
      地址.toString(),
      配置
    )
    const 本页 = Array.isArray(结果.servers) ? (结果.servers as Record<string, unknown>[]) : []
    原始列表.push(...本页)
    游标 = 文本(结果.metadata?.nextCursor)
    if (!游标) break
  }

  const 已用名称 = new Set<string>()
  const 已用ID = new Set<string>()
  const 候选: 插件候选[] = []
  for (let 序 = 0; 序 < 原始列表.length; 序 += 1) {
    const 项 = 生成MCP插件条目(原始列表[序], 序, 已用名称, 配置)
    if (!项 || 已用ID.has(项.条目.id)) continue
    已用ID.add(项.条目.id)
    候选.push(项)
  }

  const 筛选后 = 候选
    .filter(({ 条目 }) => {
      if (筛 === '远程') return 条目.传输 === 'http'
      if (筛 === 'npm') return 条目.包类型 === 'npm'
      if (筛 === 'Python') return 条目.包类型 === 'pypi'
      if (筛 === 'Docker') return 条目.包类型 === 'oci'
      if (筛 === '可添加') return 条目.可添加
      return true
    })
    .sort((甲, 乙) => 甲.排序 - 乙.排序)
    .map(({ 条目 }) => 条目)

  const 市场结果: 插件市场结果 = {
    条目: 筛选后,
    总数: 筛选后.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的插件` : `${配置.名称} 最新插件`
  }
  写缓存(键, 市场结果)
  return 市场结果
}

// ---------------------------------------------------------------------------
// 标准 JSON
// ---------------------------------------------------------------------------

function 标准JSON地址(配置: 外部市场配置, 关键词: string): string {
  const 词 = 关键词.trim()
  return 配置.地址
    .replace(/\{(?:query|q)\}/gi, encodeURIComponent(词))
    .replace(/\{limit\}/gi, String(结果上限))
}

function 取数组(原始: unknown): Record<string, unknown>[] {
  if (Array.isArray(原始)) {
    return 原始.filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
  }
  if (!原始 || typeof 原始 !== 'object') return []
  const 对象 = 原始 as Record<string, unknown>
  for (const 键 of ['items', 'skills', 'plugins', 'tools', 'data']) {
    const 值 = 对象[键]
    if (Array.isArray(值)) {
      return 值.filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
    }
  }
  return []
}

function 取频率(原始: Record<string, unknown>, 词: string, 类: string, 服务端已筛 = false): boolean {
  if (类) {
    const 分类 = [
      ...字符串组(原始.categories),
      ...字符串组(原始.category),
      ...字符串组(原始.tags),
      ...字符串组(原始.topics)
    ]
    if (!分类.some((值) => 值.toLowerCase() === 类.toLowerCase())) return false
  }
  if (!词 || 服务端已筛) return true
  const 拼 = [
    文本(原始.name),
    文本(原始.title),
    文本(原始.displayName),
    文本(原始.description),
    文本(原始.summary),
    ...字符串组(原始.tags),
    ...字符串组(原始.topics),
    ...字符串组(原始.categories)
  ]
    .join(' ')
    .toLowerCase()
  return 拼.includes(词.toLowerCase())
}

function 标准技能标识(原始: Record<string, unknown>, 序号: number): string {
  const 标识 = 文本(原始.id) || 文本(原始.slug)
  if (标识) return 标识
  return `${序号}-${清洗名称(原始.name || 原始.title || 原始.displayName, `技能 ${序号 + 1}`)}`
}

function 标准技能条目(配置: 外部市场配置, 原始: Record<string, unknown>, 序号: number): 技能市场条目 | null {
  const 类型 = 文本(原始.type) || 文本(原始.kind)
  if (类型 && !/^(skill|技能)$/i.test(类型)) return null
  const 名称 = 清洗名称(原始.name || 原始.title || 原始.displayName, `技能 ${序号 + 1}`)
  const id = 标准技能标识(原始, 序号)
  const 作者 = 文本(原始.author) || 文本(原始.owner) || 配置.名称
  const 简介 = 文本(原始.description) || 文本(原始.summary) || '（作者未填写简介）'
  const 分类 = [...字符串组(原始.categories), ...字符串组(原始.category)]
  const 标签 = [...字符串组(原始.tags), ...字符串组(原始.topics)]
  const 版本 = 文本(原始.version) || '最新'
  const 官网 = 文本(原始.homepage) || 文本(原始.url) || 文本(原始.repository) || 配置.地址
  return {
    id,
    名称,
    简介,
    作者,
    分类: [...new Set(分类)].slice(0, 8),
    标签: [...new Set(标签)].slice(0, 8),
    下载量: 数字(原始.downloads),
    星标: 数字(原始.stars),
    版本,
    来源: 配置.名称,
    来源地址: 官网,
    市场id: 配置.id,
    市场名称: 配置.名称
  }
}

interface 标准插件结果 {
  配置: 外部插件配置 | null
  可添加: boolean
  不可添加原因: string
  包类型: string
  传输: 'stdio' | 'http'
  环境变量: string[]
}

function 读取环境变量(值: unknown): Record<string, string> {
  if (Array.isArray(值)) {
    const 结果: Record<string, string> = {}
    for (const 项 of 值) {
      if (typeof 项 === 'string' && 项.trim()) 结果[项.trim()] = ''
      else if (项 && typeof 项 === 'object') {
        const 名 = 文本((项 as Record<string, unknown>).name)
        const 内容 = 文本((项 as Record<string, unknown>).value)
        if (名) 结果[名] = 内容
      }
    }
    return 结果
  }
  if (值 && typeof 值 === 'object') {
    const 结果: Record<string, string> = {}
    for (const [键, 内容] of Object.entries(值 as Record<string, unknown>)) {
      if (键.trim()) 结果[键.trim()] = typeof 内容 === 'string' ? 内容 : String(内容 ?? '')
    }
    return 结果
  }
  return {}
}

function 读取参数(值: unknown): string[] {
  if (Array.isArray(值)) return 值.map((项) => String(项 ?? '').trim()).filter(Boolean)
  const 文本值 = 文本(值)
  if (!文本值) return []
  return 文本值
    .split(/\r?\n/)
    .map((项) => 项.trim())
    .filter(Boolean)
}

function 生成标准插件(名称: string, 原始: Record<string, unknown>): 标准插件结果 {
  const 原始配置 = (原始.config || 原始.mcp || {}) as Record<string, unknown>
  const 配置源 = 原始配置 && typeof 原始配置 === 'object' ? 原始配置 : {}
  const 明确传输 = 文本(配置源.transport || 配置源.传输 || 原始.transport).toLowerCase()
  // 顶层 url 多数市场用来表示官网/仓库；只有显式 transport=http 时才把它当作 MCP 端点。
  const 远程 =
    文本(配置源.url) ||
    文本(配置源.地址) ||
    文本(原始.remoteUrl) ||
    (明确传输 === 'http' ? 文本(原始.url) : '')
  const 命令 = 文本(配置源.command) || 文本(配置源.命令) || 文本(原始.command)
  const 参数 = 读取参数(配置源.args || 配置源.参数 || 原始.args || 原始.参数)
  const 环境 = 读取环境变量(
    配置源.environmentVariables || 配置源.env || 配置源.环境变量 || 原始.environmentVariables || 原始.env
  )
  const 环境变量 = Object.keys(环境)
  const 头部 = 配置源.headers || 原始.headers
  const 请求头: Record<string, string> = {}
  if (Array.isArray(头部)) {
    for (const 项 of 头部 as Record<string, unknown>[]) {
      const 名 = 文本(项.name)
      if (名) 请求头[名] = 文本(项.value)
    }
  } else if (头部 && typeof 头部 === 'object') {
    for (const [键, 值] of Object.entries(头部 as Record<string, unknown>)) {
      if (typeof 值 === 'string') 请求头[键] = 值
    }
  }
  const npm = 文本(原始.npmPackage || 原始.npm)
  const pypi = 文本(原始.pypiPackage || 原始.pypi)
  const oci = 文本(原始.ociImage || 原始.oci || 原始.image)
  let 传输: 'stdio' | 'http' = 'stdio'
  let 包类型 = 文本(原始.type) || 'tool'
  let 可添加 = true
  let 不可添加原因 = ''
  let 最终命令 = 命令
  let 最终参数 = 参数
  let 地址 = 远程

  if (明确传输 === 'sse') {
    传输 = 'http'
    包类型 = 'remote'
  }

  if (远程 || 明确传输 === 'http' || 明确传输 === 'sse' || 明确传输 === 'streamable-http') {
    传输 = 'http'
    包类型 = 原始.type === 'plugin' || 原始.type === '插件' ? 'remote' : '工具'
    最终命令 = ''
    最终参数 = []
  } else if (命令) {
    传输 = 'stdio'
    包类型 = 包类型 === 'tool' ? '工具' : 包类型
  } else if (npm) {
    传输 = 'stdio'
    包类型 = 'npm'
    最终命令 = 'npx'
    最终参数 = ['-y', npm, ...参数]
  } else if (pypi) {
    传输 = 'stdio'
    包类型 = 'pypi'
    最终命令 = 'uvx'
    最终参数 = [pypi, ...参数]
  } else if (oci) {
    传输 = 'stdio'
    包类型 = 'oci'
    最终命令 = 'docker'
    最终参数 = ['run', '--rm', '-i', oci, ...参数]
  } else {
    可添加 = false
    不可添加原因 = '标准 JSON 条目没有给出远程地址、启动命令或包名'
  }

  if (传输 === 'http' && !地址) {
    可添加 = false
    不可添加原因 = '远程服务缺少地址'
  }
  if (传输 === 'stdio' && !最终命令) {
    可添加 = false
    不可添加原因 = '本机服务缺少启动命令'
  }

  return {
    配置: 可添加
      ? {
          名称,
          传输,
          命令: 最终命令,
          参数: 最终参数,
          地址,
          环境变量: 环境,
          请求头: Object.keys(请求头).length > 0 ? 请求头 : undefined,
          启用: false
        }
      : null,
    可添加,
    不可添加原因,
    包类型,
    传输,
    环境变量
  }
}

function 标准插件条目(
  配置: 外部市场配置,
  原始: Record<string, unknown>,
  序号: number,
  已用名称: Set<string>
): 插件市场条目 | null {
  const 类型 = 文本(原始.type) || 文本(原始.kind)
  if (/^(skill|技能)$/i.test(类型)) return null
  let 名称 = 清洗名称(原始.name || 原始.title || 原始.displayName, `MCP 工具 ${序号 + 1}`)
  const 基名 = 名称
  let 后缀 = 2
  while (已用名称.has(名称.toLowerCase())) {
    名称 = 清洗名称(`${基名.slice(0, 36)} ${后缀}`, 基名)
    后缀 += 1
  }
  已用名称.add(名称.toLowerCase())
  const 生成 = 生成标准插件(名称, 原始)
  return {
    id: 文本(原始.id) || `${序号}-${名称}`,
    名称,
    简介: 文本(原始.description) || 文本(原始.summary) || '（作者未填写简介）',
    作者: 文本(原始.author) || 文本(原始.owner) || 配置.名称,
    版本: 文本(原始.version) || '最新',
    包类型: 生成.包类型,
    传输: 生成.传输,
    仓库: 文本(原始.repository) || undefined,
    官网: 文本(原始.homepage) || 文本(原始.url) || undefined,
    来源: 配置.名称,
    来源地址: 文本(原始.homepage) || 文本(原始.repository) || 配置.地址,
    市场id: 配置.id,
    市场名称: 配置.名称,
    内容类型: 配置.内容类型,
    配置:
      生成.配置 || {
        名称,
        传输: 生成.传输,
        命令: '',
        参数: [],
        地址: '',
        环境变量: {},
        启用: false
      },
    可添加: 生成.可添加,
    不可添加原因: 生成.不可添加原因 || undefined,
    环境变量: 生成.环境变量
  }
}

async function 搜索标准JSON(配置: 外部市场配置, 关键词: string, 筛选: string): Promise<技能市场结果 | 插件市场结果> {
  const 词 = 关键词.trim().slice(0, 80)
  const 类 = 筛选.trim()
  const 键 = 缓存键(配置, 配置.内容类型, 词, 类)
  const 已缓存 = 读缓存<技能市场结果 | 插件市场结果>(键)
  if (已缓存) return 已缓存

  const 地址 = 标准JSON地址(配置, 词)
  const 服务端已筛 = Boolean(词) && /\{(?:query|q)\}/i.test(配置.地址)
  const 原始 = await 取JSON<unknown>(地址, 配置)
  const 项组 = 取数组(原始)

  if (配置.内容类型 === '技能') {
    const 条目: 技能市场条目[] = []
    const 已用 = new Set<string>()
    for (let 序 = 0; 序 < 项组.length; 序 += 1) {
      const 原始项 = 项组[序]
      if (!取频率(原始项, 词, 类, 服务端已筛)) continue
      const 项 = 标准技能条目(配置, 原始项, 序)
      if (!项 || 已用.has(项.id)) continue
      已用.add(项.id)
      条目.push(项)
    }
    const 结果: 技能市场结果 = {
      条目,
      总数: 条目.length,
      说明: 词 ? `${配置.名称} 中与「${词}」相关的技能` : `${配置.名称} 技能`
    }
    写缓存(键, 结果)
    return 结果
  }

  const 已用名称 = new Set<string>()
  const 已用ID = new Set<string>()
  const 条目: 插件市场条目[] = []
  for (let 序 = 0; 序 < 项组.length; 序 += 1) {
    const 原始项 = 项组[序]
    if (!取频率(原始项, 词, '', 服务端已筛)) continue
    const 项 = 标准插件条目(配置, 原始项, 序, 已用名称)
    if (!项 || 已用ID.has(项.id)) continue
    if (类 === '远程' && 项.传输 !== 'http') continue
    if (类 === 'npm' && 项.包类型 !== 'npm') continue
    if (类 === 'Python' && 项.包类型 !== 'pypi') continue
    if (类 === 'Docker' && 项.包类型 !== 'oci') continue
    if (类 === '可添加' && !项.可添加) continue
    已用ID.add(项.id)
    条目.push(项)
  }
  const 结果: 插件市场结果 = {
    条目,
    总数: 条目.length,
    说明: 词 ? `${配置.名称} 中与「${词}」相关的${配置.内容类型}` : `${配置.名称} ${配置.内容类型}`
  }
  写缓存(键, 结果)
  return 结果
}

// ---------------------------------------------------------------------------
// 对外接口：搜索、安装、市场 CRUD 与连接测试
// ---------------------------------------------------------------------------

async function 搜索技能(配置: 外部市场配置, 关键词: string, 分类?: string): Promise<技能市场结果> {
  if (配置.协议 === 'ClawHub') return 搜索ClawHub(配置, 关键词, 分类)
  if (配置.协议 === '标准 JSON') return (await 搜索标准JSON(配置, 关键词, 分类 || '')) as 技能市场结果
  throw new Error(`${配置.名称} 不是技能市场，无法搜索技能`)
}

async function 搜索插件(配置: 外部市场配置, 关键词: string, 筛选?: string): Promise<插件市场结果> {
  if (配置.协议 === 'MCP Registry') return 搜索MCPRegistry(配置, 关键词, 筛选)
  if (配置.协议 === '标准 JSON') return (await 搜索标准JSON(配置, 关键词, 筛选 || '全部')) as 插件市场结果
  throw new Error(`${配置.名称} 不是插件或工具市场`)
}

export async function 搜索技能市场(
  市场id: string,
  关键词: string,
  分类?: string
): Promise<技能市场结果> {
  return 搜索技能(取市场(市场id), 关键词, 分类)
}

export async function 安装市场技能(市场id: string, 条目id: string): Promise<技能信息> {
  const 配置 = 取市场(市场id)
  if (配置.内容类型 !== '技能') throw new Error(`${配置.名称} 不是技能市场`)
  if (配置.协议 === 'ClawHub') return 安装ClawHub技能(配置, 条目id)
  if (配置.协议 !== '标准 JSON') throw new Error(`${配置.名称} 暂不支持技能安装`)

  const 原始 = await 取JSON<unknown>(标准JSON地址(配置, ''), 配置)
  const 项组 = 取数组(原始)
  const 目标 = 项组.find((项, 序) => 标准技能标识(项, 序) === 条目id)
  if (!目标) throw new Error('市场条目不存在，可能已被移除')
  const 名称 = 清洗名称(目标.name || 目标.title || 目标.displayName, '外部技能')
  const 下载地址 = 文本(目标.downloadUrl) || 文本(目标.download)
  const 原文 = 文本(目标.content) || 文本(目标.skill)
  const 建议文件 = `${清洗ID(名称, `market-skill-${Date.now()}`)}.md`

  const 已有 = 列出技能().find(
    (项) => 项.file.toLowerCase() === 建议文件.toLowerCase() || 项.name.trim().toLowerCase() === 名称.toLowerCase()
  )
  if (已有) throw new Error(`「${已有.name}」已在技能库中；请先卸载或删除后再安装`)

  if (原文) {
    const 详情 = 导入技能原文(原文, 建议文件)
    return 设置技能启用(详情.file, false)
  }
  if (!下载地址) throw new Error('该技能条目没有 content 或 downloadUrl，无法安装')

  let 完整地址: string
  try {
    完整地址 = new URL(下载地址, 配置.地址.replace(/\{(?:query|q|limit)\}/gi, '')).toString()
  } catch {
    throw new Error('技能下载地址不合法')
  }
  if (!是HTTP地址(完整地址)) throw new Error('技能下载地址必须是 http:// 或 https://')
  let 响应: Response
  try {
    响应 = await fetch(完整地址, {
      method: 'GET',
      headers: 下载请求头(配置, 完整地址),
      signal: AbortSignal.timeout(下载超时)
    })
  } catch (错误) {
    const 原因 = 错误 instanceof Error && /timeout|abort/i.test(错误.message) ? '请求超时' : '网络不可达'
    throw new Error(`下载技能${原因}，请检查网络后重试`)
  }
  if (!响应.ok) throw new Error(`下载技能失败（HTTP ${响应.status}）`)
  const 缓冲 = await 读取受限(响应, 最大技能包字节, '技能包超过 10MB 上限')
  if (缓冲.byteLength === 0) throw new Error('技能内容为空')
  if (缓冲[0] === 0x50 && 缓冲[1] === 0x4b) {
    const 详情 = await 导入技能压缩包(`${清洗ID(名称, 'market-skill')}.zip`, 缓冲)
    return 设置技能启用(详情.file, false)
  }
  const 详情 = 导入技能原文(缓冲.toString('utf8'), 建议文件)
  return 设置技能启用(详情.file, false)
}

export async function 搜索插件市场(
  市场id: string,
  关键词: string,
  筛选?: string
): Promise<插件市场结果> {
  return 搜索插件(取市场(市场id), 关键词, 筛选)
}

export async function 测试外部市场(输入: 外部市场写入): Promise<市场接入测试结果> {
  try {
    const 配置 = 规范配置({ ...输入, id: 输入.id || 'test-market' })
    if (配置.内容类型 === '技能') {
      const 结果 = await 搜索技能(配置, '', '')
      return { ok: true, 说明: `连接成功，当前返回 ${结果.总数} 条技能`, 条数: 结果.总数 }
    }
    const 结果 = await 搜索插件(配置, '', '全部')
    return { ok: true, 说明: `连接成功，当前返回 ${结果.总数} 条${配置.内容类型}`, 条数: 结果.总数 }
  } catch (错误) {
    return { ok: false, 说明: 错误 instanceof Error ? 错误.message : String(错误), 条数: 0 }
  }
}
