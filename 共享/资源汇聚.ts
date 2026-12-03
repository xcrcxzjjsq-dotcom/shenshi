import { createHash } from 'node:crypto'
import { 校验外联地址, 剥离跨域敏感头 } from './资源安全'
import type {
  爬取规则配置,
  汇聚资源条目,
  汇聚资源类型,
  外部插件配置,
  资源采集协议,
  资源站点信息,
  资源版本信息
} from './类型'

const 默认超时 = 12_000
const 默认页数上限 = 100
const 响应字节上限 = 8 * 1024 * 1024

export const 默认爬取规则: 爬取规则配置 = {
  条目选择器: '',
  名称选择器: '',
  简介选择器: '',
  作者选择器: '',
  版本选择器: '',
  类型选择器: '',
  分类选择器: '',
  下载选择器: '',
  链接选择器: '',
  下一页选择器: ''
}

export interface 资源标准化上下文 {
  站点id: string
  站点名称: string
  来源地址: string
  默认类型?: 汇聚资源类型
}

export interface 站点采集结果 {
  站点: 资源站点信息
  资源: 汇聚资源条目[]
  分页数: number
  告警们: string[]
}

export interface 资源采集选项 {
  fetch实现?: typeof fetch
  令牌?: string
  请求头?: Record<string, string>
  规则?: Partial<爬取规则配置>
  最大页数?: number
  超时毫秒?: number
  信号?: AbortSignal
  /** 限定入库类型；不填则接受站点返回的全部资源 */
  限定类型们?: 汇聚资源类型[]
  进度?: (阶段: string, 网址: string) => void
}

interface JSON解析结果 {
  资源: 汇聚资源条目[]
  下一页: string
  游标: string
}

interface 网页解析结果 {
  资源: 汇聚资源条目[]
  下一页: string
}

function 是对象(值: unknown): 值 is Record<string, unknown> {
  return Boolean(值) && typeof 值 === 'object' && !Array.isArray(值)
}

function 文本(值: unknown): string {
  if (typeof 值 === 'string') return 值.trim()
  if (typeof 值 === 'number' && Number.isFinite(值)) return String(值)
  return ''
}

function 数字(值: unknown): number {
  const 结果 = Number(值)
  return Number.isFinite(结果) && 结果 >= 0 ? 结果 : 0
}

function 取值(对象: Record<string, unknown>, ...键们: string[]): unknown {
  for (const 键 of 键们) {
    if (对象[键] !== undefined && 对象[键] !== null) return 对象[键]
  }
  return undefined
}

function 文本组(值: unknown): string[] {
  const 原始 = Array.isArray(值) ? 值 : typeof 值 === 'string' ? 值.split(/[,，]/) : []
  return [...new Set(原始.map((项) => 文本(是对象(项) ? 取值(项, 'name', 'title', 'label') : 项)).filter(Boolean))]
}

function 散列(值: string): string {
  return createHash('sha256').update(值).digest('hex')
}

export function 规范资源网址(输入: string): string {
  const 地址 = 校验外联地址(String(输入 || '').trim(), { 允许内网: true })
  地址.hash = ''
  if (地址.pathname !== '/') 地址.pathname = 地址.pathname.replace(/\/+$/, '')
  return 地址.toString()
}

function 绝对网址(值: unknown, 基准: string): string {
  const 原文 = 文本(值)
  if (!原文) return ''
  try {
    return 规范资源网址(new URL(原文, 基准).toString())
  } catch {
    return ''
  }
}

export function 完整爬取规则(输入?: Partial<爬取规则配置>): 爬取规则配置 {
  const 结果 = { ...默认爬取规则 }
  if (!输入) return 结果
  for (const 键 of Object.keys(结果) as Array<keyof 爬取规则配置>) {
    结果[键] = 文本(输入[键]).slice(0, 300)
  }
  return 结果
}

export function 识别资源类型(值: unknown, 兜底: 汇聚资源类型 = '技能'): 汇聚资源类型 {
  const 类型 = 文本(值).toLowerCase()
  if (/^(skill|技能|agent.skill)$/.test(类型)) return '技能'
  if (/^(plugin|mcp|server|插件|工具)$/.test(类型)) return '插件'
  if (/^(expert|persona|prompt|专家|个性)$/.test(类型)) return '专家'
  if (/^(expert.?team|team|专家团|专家团队|客卿团)$/.test(类型)) return '专家团'
  if (/^(connector|connector-app|app|连接器|应用连接器)$/.test(类型)) return '连接器'
  return 兜底
}

export function 自动分类标签(资源: Pick<汇聚资源条目, '类型' | '名称' | '简介' | '分类' | '标签'>): {
  分类: string[]
  标签: string[]
} {
  const 内容 = `${资源.名称} ${资源.简介} ${资源.分类.join(' ')} ${资源.标签.join(' ')}`.toLowerCase()
  const 分类 = new Set(资源.分类)
  const 标签 = new Set(资源.标签)
  分类.add(资源.类型)
  const 规则: Array<[string, RegExp]> = [
    ['开发', /代码|编程|开发|github|gitlab|code|coding|debug|api/],
    ['文档', /文档|写作|总结|报告|document|writing|summary/],
    ['数据', /数据|表格|分析|database|data|excel|csv|analytics/],
    ['设计', /设计|界面|图片|design|ui|image|figma/],
    ['自动化', /自动化|工作流|定时|automation|workflow|schedule/],
    ['网络', /网页|搜索|爬虫|浏览器|web|search|crawl|browser/],
    ['协作', /协作|消息|邮件|日历|team|message|mail|calendar/]
  ]
  for (const [名称, 匹配] of 规则) if (匹配.test(内容)) 标签.add(名称)
  return { 分类: [...分类].slice(0, 16), 标签: [...标签].slice(0, 16) }
}

function 资源键(类型: 汇聚资源类型, 作者: string, 名称: string): string {
  return `${类型}:${作者.trim().toLowerCase()}:${名称.trim().toLowerCase().replace(/\s+/g, ' ')}`
}

function 解析版本值(原始: Record<string, unknown>, 键: string): unknown {
  const 版本 = 原始.versions
  if (Array.isArray(版本)) return 版本
  if (是对象(版本)) return Object.entries(版本).map(([版本号, 值]) => 是对象(值) ? { 版本: 版本号, ...值 } : { 版本: 版本号, 下载地址: 值 })
  return undefined
}

