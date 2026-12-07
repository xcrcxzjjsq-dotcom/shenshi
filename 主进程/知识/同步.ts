/**
 * 外部知识库连接器同步：Obsidian、本地文件夹、RSS / Atom、Notion。
 *
 * 所有来源最终都走 `添加文档增强`，复用切块、向量、概念索引与摘要流程；
 * 同名文档按标题覆盖，重复同步是幂等的。
 */
import path from 'node:path'
import { 取能力模块 } from '../内核/能力'
import { 抽正文, 收集, 解析后缀, 文本后缀 } from './扫描'
import { 冲掉HTML, Notion文本, 解析订阅源 } from './订阅解析'
import type { 知识嵌入器 } from '../数据层/知识库仓库'
import type {
  知识连接器,
  知识同步状态
} from '../../共享/类型'

const 连接器仓库 = 取能力模块<typeof import('../数据层/知识连接器仓库')>('数据层.知识连接器仓库', '知识')
const 仓库 = 取能力模块<typeof import('../数据层/知识库仓库')>('数据层.知识库仓库', '知识')
const { 列连接器, 取连接器, 记连接器状态, 类型名 } = 连接器仓库
const { 添加文档增强, 更新文档摘要 } = 仓库

type 监听 = (状态: 知识同步状态) => void
type 摘要器 = (标题: string, 正文: string) => Promise<string>

const 监听们 = new Set<监听>()
const 同步中 = new Map<string, Promise<知识同步状态>>()
let 定时器: ReturnType<typeof setInterval> | null = null

export function 订阅同步(回调: 监听): () => void {
  监听们.add(回调)
  return () => 监听们.delete(回调)
}

function 广播(状态: 知识同步状态): void {
  for (const 回调 of 监听们) {
    try {
      回调(状态)
    } catch {
      // 单个订阅者异常不影响其它订阅
    }
  }
}

function 状态(连接器: 知识连接器, 值: 知识同步状态['状态'], 新增数: number, 错误: string): 知识同步状态 {
  return { 连接器id: 连接器.id, 名称: 连接器.名称, 状态: 值, 新增数, 错误, 时间: Date.now() }
}

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

async function 补模型摘要(摘要器: 摘要器 | null | undefined, 标题: string, 正文: string): Promise<void> {
  if (!摘要器) return
  try {
    const 摘要 = await 摘要器(标题, 正文)
    if (摘要) 更新文档摘要(标题, 摘要, '模型')
  } catch {
    // 摘要失败时保留抽取式摘要
  }
}

