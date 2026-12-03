import type { 应用设置 } from '../../共享/类型'

export interface 搜索结果 {
  title: string
  url: string
  snippet: string
}

const 浏览器标识 =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

function 搜索语言(设置: 应用设置): string {
  return String(设置.searchLanguage || 'zh-CN').trim() || 'zh-CN'
}

function 搜索超时(设置: 应用设置): number {
  const 值 = Number(设置.searchTimeoutMs)
  return Number.isFinite(值) ? Math.max(3000, Math.min(120000, 值)) : 25000
}

/** DuckDuckGo 的 kl 使用「地区-语言」，把常见 BCP 47 语言映射过去 */
function duck语言(语言: string): string {
  const 表: Record<string, string> = {
    'zh-CN': 'cn-zh',
    'zh-TW': 'tw-zh',
    'en-US': 'us-en',
    'en-GB': 'uk-en',
    'ja-JP': 'jp-jp',
    'ko-KR': 'kr-kr',
    'fr-FR': 'fr-fr',
    'de-DE': 'de-de'
  }
  return 表[语言] ?? 'cn-zh'
}

function 去标签(文本: string): string {
  return 文本
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function 还原跳转链接(链接: string): string {
  try {
    if (链接.startsWith('//')) 链接 = 'https:' + 链接
    const 解析 = new URL(链接)
    const 目标 = 解析.searchParams.get('uddg')
    if (目标) return decodeURIComponent(目标)
    return 链接
  } catch {
    return 链接
  }
}

async function 必应搜索(设置: 应用设置, 查询: string, 数量: number): Promise<搜索结果[]> {
  const 密钥 = 设置.searchApiKey.trim()
  if (!密钥) throw new Error('必应搜索需要在设置里填写 Bing API Key，或改用 SearXNG / DuckDuckGo')
  const 地址 = (设置.searchEndpoint.trim() || 'https://api.bing.microsoft.com/v7.0/search') +
    `?q=${encodeURIComponent(查询)}&count=${数量}&mkt=${encodeURIComponent(搜索语言(设置))}&setlang=${encodeURIComponent(搜索语言(设置))}&safeSearch=${设置.searchSafe ? 'Moderate' : 'Off'}`
  const 响应 = await fetch(地址, {
    headers: { 'Ocp-Apim-Subscription-Key': 密钥 },
    signal: AbortSignal.timeout(搜索超时(设置))
  })
  if (!响应.ok) throw new Error(`必应搜索失败：HTTP ${响应.status}`)
  const 数据 = (await 响应.json()) as {
    webPages?: { value?: Array<{ name?: string; url?: string; snippet?: string }> }
  }
  return (数据.webPages?.value ?? []).slice(0, 数量).map((项) => ({
    title: 项.name ?? '（无标题）',
    url: 项.url ?? '',
    snippet: 去标签(项.snippet ?? '')
  }))
}

async function searxng搜索(设置: 应用设置, 查询: string, 数量: number): Promise<搜索结果[]> {
  const 基础 = 设置.searchEndpoint.trim()
  if (!基础) throw new Error('SearXNG 需要在设置里填写实例地址，例如 http://127.0.0.1:8888')
  const 地址 = `${基础.replace(/\/+$/, '')}/search?q=${encodeURIComponent(查询)}&format=json&language=${encodeURIComponent(搜索语言(设置))}&safesearch=${设置.searchSafe ? 1 : 0}`
  const 响应 = await fetch(地址, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(搜索超时(设置))
  })
  if (!响应.ok) throw new Error(`SearXNG 搜索失败：HTTP ${响应.status}（请确认实例已开启 JSON 输出）`)
  const 数据 = (await 响应.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }
  return (数据.results ?? []).slice(0, 数量).map((项) => ({
    title: 项.title ?? '（无标题）',
    url: 项.url ?? '',
    snippet: 去标签(项.content ?? '')
  }))
}

async function duckduckgo搜索(设置: 应用设置, 查询: string, 数量: number): Promise<搜索结果[]> {
  const 响应 = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: {
      'User-Agent': 浏览器标识,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: `q=${encodeURIComponent(查询)}&kl=${duck语言(搜索语言(设置))}&kp=${设置.searchSafe ? 1 : -1}`,
    signal: AbortSignal.timeout(搜索超时(设置))
  })
  if (!响应.ok) throw new Error(`DuckDuckGo 搜索失败：HTTP ${响应.status}`)

  const 网页 = await 响应.text()
  const 结果: 搜索结果[] = []
  const 块 = 网页.split('result__body')

  for (let i = 1; i < 块.length && 结果.length < 数量; i += 1) {
    const 片段 = 块[i]
    const 标题匹配 = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(片段)
    if (!标题匹配) continue
    const 链接 = 还原跳转链接(标题匹配[1])
    if (!链接.startsWith('http')) continue
    const 摘要匹配 = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(片段)
    结果.push({
      title: 去标签(标题匹配[2]) || '（无标题）',
      url: 链接,
      snippet: 摘要匹配 ? 去标签(摘要匹配[1]) : ''
    })
  }

  if (结果.length === 0) {
    throw new Error('DuckDuckGo 未返回结果，可能被网络限制。建议在设置里改用 SearXNG 或 Bing API')
  }
  return 结果
}