function 生成插件配置(名称: string, 原始: Record<string, unknown>): 外部插件配置 | undefined {
  const 源 = 是对象(原始.config) ? 原始.config : 是对象(原始.mcp) ? 原始.mcp : 原始
  const 地址 = 文本(取值(源, '地址', 'url', 'endpoint', 'remoteUrl'))
  const 命令 = 文本(取值(源, '命令', 'command'))
  const 参数值 = 取值(源, '参数', 'args')
  const 参数 = Array.isArray(参数值) ? 参数值.map((项) => 文本(项)).filter(Boolean) : 文本组(参数值)
  const 传输文本 = 文本(取值(源, '传输', 'transport', 'type')).toLowerCase()
  let 传输: 'stdio' | 'http' = 地址 || /^(http|sse|streamable-http)$/.test(传输文本) ? 'http' : 'stdio'
  let 最终命令 = 命令
  let 最终参数 = 参数
  let 最终地址 = 地址
  const 包们 = Array.isArray(原始.packages) ? 原始.packages : []
  const 包 = 包们.find(是对象)
  const 包类型 = 包 ? 文本(包.registryType).toLowerCase() : ''
  const 包名 = 包 ? 文本(包.identifier) : ''
  if (!地址 && !命令 && 包名) {
    if (包类型 === 'npm') {
      最终命令 = 'npx'
      最终参数 = ['-y', 包名, ...参数]
    } else if (包类型 === 'pypi') {
      最终命令 = 'uvx'
      最终参数 = [包名, ...参数]
    } else if (包类型 === 'oci') {
      最终命令 = 'docker'
      最终参数 = ['run', '--rm', '-i', 包名, ...参数]
    }
  }
  const npm = 文本(取值(原始, 'npmPackage', 'npm'))
  const pypi = 文本(取值(原始, 'pypiPackage', 'pypi'))
  const oci = 文本(取值(原始, 'ociImage', 'oci', 'image'))
  if (!地址 && !命令 && !包名 && (npm || pypi || oci)) {
    传输 = 'stdio'
    最终命令 = npm ? 'npx' : pypi ? 'uvx' : 'docker'
    最终参数 = npm ? ['-y', npm, ...参数] : pypi ? [pypi, ...参数] : ['run', '--rm', '-i', oci, ...参数]
  }
  if (传输 === 'http' && !最终地址) return undefined
  if (传输 === 'stdio' && !最终命令) return undefined
  const 环境值 = 取值(源, '环境变量', 'env', 'environmentVariables')
  const 环境变量: Record<string, string> = {}
  if (是对象(环境值)) {
    for (const [键, 值] of Object.entries(环境值)) 环境变量[键] = 文本(值)
  } else if (Array.isArray(环境值)) {
    for (const 项 of 环境值) {
      const 名 = 是对象(项) ? 文本(项.name) : 文本(项)
      if (名) 环境变量[名] = 是对象(项) ? 文本(项.value) : ''
    }
  }
  const 头值 = 取值(源, '请求头', 'headers')
  const 请求头: Record<string, string> = {}
  if (是对象(头值)) for (const [键, 值] of Object.entries(头值)) if (typeof 值 === 'string') 请求头[键] = 值
  return {
    名称,
    传输,
    命令: 传输 === 'http' ? '' : 最终命令,
    参数: 传输 === 'http' ? [] : 最终参数,
    地址: 传输 === 'http' ? 最终地址 : '',
    环境变量,
    请求头: Object.keys(请求头).length ? 请求头 : undefined,
    启用: false
  }
}

function 版本信息(
  原始: Record<string, unknown>,
  顶层: Record<string, unknown>,
  上下文: 资源标准化上下文,
  名称: string
): 资源版本信息 {
  const 下载对象 = 取值(原始, 'downloadUrl', 'download', 'download_url', '下载地址', 'file', 'archive')
    ?? 取值(顶层, 'downloadUrl', 'download', 'download_url', '下载地址', 'file', 'archive')
  const 下载地址 = 绝对网址(是对象(下载对象) ? 取值(下载对象, 'url', 'href') : 下载对象, 上下文.来源地址)
  const 内容 = 文本(取值(原始, 'content', 'skill', 'prompt', 'instructions', '内容', '提示词')) || 文本(取值(顶层, 'content', 'skill', 'prompt', 'instructions', '内容', '提示词'))
  const 配置 = 生成插件配置(名称, { ...顶层, ...原始 })
  return {
    版本: 文本(取值(原始, '版本', 'version', 'tag', 'release')) || 文本(取值(顶层, '版本', 'version')),
    下载地址,
    校验值: 文本(取值(原始, 'sha256', 'checksum', 'integrity', 'hash', '校验值')) || 文本(取值(顶层, 'sha256', 'checksum', 'integrity', 'hash', '校验值')),
    内容,
    配置,
    发布时间: 文本(取值(原始, 'publishedAt', 'published_at', 'releaseDate', 'date', '发布时间')),
    来源地址: 上下文.来源地址,
    站点id: 上下文.站点id
  }
}