async function 同步订阅源(
  连接器: 知识连接器,
  嵌入?: 知识嵌入器 | null,
  摘要器?: 摘要器 | null
): Promise<number> {
  const 地址们 = (连接器.配置.feeds || []).filter(Boolean)
  if (地址们.length === 0) throw new Error('没有配置 RSS / Atom 地址')
  let 新增 = 0
  const 错误们: string[] = []
  for (const 地址 of 地址们) {
    try {
      const 响应 = await fetch(地址, {
        headers: { 'user-agent': 'ShenShi/1.15 RSS Reader', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
        signal: AbortSignal.timeout(30_000)
      })
      if (!响应.ok) throw new Error(`订阅源返回 ${响应.status}`)
      const xml = await 响应.text()
      const 源名 = (() => {
        const 标题 = /<channel\b[^>]*>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i.exec(xml)
        return 标题 ? 冲掉HTML(标题[1]).slice(0, 60) : 地址
      })()
      const 条目们 = 解析订阅源(xml, 源名)
      if (条目们.length === 0) throw new Error('没有解析到条目（可能不是 RSS / Atom）')
      for (const 条目 of 条目们) {
        const 正文 = (条目.正文 || '').trim()
        if (!正文) continue
        const 标题 = `${连接器.名称} · ${条目.标题}`
        const 结果 = await 添加文档增强(标题, 条目.链接 || 地址, 正文, 连接器.名称, 嵌入)
        if (!结果.未变) {
          新增 += 1
          await 补模型摘要(摘要器, 标题, 正文)
        }
      }
    } catch (错误) {
      错误们.push(`${地址}：${错误文本(错误)}`)
    }
  }
  if (新增 === 0 && 错误们.length === 地址们.length) throw new Error(错误们.join('；'))
  return 新增
}

async function 同步本地目录(连接器: 知识连接器, 根: string, 嵌入?: 知识嵌入器 | null, 摘要器?: 摘要器 | null): Promise<number> {
  if (!根) throw new Error(连接器.类型 === 'obsidian' ? '没有配置 Obsidian 仓库目录' : '没有配置要监控的文件夹')
  const { 文件们 } = 收集(path.resolve(根), 800)
  if (文件们.length === 0) return 0
  let 新增 = 0
  for (const 绝对 of 文件们) {
    const 后缀 = path.extname(绝对).toLowerCase()
    if (!文本后缀.has(后缀) && !解析后缀.has(后缀)) continue
    try {
      const 正文 = (await 抽正文(绝对)).trim()
      if (!正文) continue
      const 相对 = path.relative(path.resolve(根), 绝对)
      const 标题 = `${连接器.名称} · ${相对}`
      const 结果 = await 添加文档增强(标题, `连接器：${根}`, 正文, 连接器.名称, 嵌入)
      if (!结果.未变) {
        新增 += 1
        await 补模型摘要(摘要器, 标题, 正文)
      }
    } catch {
      // 单个文件解析失败不阻断整个连接器
    }
  }
  return 新增
}

function Notion页面标题(页面: Record<string, unknown>): string {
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

function Notion属性文本(页面: Record<string, unknown>): string {
  const 属性 = 页面.properties as Record<string, unknown> | undefined
  if (!属性) return ''
  const 行们: string[] = []
  for (const [名, 值] of Object.entries(属性)) {
    const 文本 = Notion文本(值).trim()
    if (文本) 行们.push(`${名}：${文本}`)
  }
  return 行们.join('\n')
}

function Notion块文本(块: Record<string, unknown>): string {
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

async function Notion请求(
  令牌: string,
  路径: string,
  方法: 'GET' | 'POST' = 'GET',
  体?: unknown
): Promise<Record<string, unknown>> {
  const 响应 = await fetch(`https://api.notion.com/v1${路径}`, {
    method: 方法,
    headers: {
      authorization: `Bearer ${令牌}`,
      'notion-version': '2022-06-28',
      'content-type': 'application/json'
    },
    body: 体 === undefined ? undefined : JSON.stringify(体),
    signal: AbortSignal.timeout(40_000)
  })
  const 文本 = await 响应.text()
  if (!响应.ok) throw new Error(`Notion 返回 ${响应.status}：${文本.slice(0, 200)}`)
  try {
    return JSON.parse(文本) as Record<string, unknown>
  } catch {
    throw new Error('Notion 返回了无法解析的 JSON')
  }
}

async function Notion页面正文(令牌: string, 页面id: string): Promise<string> {
  const 段: string[] = []
  let 游标 = ''
  for (let 页 = 0; 页 < 10; 页 += 1) {
    const 数据 = await Notion请求(
      令牌,
      `/blocks/${encodeURIComponent(页面id)}/children?page_size=100${游标 ? `&start_cursor=${encodeURIComponent(游标)}` : ''}`
    )
    const 块们 = Array.isArray(数据.results) ? (数据.results as Array<Record<string, unknown>>) : []
    for (const 块 of 块们) {
      if (块.has_children && 块.type === 'child_page') {
        const 子标题 = (块.child_page as { title?: string } | undefined)?.title
        if (子标题) 段.push(`## ${子标题}`)
        continue
      }
      段.push(Notion块文本(块))
    }
    if (!数据.has_more) break
    游标 = String(数据.next_cursor || '')
    if (!游标) break
  }
  return 段.filter(Boolean).join('\n\n')
}

async function 同步Notion(连接器: 知识连接器, 嵌入?: 知识嵌入器 | null, 摘要器?: 摘要器 | null): Promise<number> {
  const 令牌 = String(连接器.配置.integrationToken || '').trim()
  const 数据库们 = (连接器.配置.databaseIds || []).filter(Boolean)
  if (!令牌) throw new Error('没有配置 Notion Integration Token')
  if (数据库们.length === 0) throw new Error('没有配置 Notion 数据库 id')
  let 新增 = 0
  const 错误们: string[] = []
  for (const 数据库 of 数据库们) {
    try {
      let 游标 = ''
      for (let 页 = 0; 页 < 10; 页 += 1) {
        const 数据 = await Notion请求(令牌, `/databases/${encodeURIComponent(数据库)}/query`, 'POST', {
          page_size: 100,
          ...(游标 ? { start_cursor: 游标 } : {})
        })
        const 结果们 = Array.isArray(数据.results) ? (数据.results as Array<Record<string, unknown>>) : []
        for (const 页面 of 结果们) {
          const id = String(页面.id || '')
          if (!id) continue
          const 正文 = [Notion属性文本(页面), await Notion页面正文(令牌, id)].filter(Boolean).join('\n\n')
          if (!正文.trim()) continue
          const 标题 = `${连接器.名称} · ${Notion页面标题(页面)}`
          const 结果 = await 添加文档增强(标题, `notion://${id}`, 正文, 连接器.名称, 嵌入)
          if (!结果.未变) {
            新增 += 1
            await 补模型摘要(摘要器, 标题, 正文)
          }
        }
        if (!数据.has_more) break
        游标 = String(数据.next_cursor || '')
        if (!游标) break
      }
    } catch (错误) {
      错误们.push(`${数据库}：${错误文本(错误)}`)
    }
  }
  if (新增 === 0 && 错误们.length === 数据库们.length) throw new Error(错误们.join('；'))
  return 新增
}

async function 执行同步(
  连接器: 知识连接器,
  嵌入?: 知识嵌入器 | null,
  摘要器?: 摘要器 | null
): Promise<number> {
  if (连接器.类型 === 'rss') return 同步订阅源(连接器, 嵌入, 摘要器)
  if (连接器.类型 === 'notion') return 同步Notion(连接器, 嵌入, 摘要器)
  if (连接器.类型 === 'obsidian') return 同步本地目录(连接器, String(连接器.配置.vaultPath || ''), 嵌入, 摘要器)
  return 同步本地目录(连接器, String(连接器.配置.watchPath || ''), 嵌入, 摘要器)
}

function 启动一个(
  连接器: 知识连接器,
  嵌入?: 知识嵌入器 | null,
  摘要器?: 摘要器 | null
): Promise<知识同步状态> {
  const 已有 = 同步中.get(连接器.id)
  if (已有) return 已有
  const 任务 = (async () => {
    记连接器状态(连接器.id, '同步中', 0, '')
    广播(状态(连接器, '同步中', 0, ''))
    try {
      const 新增 = await 执行同步(连接器, 嵌入, 摘要器)
      记连接器状态(连接器.id, '完成', 新增, '', Date.now())
      const 完成 = 状态(连接器, '完成', 新增, '')
      广播(完成)
      return 完成
    } catch (错误) {
      const 文本 = 错误文本(错误)
      记连接器状态(连接器.id, '错误', 0, 文本, Date.now())
      const 失败 = 状态(连接器, '错误', 0, 文本)
      广播(失败)
      return 失败
    } finally {
      同步中.delete(连接器.id)
    }
  })()
  同步中.set(连接器.id, 任务)
  return 任务
}

/** 立即同步；不传 id 时按顺序同步所有启用的连接器 */
export async function 同步连接器(
  id?: string,
  嵌入?: 知识嵌入器 | null,
  摘要器?: 摘要器 | null
): Promise<知识同步状态[]> {
  if (id) {
    const 连接器 = 取连接器(id)
    if (!连接器) throw new Error('连接器不存在')
    return [await 启动一个(连接器, 嵌入, 摘要器)]
  }
  const 启用 = 列连接器().filter((项) => 项.启用)
  const 结果: 知识同步状态[] = []
  for (const 连接器 of 启用) 结果.push(await 启动一个(连接器, 嵌入, 摘要器))
  return 结果
}

/** 后台定时同步：每 30 秒检查一次，距离上次同步超过连接器间隔才执行 */
export function 启动连接器定时同步(
  取得嵌入器: () => Promise<知识嵌入器 | null>,
  取得摘要器?: () => Promise<摘要器 | null>
): void {
  if (定时器) return
  定时器 = setInterval(() => {
    void (async () => {
      const 现在 = Date.now()
      for (const 连接器 of 列连接器()) {
        if (!连接器.启用 || 同步中.has(连接器.id)) continue
        const 间隔 = Math.max(60, Number(连接器.配置.interval || 300)) * 1000
        if (连接器.上次同步 && 现在 - 连接器.上次同步 < 间隔) continue
        try {
          const 嵌入 = await 取得嵌入器()
          const 摘要器 = 取得摘要器 ? await 取得摘要器() : null
          await 启动一个(连接器, 嵌入, 摘要器)
        } catch {
          // 单个连接器失败已写入状态，不阻断下一个
        }
      }
    })()
  }, 30_000)
  定时器.unref?.()
}

export function 停止连接器定时同步(): void {
  if (定时器) clearInterval(定时器)
  定时器 = null
}

export { 类型名 }