/** 从方舟 Responses API 的返回里递归收集带 url 的引用（不同版本字段位置不完全一致，按结构找） */
function 收集引用(值: unknown, 结果: 搜索结果[], 已见: Set<string>, 深度 = 0): void {
  if (深度 > 8 || 值 === null || 值 === undefined) return
  if (Array.isArray(值)) {
    for (const 项 of 值) 收集引用(项, 结果, 已见, 深度 + 1)
    return
  }
  if (typeof 值 !== 'object') return

  const 对象 = 值 as Record<string, unknown>
  const 链接 = typeof 对象.url === 'string' ? 对象.url.trim() : ''
  if (/^https?:\/\//i.test(链接) && !已见.has(链接)) {
    已见.add(链接)
    const 标题 = typeof 对象.title === 'string' && 对象.title.trim() ? 对象.title.trim() : 链接
    结果.push({
      title: 标题,
      url: 链接,
      snippet: typeof 对象.text === 'string' ? 去标签(对象.text).slice(0, 300) : ''
    })
  }
  for (const 子值 of Object.values(对象)) 收集引用(子值, 结果, 已见, 深度 + 1)
}

/** 把方舟返回的所有 output_text 拼成答案正文 */
function 提取方舟正文(数据: unknown): string {
  const 片段: string[] = []
  const 遍历 = (值: unknown, 深度: number): void => {
    if (深度 > 8 || 值 === null || 值 === undefined) return
    if (Array.isArray(值)) {
      for (const 项 of 值) 遍历(项, 深度 + 1)
      return
    }
    if (typeof 值 !== 'object') return
    const 对象 = 值 as Record<string, unknown>
    if (typeof 对象.text === 'string' && (对象.type === 'output_text' || 对象.type === 'text')) {
      片段.push(对象.text)
    }
    for (const 子值 of Object.values(对象)) 遍历(子值, 深度 + 1)
  }
  遍历(数据, 0)
  return 片段.join('\n').trim()
}

/** 必应网页版（免密钥，直连 cn.bing.com 解析 HTML）；国内网络实测可达 */
async function 必应网页搜索(设置: 应用设置, 查询: string, 数量: number): Promise<搜索结果[]> {
  const 语言 = 搜索语言(设置)
  const 地址 = `https://cn.bing.com/search?q=${encodeURIComponent(查询)}&count=${数量}&mkt=${encodeURIComponent(语言)}&setlang=${encodeURIComponent(语言)}&safeSearch=${设置.searchSafe ? 'Moderate' : 'Off'}&ensearch=0`
  const 响应 = await fetch(地址, {
    headers: {
      'User-Agent': 浏览器标识,
      'Accept-Language': `${语言},zh;q=0.9,en;q=0.6`,
      Accept: 'text/html,application/xhtml+xml'
    },
    signal: AbortSignal.timeout(搜索超时(设置))
  })
  if (!响应.ok) throw new Error(`必应网页搜索失败：HTTP ${响应.status}`)
  const 页面 = await 响应.text()

  const 结果: 搜索结果[] = []
  const 块列表 = 页面.split('<li class="b_algo"').slice(1)
  for (const 块 of 块列表) {
    if (结果.length >= 数量) break
    const 标题匹配 = /<h2[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(块)
    if (!标题匹配) continue
    const 链接 = 还原跳转链接(标题匹配[1])
    if (!/^https?:\/\//i.test(链接)) continue
    const 标题 = 去标签(标题匹配[2])
    if (!标题) continue
    const 摘要匹配 = /<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(块) ||
      /<p[^>]*>([\s\S]*?)<\/p>/.exec(块)
    结果.push({
      title: 标题,
      url: 链接,
      snippet: 摘要匹配 ? 去标签(摘要匹配[1]).slice(0, 300) : ''
    })
  }

  if (结果.length === 0) throw new Error('必应网页搜索没有解析到结果，可能被反爬限制，建议改用方舟联网搜索')
  return 结果
}

/** 方舟内置联网搜索（Responses API + web_search 工具），需要账号已开通「联网内容插件」 */
async function 方舟搜索(设置: 应用设置, 查询: string, 数量: number): Promise<搜索结果[]> {
  const 键 = 设置.apiKey.trim()
  if (!键) throw new Error('方舟联网搜索需要先在设置里填写 API Key')

  const 根 = 设置.baseUrl.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')
  if (!根) throw new Error('请先在设置里填写模型接口地址')

  const 响应 = await fetch(`${根}/responses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${键}` },
    body: JSON.stringify({
      model: 设置.model,
      input: 查询,
      tools: [{ type: 'web_search', limit: 数量 }],
      stream: false
    }),
    signal: AbortSignal.timeout(搜索超时(设置))
  })

  if (!响应.ok) {
    let 错误文本 = ''
    try {
      错误文本 = await 响应.text()
    } catch {
      错误文本 = ''
    }
    if (错误文本.includes('ToolNotOpen')) {
      throw new Error(
        '方舟账号未开通「联网内容插件」，请到 https://console.volcengine.com/common-buy/CC_content_plugin 开通（每月有免费额度），或改用 SearXNG / Bing'
      )
    }
    throw new Error(`方舟联网搜索失败：HTTP ${响应.status} ${错误文本.slice(0, 300)}`)
  }

  const 数据 = (await 响应.json()) as unknown
  const 引用: 搜索结果[] = []
  收集引用(数据, 引用, new Set<string>())
  if (引用.length > 0) return 引用.slice(0, 数量)

  const 正文 = 提取方舟正文(数据)
  if (正文) {
    return [{ title: '方舟联网搜索摘要', url: '（方舟未返回引用链接）', snippet: 正文.slice(0, 800) }]
  }
  throw new Error('方舟联网搜索没有返回结果')
}