export function 标准化资源条目(
  输入: Record<string, unknown>,
  序号: number,
  上下文: 资源标准化上下文
): 汇聚资源条目 {
  const 服务 = 是对象(输入.server) ? { ...输入.server, _meta: 输入._meta } : 输入
  const 原生 = 是对象(服务.native) ? 服务.native : {}
  const 原生技能 = 是对象(原生.skill) ? 原生.skill : {}
  const 原始 = { ...原生技能, ...服务 }
  const 所有者 = 是对象(原始.owner) ? 原始.owner : {}
  const 最新版本 = 是对象(原始.latestVersion) ? 原始.latestVersion : {}
  const 名称 = 文本(取值(原始, '名称', 'displayName', 'title', 'name', 'slug')) || `未命名资源 ${序号 + 1}`
  const 显式类型 = 取值(原始, 'resourceType', 'kind', 'type', '@type', '类型')
  let 类型 = 识别资源类型(显式类型, 上下文.默认类型 || '技能')
  if (!显式类型 && (原始.server || 原始.packages || 原始.config || 原始.mcp || 原始.npmPackage || 原始.remoteUrl)) 类型 = '插件'
  const 注册名 = 文本(原始.name)
  const 作者 = 文本(取值(原始, '作者', 'author', 'ownerHandle', 'publisher', 'vendor')) || 文本(所有者.handle || 所有者.name) || (类型 === '插件' ? 注册名.split('/')[0] : '')
  const 键 = 资源键(类型, 作者, 名称)
  const 版本原始 = 解析版本值(原始, 'versions')
  const 版本输入 = Array.isArray(版本原始) ? 版本原始.filter(是对象) : []
  const 版本来源 = 版本输入.length ? 版本输入 : Object.keys(最新版本).length ? [最新版本, 原始] : [原始]
  const 版本们: 资源版本信息[] = []
  for (const 项 of 版本来源) {
    const 新版本 = 版本信息(项, 原始, 上下文, 名称)
    const 同版本序号 = 版本们.findIndex((已有) => 已有.版本 === 新版本.版本)
    if (同版本序号 < 0) {
      版本们.push(新版本)
      continue
    }
    const 已有 = 版本们[同版本序号]
    版本们[同版本序号] = {
      ...新版本,
      ...已有,
      下载地址: 已有.下载地址 || 新版本.下载地址,
      校验值: 已有.校验值 || 新版本.校验值,
      内容: 已有.内容 || 新版本.内容,
      配置: 已有.配置 || 新版本.配置,
      发布时间: 已有.发布时间 || 新版本.发布时间
    }
  }
  const 顶层版本 = 文本(取值(原始, '版本', 'version')) || 文本(最新版本.version)
  const 版本 = 顶层版本 || 版本们.find((项) => 项.版本)?.版本 || ''
  if (!版本们.some((项) => 项.版本 === 版本)) 版本们.unshift(版本信息(原始, 原始, 上下文, 名称))
  const 详情值 = 取值(原始, '详情地址', 'canonicalUrl', 'homepage', 'websiteUrl', 'repository', 'url', '链接')
  const 来源地址 = 绝对网址(是对象(详情值) ? 取值(详情值, 'url') : 详情值, 上下文.来源地址) || 上下文.来源地址
  const 缺失字段: string[] = []
  if (!文本(取值(原始, '名称', 'displayName', 'title', 'name', 'slug'))) 缺失字段.push('名称')
  if (!作者) 缺失字段.push('作者')
  if (!文本(取值(原始, '简介', 'description', 'summary', 'abstract'))) 缺失字段.push('简介')
  if (!版本) 缺失字段.push('版本')
  if (!来源地址) 缺失字段.push('详情地址')
  if (!版本们.some((项) => 项.内容 || 项.下载地址 || 项.配置)) 缺失字段.push(类型 === '插件' || 类型 === '连接器' ? '配置或下载地址' : '内容或下载地址')
  const 基础 = {
    类型,
    名称,
    分类: 文本组(取值(原始, '分类', 'categories', 'category')),
    标签: 文本组(取值(原始, '标签', 'tags', 'topics', 'keywords')),
    简介: 文本(取值(原始, '简介', 'description', 'summary', 'abstract'))
  }
  const 标引 = 自动分类标签(基础)
  const id = `resource-${散列(键).slice(0, 24)}`
  return {
    id,
    类型,
    名称,
    简介: 基础.简介,
    作者,
    作者头像: 绝对网址(取值(原始, '作者头像', 'avatar', 'ownerAvatar') || 所有者.image, 上下文.来源地址),
    分类: 标引.分类,
    标签: 标引.标签,
    下载量: 数字(取值(原始, '下载量', 'downloads', 'downloadCount')),
    星标: 数字(取值(原始, '星标', 'stars', 'starsCount')),
    版本,
    版本们,
    来源地址,
    来源们: 来源地址 ? [来源地址] : [],
    站点id: 上下文.站点id,
    站点名称: 上下文.站点名称,
    完整性: { 完整: 缺失字段.length === 0, 缺失字段 },
    指纹: 散列(键),
    原始: 输入
  }
}

function 提取原始列表(原始: unknown): Record<string, unknown>[] {
  if (Array.isArray(原始)) return 原始.filter(是对象)
  if (!是对象(原始)) return []
  for (const 键 of ['items', 'results', 'servers', 'resources']) {
    if (Array.isArray(原始[键])) return (原始[键] as unknown[]).filter(是对象)
  }
  const 混合键 = ['skills', 'plugins', 'tools', 'experts', 'connectors']
  const 混合 = 混合键.filter((键) => Array.isArray(原始[键]))
  if (混合.length) {
    return 混合.flatMap((键) => ((原始[键] as unknown[]).filter(是对象)).map((项) => ({
      resourceType: 键 === 'skills' ? 'skill' : 键 === 'experts' ? 'expert' : 键 === 'connectors' ? 'connector' : 'plugin',
      ...项
    })))
  }
  if (原始.data !== undefined) return 提取原始列表(原始.data)
  return 提取原始列表(原始.itemListElement)
}

export function 识别JSON协议(原始: unknown): 资源采集协议 | null {
  if (!原始 || (typeof 原始 !== 'object' && !Array.isArray(原始))) return null
  if (是对象(原始) && Array.isArray(原始.servers)) {
    const 服务 = (原始.servers as unknown[]).find(是对象)
    if (服务 && 是对象(服务.server)) return 'MCP Registry'
  }
  if (是对象(原始)) {
    const 列表 = Array.isArray(原始.items) ? 原始.items : Array.isArray(原始.results) ? 原始.results : []
    const 首项 = (列表 as unknown[]).find(是对象)
    if (首项 && (首项.slug || 首项.native || 首项.ownerHandle)) return 'ClawHub'
  }
  return 提取原始列表(原始).length ? '标准 JSON' : null
}

export function 解析JSON资源(原始: unknown, 上下文: 资源标准化上下文): JSON解析结果 {
  const 根 = 是对象(原始) ? 原始 : {}
  const 元数据 = 是对象(根.metadata) ? 根.metadata : {}
  const 下一页值 = 取值(根, 'next', 'nextUrl', 'nextPage', '下一页') || 取值(元数据, 'next', 'nextUrl')
  return {
    资源: 去重资源(提取原始列表(原始).map((项, 序) => 标准化资源条目(项, 序, 上下文))),
    下一页: 绝对网址(是对象(下一页值) ? 取值(下一页值, 'url', 'href') : 下一页值, 上下文.来源地址),
    游标: 文本(取值(根, 'nextCursor', 'next_cursor') || 取值(元数据, 'nextCursor', 'next_cursor'))
  }
}

function 比较版本(甲: string, 乙: string): number {
  return 甲.localeCompare(乙, 'zh-CN', { numeric: true, sensitivity: 'base' })
}

function 合并完整性(资源: 汇聚资源条目): { 完整: boolean; 缺失字段: string[] } {
  const 缺失: string[] = []
  if (!资源.名称 || /^未命名资源 /.test(资源.名称)) 缺失.push('名称')
  if (!资源.作者) 缺失.push('作者')
  if (!资源.简介) 缺失.push('简介')
  if (!资源.版本) 缺失.push('版本')
  if (!资源.来源地址) 缺失.push('详情地址')
  if (!资源.版本们.some((项) => 项.内容 || 项.下载地址 || 项.配置)) 缺失.push('配置或下载地址')
  return { 完整: 缺失.length === 0, 缺失字段: 缺失 }
}

export function 去重资源(输入: 汇聚资源条目[]): 汇聚资源条目[] {
  const 结果 = new Map<string, 汇聚资源条目>()
  for (const 项 of 输入) {
    const 旧 = 结果.get(项.id)
    if (!旧) {
      结果.set(项.id, 项)
      continue
    }
    const 版本们 = new Map<string, 资源版本信息>()
    for (const 版本 of [...旧.版本们, ...项.版本们]) {
      const 键 = 版本.版本 || `${版本.下载地址}:${版本.站点id}`
      const 已有 = 版本们.get(键)
      版本们.set(键, 已有 ? {
        ...版本,
        下载地址: 已有.下载地址 || 版本.下载地址,
        校验值: 已有.校验值 || 版本.校验值,
        内容: 已有.内容 || 版本.内容,
        配置: 已有.配置 || 版本.配置,
        发布时间: 已有.发布时间 || 版本.发布时间
      } : 版本)
    }
    const 新版本在前 = 比较版本(项.版本, 旧.版本) > 0
    const 合并: 汇聚资源条目 = {
      ...(新版本在前 ? { ...旧, ...项 } : { ...项, ...旧 }),
      简介: 旧.简介 || 项.简介,
      作者: 旧.作者 || 项.作者,
      作者头像: 旧.作者头像 || 项.作者头像,
      分类: [...new Set([...旧.分类, ...项.分类])].slice(0, 16),
      标签: [...new Set([...旧.标签, ...项.标签])].slice(0, 16),
      下载量: Math.max(旧.下载量, 项.下载量),
      星标: Math.max(旧.星标, 项.星标),
      版本: 新版本在前 ? 项.版本 : 旧.版本,
      版本们: [...版本们.values()].sort((甲, 乙) => 比较版本(乙.版本, 甲.版本)),
      来源地址: 旧.来源地址 || 项.来源地址,
      来源们: [...new Set([...旧.来源们, ...项.来源们])],
      原始: Object.keys(项.原始).length > Object.keys(旧.原始).length ? 项.原始 : 旧.原始,
      安装: 旧.安装 || 项.安装
    }
    合并.完整性 = 合并完整性(合并)
    结果.set(项.id, 合并)
  }
  return [...结果.values()].sort((甲, 乙) => 甲.名称.localeCompare(乙.名称, 'zh-CN'))
}

interface HTML节点 {
  标签: string
  属性: Record<string, string>
  子节点: HTML节点[]
  文本们: string[]
  父节点?: HTML节点
}

const 自闭合标签 = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

function 解码HTML(值: string): string {
  const 实体: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  return 值.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (全部, 名: string) => {
    if (名[0] === '#') {
      const 码 = Number.parseInt(名.slice(名[1]?.toLowerCase() === 'x' ? 2 : 1), 名[1]?.toLowerCase() === 'x' ? 16 : 10)
      return Number.isFinite(码) ? String.fromCodePoint(码) : 全部
    }
    return 实体[名.toLowerCase()] ?? 全部
  })
}

function 解析属性(原文: string): Record<string, string> {
  const 结果: Record<string, string> = {}
  const 正则 = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  let 匹配: RegExpExecArray | null
  while ((匹配 = 正则.exec(原文))) {
    const 键 = 匹配[1].toLowerCase()
    if (键 && 键 !== '/') 结果[键] = 解码HTML(匹配[2] ?? 匹配[3] ?? 匹配[4] ?? '')
  }
  return 结果
}

function 解析DOM(html: string): HTML节点 {
  const 根: HTML节点 = { 标签: '#root', 属性: {}, 子节点: [], 文本们: [] }
  let 当前 = 根
  const 正则 = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+/g
  const 项们 = html.match(正则) || []
  for (const 项 of 项们) {
    if (项.startsWith('<!--') || /^<!/.test(项)) continue
    if (/^<\/(?:script|style)>/i.test(项)) continue
    if (/^<(?:script|style)\b/i.test(项)) {
      const 开 = 项.match(/^<([a-zA-Z][\w:-]*)([^>]*)>/)
      if (!开) continue
      const 节点: HTML节点 = { 标签: 开[1].toLowerCase(), 属性: 解析属性(开[2]), 子节点: [], 文本们: [项.replace(/^<[^>]*>|<\/[^>]*>$/g, '')], 父节点: 当前 }
      当前.子节点.push(节点)
      continue
    }
    if (项[0] !== '<') {
      当前.文本们.push(解码HTML(项))
      continue
    }
    if (项.startsWith('</')) {
      const 名 = 项.slice(2, -1).trim().toLowerCase()
      let 节点: HTML节点 | undefined = 当前
      while (节点 && 节点 !== 根) {
        if (节点.标签 === 名) {
          当前 = 节点.父节点 || 根
          break
        }
        节点 = 节点.父节点
      }
      continue
    }
    const 开 = 项.match(/^<([a-zA-Z][\w:-]*)([^>]*)>/)
    if (!开) continue
    const 标签 = 开[1].toLowerCase()
    const 节点: HTML节点 = { 标签, 属性: 解析属性(开[2]), 子节点: [], 文本们: [], 父节点: 当前 }
    当前.子节点.push(节点)
    if (!自闭合标签.has(标签) && !项.endsWith('/>')) 当前 = 节点
  }
  return 根
}