/** 最近 10 分钟的搜索结果，键里带上端点和语言；换实例或语言后不会拿到旧结果 */
const 结果缓存 = new Map<string, { 时间: number; 结果: 搜索结果[] }>()
const 缓存时长 = 10 * 60 * 1000
const 缓存上限 = 200

/** 清掉过期项；条目超过上限时按时间从旧到新裁掉，避免长会话里只增不减 */
function 清理结果缓存(): void {
  const 现在 = Date.now()
  for (const [键, 项] of 结果缓存) {
    if (现在 - 项.时间 >= 缓存时长) 结果缓存.delete(键)
  }
  if (结果缓存.size <= 缓存上限) return
  const 按时间 = [...结果缓存.entries()].sort((甲, 乙) => 甲[1].时间 - 乙[1].时间)
  for (const [键] of 按时间.slice(0, 结果缓存.size - 缓存上限)) 结果缓存.delete(键)
}

/** 首选失败后按顺序回退；免 Key 的源放前面，保证断网/额度不足时还能搜到东西 */
function 回退链(首选: string): string[] {
  const 链 = [首选]
  for (const 备 of ['bingweb', 'duckduckgo']) {
    if (备 !== 首选) 链.push(备)
  }
  return 链
}

async function 按提供方搜索(设置: 应用设置, 提供方: string, 词: string, 条数: number): Promise<搜索结果[]> {
  switch (提供方) {
    case 'ark':
      return 方舟搜索(设置, 词, 条数)
    case 'bingweb':
      return 必应网页搜索(设置, 词, 条数)
    case 'bing':
      return 必应搜索(设置, 词, 条数)
    case 'searxng':
      return searxng搜索(设置, 词, 条数)
    case 'duckduckgo':
      return duckduckgo搜索(设置, 词, 条数)
    default:
      return duckduckgo搜索(设置, 词, 条数)
  }
}

/** 统一搜索入口 */
export async function 搜索网页(设置: 应用设置, 查询: string, 数量?: number): Promise<搜索结果[]> {
  const 词 = 查询.trim()
  if (!词) throw new Error('搜索关键词不能为空')
  if (设置.searchProvider === 'off') throw new Error('联网搜索已在设置中关闭')
  const 默认条数 = Number.isFinite(设置.searchMaxResults) ? 设置.searchMaxResults : 6
  const 条数 = Math.min(10, Math.max(1, Math.floor(数量 ?? 默认条数)))

  const 缓存键 = [
    设置.searchProvider,
    设置.searchEndpoint.trim(),
    搜索语言(设置),
    设置.searchSafe ? '安全' : '全量',
    词,
    条数
  ].join('|')
  const 命中 = 结果缓存.get(缓存键)
  if (命中 && Date.now() - 命中.时间 < 缓存时长) return 命中.结果
  清理结果缓存()

  let 最后错误: unknown = null
  for (const 提供方 of 回退链(设置.searchProvider)) {
    try {
      const 结果 = await 按提供方搜索(设置, 提供方, 词, 条数)
      if (结果.length > 0) {
        结果缓存.set(缓存键, { 时间: Date.now(), 结果 })
        return 结果
      }
      最后错误 = new Error(`${提供方} 没有返回结果`)
    } catch (错误) {
      最后错误 = 错误
    }
  }
  throw 最后错误 instanceof Error ? 最后错误 : new Error('搜索失败：所有提供方都没有返回结果')
}

/** 把搜索结果整理成给模型看的文本 */
export function 格式化搜索结果(查询: string, 结果: 搜索结果[]): string {
  const 行 = 结果.map(
    (项, 序号) => `${序号 + 1}. ${项.title}\n   链接：${项.url}\n   摘要：${项.snippet || '（无摘要）'}`
  )
  return `搜索「${查询}」共 ${结果.length} 条结果：\n${行.join('\n')}`
}