function 节点文本(节点: HTML节点): string {
  const 子文本 = 节点.子节点.map(节点文本).join(' ')
  return `${节点.文本们.join(' ')} ${子文本}`.replace(/\s+/g, ' ').trim()
}

function 匹配简单选择器(节点: HTML节点, 输入: string): boolean {
  const 选择器 = 输入.trim()
  const 结构 = 选择器.replace(/\[[^\]]*\]/g, '')
  if (!选择器 || /[>+~:]/.test(结构)) return false
  const 标签 = 结构.match(/^[a-zA-Z][\w-]*/)?.[0].toLowerCase()
  if (标签 && 节点.标签 !== 标签) return false
  const id = 结构.match(/#([\w-]+)/)?.[1]
  if (id && 节点.属性.id !== id) return false
  const 类们 = [...结构.matchAll(/\.([\w-]+)/g)].map((项) => 项[1])
  const 已有类 = new Set((节点.属性.class || '').split(/\s+/))
  if (类们.some((名) => !已有类.has(名))) return false
  const 属性片段们 = 选择器.match(/\[[^\]]*\]/g) || []
  const 属性正则 = /^\[([\w:-]+)\s*(?:([$^*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\]$/
  for (const 片段 of 属性片段们) {
    const 匹配 = 属性正则.exec(片段)
    if (!匹配) return false
    const 键 = 匹配[1].toLowerCase()
    if (!(键 in 节点.属性)) return false
    const 操作 = 匹配[2]
    if (!操作) continue
    const 期望 = 匹配[3] ?? 匹配[4] ?? 匹配[5] ?? ''
    const 实际 = 节点.属性[键]
    if (操作 === '=' && 实际 !== 期望) return false
    if (操作 === '$=' && !实际.endsWith(期望)) return false
    if (操作 === '^=' && !实际.startsWith(期望)) return false
    if (操作 === '*=' && !实际.includes(期望)) return false
  }
  return Boolean(标签 || id || 类们.length || 属性片段们.length)
}

function 匹配选择器(节点: HTML节点, 选择器: string): boolean {
  const 段们 = 选择器.trim().split(/\s+/)
  if (!匹配简单选择器(节点, 段们[段们.length - 1] || '')) return false
  let 祖先 = 节点.父节点
  for (let 序 = 段们.length - 2; 序 >= 0; 序 -= 1) {
    while (祖先 && !匹配简单选择器(祖先, 段们[序])) 祖先 = 祖先.父节点
    if (!祖先) return false
    祖先 = 祖先.父节点
  }
  return true
}

function 遍历节点(根: HTML节点): HTML节点[] {
  return 根.子节点.flatMap((项) => [项, ...遍历节点(项)])
}

function 选择节点(根: HTML节点, 选择器: string): HTML节点[] {
  if (!选择器.trim()) return []
  const 全部 = 遍历节点(根)
  return 全部.filter((节点) => 选择器.split(',').some((项) => 匹配选择器(节点, 项)))
}

function 字段文本(卡片: HTML节点, 显式: string, 自动: string): string {
  const 节点们 = 选择节点(卡片, 显式 || 自动)
  return 节点们.map(节点文本).find(Boolean) || ''
}

function 字段链接(卡片: HTML节点, 显式: string, 自动: string, 下载 = false): string {
  const 节点们 = 选择节点(卡片, 显式 || 自动)
  for (const 节点 of 节点们) {
    const 值 = 下载 ? 节点.属性['data-download'] || 节点.属性.href : 节点.属性.href
    if (值) return 值
  }
  return ''
}

function JSONLD原始(输入: unknown): Record<string, unknown>[] {
  if (Array.isArray(输入)) return 输入.flatMap(JSONLD原始)
  if (!是对象(输入)) return []
  if (输入['@graph']) return JSONLD原始(输入['@graph'])
  if (Array.isArray(输入.itemListElement)) {
    return (输入.itemListElement as unknown[]).flatMap((项) => {
      if (!是对象(项)) return []
      return JSONLD原始(项.item || 项)
    })
  }
  if (输入['@type']) {
    return [{ ...输入, resourceType: /expert|person/i.test(文本(输入['@type'])) ? 'expert' : /software|product|application/i.test(文本(输入['@type'])) ? 'plugin' : 'skill', version: 取值(输入, 'version', 'softwareVersion'), downloadUrl: 取值(输入, 'downloadUrl', 'contentUrl') }]
  }
  return []
}

export function 解析网页资源(html: string, 页面地址: string, 上下文: 资源标准化上下文, 规则输入?: Partial<爬取规则配置>): 网页解析结果 {
  const 规则 = 完整爬取规则(规则输入)
  const 根 = 解析DOM(html)
  const 原始: Record<string, unknown>[] = []
  for (const 脚本 of 选择节点(根, 'script[type="application/ld+json"]')) {
    try {
      原始.push(...JSONLD原始(JSON.parse(脚本.文本们.join('').trim())))
    } catch {
      // 单个 JSON-LD 损坏不阻断其它结构化卡片
    }
  }
  const 自动卡片 = '[data-resource],[data-skill],[data-plugin],.resource-card,.skill-card,.plugin-card,.marketplace-item,article'
  const 卡片们 = 选择节点(根, 规则.条目选择器 || 自动卡片)
  for (const 卡片 of 卡片们) {
    const 名称 = 字段文本(卡片, 规则.名称选择器, '[data-name],[itemprop="name"],h1,h2,h3,h4')
    const 简介 = 字段文本(卡片, 规则.简介选择器, '[data-description],[itemprop="description"],.description,.summary,p')
    const 下载地址 = 字段链接(卡片, 规则.下载选择器, '[data-download],a[href$=".zip"],a[href$=".md"],a.download', true)
    const 详情地址 = 字段链接(卡片, 规则.链接选择器, '[data-link],a[href]')
    if (!名称 || (!简介 && !下载地址 && !详情地址)) continue
    if (!规则.条目选择器 && !简介 && !下载地址 && !/(skill|plugin|resource|expert|connector|download)/i.test(详情地址)) continue
    原始.push({
      名称,
      简介,
      作者: 字段文本(卡片, 规则.作者选择器, '[data-author],[itemprop="author"],.author'),
      版本: 字段文本(卡片, 规则.版本选择器, '[data-version],[itemprop="version"],.version'),
      类型: 字段文本(卡片, 规则.类型选择器, '[data-type],[itemprop="additionalType"],.type') || 卡片.属性['data-type'],
      分类: 字段文本(卡片, 规则.分类选择器, '[data-category],[itemprop="genre"],.category'),
      标签: 卡片.属性['data-tags'] || '',
      下载地址,
      详情地址: 详情地址 || 页面地址
    })
  }
  if (!原始.length && !卡片们.length) {
    for (const 链接 of 选择节点(根, 'a[href]')) {
      const 地址 = 链接.属性.href || ''
      const 名称 = 节点文本(链接)
      if (名称 && /(skill|plugin|resource|expert|connector|download|\.zip$|\.md$)/i.test(地址)) {
        原始.push({ 名称, 简介: '', 下载地址: /(\.zip$|\.md$|download)/i.test(地址) ? 地址 : '', 详情地址: 地址 })
      }
    }
  }
  const 下一页节点 = 选择节点(根, 规则.下一页选择器 || 'link[rel="next"],a[rel="next"],a.next')[0]
  return {
    资源: 去重资源(原始.map((项, 序) => 标准化资源条目(项, 序, 上下文))),
    下一页: 绝对网址(下一页节点?.属性.href, 页面地址)
  }
}

export function 发现接口候选(根地址: string, html = ''): string[] {
  const 根 = new URL(根地址)
  const 基准 = `${根.origin}/`
  const 路径们 = ['api/v1/skills', 'v0.1/servers', '.well-known/resource-market.json', 'market.json', 'resources.json', 'api/resources', 'api/plugins', 'api/skills']
  const 结果 = new Set(路径们.map((路径) => new URL(路径, 基准).toString()))
  if (html) {
    for (const 节点 of 选择节点(解析DOM(html), 'a[href],link[href]')) {
      const 地址 = 绝对网址(节点.属性.href, 根地址)
      if (地址 && new URL(地址).origin === 根.origin && /(\/api\/|\.json(?:$|\?))/i.test(地址)) 结果.add(地址)
    }
  }
  return [...结果].slice(0, 16)
}

interface robots规则 {
  允许: boolean
  路径: string
}

interface robots组 {
  代理: string[]
  规则: robots规则[]
  延迟: number
}

function 解析robots组(原文: string): robots组[] {
  const 组们: robots组[] = []
  let 当前: robots组 | null = null
  for (const 行 of 原文.split(/\r?\n/)) {
    const 内容 = 行.replace(/#.*$/, '').trim()
    const 匹配 = /^([^:]+):\s*(.*)$/.exec(内容)
    if (!匹配) continue
    const 键 = 匹配[1].trim().toLowerCase()
    const 值 = 匹配[2].trim()
    if (键 === 'user-agent') {
      if (!当前 || 当前.规则.length || 当前.延迟 > 0) {
        当前 = { 代理: [], 规则: [], 延迟: 0 }
        组们.push(当前)
      }
      当前.代理.push(值.toLowerCase())
    } else if ((键 === 'allow' || 键 === 'disallow') && 当前) {
      当前.规则.push({ 允许: 键 === 'allow', 路径: 值 })
    } else if (键 === 'crawl-delay' && 当前) {
      const 秒 = Number(值)
      if (Number.isFinite(秒) && 秒 >= 0) 当前.延迟 = Math.min(30, 秒)
    }
  }
  return 组们
}

function 适用robots组(组们: robots组[], 用户代理: string): robots组[] {
  const 精确 = 组们.filter((组) => 组.代理.some((代理) => 用户代理.toLowerCase().includes(代理) && 代理 !== '*'))
  return 精确.length ? 精确 : 组们.filter((组) => 组.代理.includes('*'))
}

export function 检查robots(原文: string, 目标地址: string, 用户代理 = 'XiaomResourceHub'): boolean {
  const 适用 = 适用robots组(解析robots组(原文), 用户代理)
  const 路径 = `${new URL(目标地址).pathname}${new URL(目标地址).search}`
  const 匹配们 = 适用.flatMap((组) => 组.规则).filter((规则) => {
    if (!规则.路径) return false
    const 结尾 = 规则.路径.endsWith('$')
    const 模式 = 规则.路径.replace(/\$$/, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    return new RegExp(`^${模式}${结尾 ? '$' : ''}`).test(路径)
  })
  if (!匹配们.length) return true
  匹配们.sort((甲, 乙) => 乙.路径.length - 甲.路径.length || (甲.允许 === 乙.允许 ? 0 : 甲.允许 ? -1 : 1))
  return 匹配们[0].允许
}

export function robots延迟秒(原文: string, 目标地址: string, 用户代理 = 'XiaomResourceHub'): number {
  if (!原文.trim()) return 0
  try {
    const 适用 = 适用robots组(解析robots组(原文), 用户代理)
    const 延迟 = 适用.map((组) => 组.延迟).filter((秒) => 秒 > 0)
    return 延迟.length ? Math.min(30, Math.max(...延迟)) : 0
  } catch {
    return 0
  }
}

class HTTP错误 extends Error {
  constructor(readonly 状态: number, 地址: string) {
    super(`HTTP ${状态}：${地址}`)
  }
}

async function 读取响应文本(响应: Response): Promise<string> {
  const 声明 = Number(响应.headers.get('content-length') || 0)
  if (声明 > 响应字节上限) throw new Error('响应超过 8MB 上限，已停止采集以避免不完整解析')
  if (!响应.body) {
    const 文本值 = await 响应.text()
    if (new TextEncoder().encode(文本值).byteLength > 响应字节上限) throw new Error('响应超过 8MB 上限')
    return 文本值
  }
  const 读取器 = 响应.body.getReader()
  const 解码器 = new TextDecoder()
  let 总长 = 0
  let 结果 = ''
  try {
    while (true) {
      const { done, value } = await 读取器.read()
      if (done) break
      if (!value) continue
      总长 += value.byteLength
      if (总长 > 响应字节上限) {
        await 读取器.cancel().catch(() => undefined)
        throw new Error('响应超过 8MB 上限，已停止采集以避免不完整解析')
      }
      结果 += 解码器.decode(value, { stream: true })
    }
    结果 += 解码器.decode()
  } finally {
    读取器.releaseLock()
  }
  return 结果
}

async function 请求文本(
  地址: string,
  选项: 资源采集选项,
  Accept: string,
  基准 = 地址,
  允许内网 = false
): Promise<{ 文本: string; 类型: string }> {
  const fetch实现 = 选项.fetch实现 || fetch
  let 请求头: Record<string, string> = { Accept, 'User-Agent': 'XiaomResourceHub/1.0' }
  for (const [键, 值] of Object.entries(选项.请求头 || {})) {
    if (!/^[!#$%&'*+.^_`|~0-9a-zA-Z-]+$/.test(键) || /[\r\n]/.test(值)) throw new Error('自定义请求头包含非法名称或换行')
    请求头[键] = 值
  }
  if (选项.令牌 && !Object.keys(请求头).some((键) => 键.toLowerCase() === 'authorization')) 请求头.Authorization = `Bearer ${选项.令牌}`
  const 信号们 = [AbortSignal.timeout(选项.超时毫秒 || 默认超时), ...(选项.信号 ? [选项.信号] : [])]
  let 当前 = 校验外联地址(地址, { 基准, 允许内网 }).toString()
  for (let 跳 = 0; 跳 <= 5; 跳 += 1) {
    const 响应 = await fetch实现(当前, { headers: 请求头, signal: AbortSignal.any(信号们), redirect: 'manual' })
    if ([301, 302, 303, 307, 308].includes(响应.status)) {
      if (跳 >= 5) throw new Error('请求重定向次数超过 5 次，已停止')
      const 位置 = 响应.headers.get('location')
      if (!位置) throw new HTTP错误(响应.status, 当前)
      const 下一 = 校验外联地址(new URL(位置, 当前).toString(), { 基准 }).toString()
      请求头 = 剥离跨域敏感头(请求头, 当前, 下一)
      当前 = 下一
      continue
    }
    if (!响应.ok) throw new HTTP错误(响应.status, 当前)
    return { 文本: await 读取响应文本(响应), 类型: 响应.headers.get('content-type') || '' }
  }
  throw new Error('请求重定向次数超过 5 次，已停止')
}

function 解析JSON文本(文本值: string): unknown | null {
  try {
    return JSON.parse(文本值.replace(/^\uFEFF/, '').trim())
  } catch {
    return null
  }
}

function 同源(地址: string, 根地址: string): boolean {
  return new URL(地址).origin === new URL(根地址).origin
}

function 确保分页完整(页数: number, 上限: number): void {
  if (页数 > 上限) throw new Error(`站点分页超过 ${上限} 页上限；为避免资源遗漏，本次结果不入库，请提高分页上限`)
}

function 等待毫秒(毫秒: number, 信号?: AbortSignal): Promise<void> {
  if (毫秒 <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const 计时 = setTimeout(resolve, 毫秒)
    信号?.addEventListener('abort', () => {
      clearTimeout(计时)
      reject(new Error('采集已取消'))
    }, { once: true })
  })
}

async function 采集接口(
  初始地址: string,
  初始数据: unknown,
  根地址: string,
  上下文: 资源标准化上下文,
  选项: 资源采集选项,
  最大页数: number
): Promise<{ 资源: 汇聚资源条目[]; 分页数: number }> {
  const 全部: 汇聚资源条目[] = []
  let 地址 = 初始地址
  let 数据 = 初始数据
  let 页数 = 0
  const 已访问 = new Set<string>()
  while (true) {
    页数 += 1
    确保分页完整(页数, 最大页数)
    if (已访问.has(地址)) throw new Error('接口分页出现循环，已停止以避免重复资源')
    已访问.add(地址)
    选项.进度?.(`读取接口第 ${页数} 页`, 地址)
    const 解析 = 解析JSON资源(数据, { ...上下文, 来源地址: 地址 })
    全部.push(...解析.资源)
    let 下一页 = 解析.下一页
    if (!下一页 && 解析.游标) {
      const 下一地址 = new URL(地址)
      下一地址.searchParams.set('cursor', 解析.游标)
      下一页 = 下一地址.toString()
    }
    if (!下一页) break
    if (!同源(下一页, 根地址)) throw new Error('接口分页指向其他源站，已停止以避免鉴权信息跨域发送')
    地址 = 下一页
    const 响应 = await 请求文本(地址, 选项, 'application/json', 根地址)
    数据 = 解析JSON文本(响应.文本)
    if (!数据 || !识别JSON协议(数据)) throw new Error(`接口第 ${页数 + 1} 页不是受支持的资源 JSON，结果未入库`)
  }
  return { 资源: 去重资源(全部), 分页数: 页数 }
}

function 网页标题(html: string): string {
  const 根 = 解析DOM(html)
  return 选择节点(根, 'title').map(节点文本).find(Boolean) || ''
}

export async function 采集站点(输入网址: string, 选项: 资源采集选项 = {}): Promise<站点采集结果> {
  const 根地址 = 规范资源网址(输入网址)
  const 主机 = new URL(根地址).host
  const 站点id = `site-${散列(根地址).slice(0, 20)}`
  const 最大页数 = Math.max(1, Math.min(1000, Math.floor(选项.最大页数 || 默认页数上限)))
  const 告警们: string[] = []
  选项.进度?.('识别站点类型', 根地址)
  const 首页 = await 请求文本(根地址, 选项, 'text/html,application/json;q=0.9,*/*;q=0.1', 根地址, true)
  let 协议: 资源采集协议 | null = /json/i.test(首页.类型) ? 识别JSON协议(解析JSON文本(首页.文本)) : null
  let 接口结果: { 资源: 汇聚资源条目[]; 分页数: number } | null = null
  let 上下文: 资源标准化上下文 = { 站点id, 站点名称: 主机, 来源地址: 根地址, 默认类型: 选项.限定类型们?.[0] }
  if (协议) {
    接口结果 = await 采集接口(根地址, 解析JSON文本(首页.文本), 根地址, 上下文, 选项, 最大页数)
  } else {
    for (const 候选 of 发现接口候选(根地址, 首页.文本)) {
      选项.进度?.('探测开放接口', 候选)
      try {
        const 响应 = await 请求文本(候选, 选项, 'application/json', 根地址)
        const 数据 = 解析JSON文本(响应.文本)
        const 候选协议 = 识别JSON协议(数据)
        if (!候选协议) continue
        协议 = 候选协议
        接口结果 = await 采集接口(候选, 数据, 根地址, 上下文, 选项, 最大页数)
        break
      } catch (错误) {
        if (选项.信号?.aborted) throw 错误
        告警们.push(错误 instanceof Error ? 错误.message : String(错误))
      }
    }
  }
  if (接口结果 && 协议) {
    const 限定 = 选项.限定类型们?.length ? new Set(选项.限定类型们) : null
    const 资源 = 限定 ? 接口结果.资源.filter((项) => 限定.has(项.类型)) : 接口结果.资源
    if (!资源.length) {
      throw new Error(`站点接口没有返回${选项.限定类型们?.join('或') || '可用'}资源；已按当前页签类型拦截其他内容`)
    }
    const 类型们 = [...new Set(资源.map((项) => 项.类型))]
    return {
      站点: { id: 站点id, 名称: 主机, 网址: 根地址, 协议, 内容类型: 选项.限定类型们?.length === 1 ? 选项.限定类型们[0] : 类型们.length === 1 ? 类型们[0] : '混合', 采集方式: '接口', 规则: 完整爬取规则(选项.规则), 创建时间: 0, 更新时间: Date.now() },
      资源,
      分页数: 接口结果.分页数,
      告警们
    }
  }

  选项.进度?.('检查 robots.txt', new URL('/robots.txt', 根地址).toString())
  let robots原文 = ''
  try {
    robots原文 = (await 请求文本(new URL('/robots.txt', 根地址).toString(), 选项, 'text/plain', 根地址)).文本
  } catch (错误) {
    if (错误 instanceof HTTP错误 && 错误.状态 === 404) robots原文 = ''
    else if (错误 instanceof HTTP错误 && (错误.状态 === 401 || 错误.状态 === 403)) throw new Error('站点 robots.txt 禁止访问，已停止网页采集')
    else throw new Error(`无法确认 robots.txt，已停止网页采集：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  if (!检查robots(robots原文, 根地址)) throw new Error('robots.txt 不允许采集该页面，已停止网页采集')
  const 规则 = 完整爬取规则(选项.规则)
  const 爬取延迟毫秒 = Math.round(robots延迟秒(robots原文, 根地址) * 1000)
  const 全部: 汇聚资源条目[] = []
  let 地址 = 根地址
  let html = 首页.文本
  let 页数 = 0
  const 已访问 = new Set<string>()
  while (true) {
    页数 += 1
    确保分页完整(页数, 最大页数)
    if (已访问.has(地址)) throw new Error('网页分页出现循环，已停止以避免重复资源')
    已访问.add(地址)
    if (!检查robots(robots原文, 地址)) throw new Error(`robots.txt 不允许继续采集：${地址}`)
    选项.进度?.(`解析网页第 ${页数} 页`, 地址)
    上下文 = { 站点id, 站点名称: 网页标题(首页.文本) || 主机, 来源地址: 地址, 默认类型: 选项.限定类型们?.[0] }
    const 解析 = 解析网页资源(html, 地址, 上下文, 规则)
    全部.push(...解析.资源)
    if (!解析.下一页) break
    if (!同源(解析.下一页, 根地址)) throw new Error('网页分页指向其他源站，已停止采集')
    地址 = 解析.下一页
    if (爬取延迟毫秒 > 0) await 等待毫秒(爬取延迟毫秒, 选项.信号)
    html = (await 请求文本(地址, 选项, 'text/html', 根地址)).文本
  }
  const 全部资源 = 去重资源(全部)
  const 限定 = 选项.限定类型们?.length ? new Set(选项.限定类型们) : null
  const 资源 = 限定 ? 全部资源.filter((项) => 限定.has(项.类型)) : 全部资源
  if (!全部资源.length) throw new Error('未发现开放接口，网页中也没有可识别的资源；请配置条目与字段选择器')
  if (!资源.length) throw new Error(`网页中没有${选项.限定类型们?.join('或') || '指定类型'}资源；已按当前页签类型拦截其他内容`)
  const 类型们 = [...new Set(资源.map((项) => 项.类型))]
  return {
    站点: { id: 站点id, 名称: 网页标题(首页.文本) || 主机, 网址: 根地址, 协议: '网页采集', 内容类型: 选项.限定类型们?.length === 1 ? 选项.限定类型们[0] : 类型们.length === 1 ? 类型们[0] : '混合', 采集方式: '网页', 规则, 创建时间: 0, 更新时间: Date.now() },
    资源,
    分页数: 页数,
    告警们
  }
}

export async function 批量采集站点(
  网址们: string[],
  选项: 资源采集选项 = {},
  进度?: (完成数: number, 总数: number, 网址: string) => void
): Promise<{ 结果们: 站点采集结果[]; 失败们: Array<{ 网址: string; 错误: string }> }> {
  const 唯一网址 = [...new Set(网址们.map((项) => 规范资源网址(项)))]
  const 结果们: 站点采集结果[] = []
  const 失败们: Array<{ 网址: string; 错误: string }> = []
  for (let 序 = 0; 序 < 唯一网址.length; 序 += 1) {
    const 网址 = 唯一网址[序]
    try {
      结果们.push(await 采集站点(网址, 选项))
    } catch (错误) {
      if (选项.信号?.aborted) throw 错误
      失败们.push({ 网址, 错误: 错误 instanceof Error ? 错误.message : String(错误) })
    }
    进度?.(序 + 1, 唯一网址.length, 网址)
  }
  return { 结果们, 失败们 }
}
