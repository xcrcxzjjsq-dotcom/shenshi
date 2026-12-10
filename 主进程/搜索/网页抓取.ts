import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'

const 浏览器标识 =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

/** 抓取时使用的响应包装：字段与 fetch Response 足够接近，便于复用读取上限逻辑 */
interface 抓取响应 {
  url: string
  status: number
  ok: boolean
  headers: Headers
  body: ReadableStream<Uint8Array> | null
  text: () => Promise<string>
}

export interface 网页内容 {
  url: string
  title: string
  text: string
  truncated: boolean
}

function 实体解码(文本: string): string {
  const 映射: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&hellip;': '…',
    '&mdash;': '—'
  }
  return 文本
    .replace(/&[a-z]+;|&#\d+;/gi, (匹配) => {
      if (映射[匹配]) return 映射[匹配]
      const 数字 = /^&#(\d+);$/.exec(匹配)
      if (数字) {
        const 码点 = Number(数字[1])
        return Number.isFinite(码点) ? String.fromCharCode(码点) : 匹配
      }
      return 匹配
    })
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function 网页转文本(网页: string): { 标题: string; 正文: string } {
  const 标题匹配 = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(网页)
  const 标题 = 标题匹配 ? 标题匹配[1].replace(/\s+/g, ' ').trim() : ''

  const 正文 = 网页
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d|section|article)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<h(\d)[^>]*>/gi, '\n# ')
    .replace(/<[^>]+>/g, ' ')

  return { 标题, 正文: 实体解码(正文) }
}

/** 单次抓取允许读取的响应体上限：超出直接中断，避免一个大文件把主进程内存顶满 */
const 响应体上限 = 5 * 1024 * 1024

/** 云厂商元数据地址，属于典型的 SSRF 目标，直接拒绝 */
function 是元数据地址(主机: string): boolean {
  return 主机.toLowerCase() === '169.254.169.254'
}

/** 本机 / 私网 / 链路本地地址：模型被诱导时最容易拿去探测内网，一并拒绝 */
function 是私网主机(主机: string): boolean {
  const 原文 = 主机.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!原文) return true
  if (原文 === 'localhost' || 原文.endsWith('.localhost') || 原文 === 'localhost.localdomain') return true

  // IPv6：回环、唯一本地地址（fc00::/7）、链路本地（fe80::/10）、IPv4 映射地址
  if (原文.includes(':')) {
    if (原文 === '::1' || 原文 === '::') return true
    if (/^f[cd][0-9a-f]{2}:/.test(原文)) return true
    if (/^fe[89ab][0-9a-f]:/.test(原文)) return true
    const 映射 = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(原文)
    if (映射) return 是私网IPv4(映射[1])
    return false
  }

  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(原文)) return 是私网IPv4(原文)
  return false
}

function 是私网IPv4(地址: string): boolean {
  const 段 = 地址.split('.').map((项) => Number(项))
  if (段.length !== 4 || 段.some((项) => !Number.isFinite(项) || 项 < 0 || 项 > 255)) return true
  const [a, b] = 段
  if (a === 0 || a === 127) return true
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

/** 判断一个网址是否指向本机或内网（仅用于字面检查，不能替代 DNS 解析） */
function 是内网网址(网址: string): boolean {
  try {
    return 是私网主机(new URL(网址).hostname)
  } catch {
    return true
  }
}

interface 安全地址 {
  网址: URL
  ip: string
  family: 4 | 6
}

/**
 * 解析域名的全部 A/AAAA 记录。只要任意一条记录落在本机/私网/链路本地，
 * 就拒绝整个域名，避免攻击者用多记录 DNS 或 DNS rebinding 混入内网地址。
 */
async function 解析安全地址(网址: URL, 允许内网 = false): Promise<安全地址> {
  const 主机 = 网址.hostname.replace(/^\[|\]$/g, '')
  if (!主机) throw new Error('网址缺少主机名')
  if (!允许内网 && 是私网主机(主机)) {
    throw new Error(`拒绝抓取本机或内网地址（${主机}），避免被诱导探测内网服务`)
  }

  let 记录: Array<{ address: string; family: number }>
  try {
    记录 = await dns.lookup(主机, { all: true, verbatim: true })
  } catch (错误) {
    throw new Error(`域名解析失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  if (记录.length === 0) throw new Error(`域名没有可用的 A/AAAA 记录（${主机}）`)

  for (const 项 of 记录) {
    if (!允许内网 && 是私网主机(项.address)) {
      throw new Error(`域名 ${主机} 解析到了本机或内网地址（${项.address}），已拒绝抓取`)
    }
  }
  const 首选 = 记录[0]
  return { 网址, ip: 首选.address, family: 首选.family === 6 ? 6 : 4 }
}

/** 把 Node 的 IncomingMessage 包装成与 fetch Response 接近的对象 */
function 包装响应(网址: URL, 原始: http.IncomingMessage): 抓取响应 {
  const 头 = new Headers()
  for (const [键, 值] of Object.entries(原始.headers)) {
    if (Array.isArray(值)) 值.forEach((项) => 头.append(键, 项))
    else if (值 !== undefined) 头.set(键, String(值))
  }
  const 状态 = 原始.statusCode ?? 0
  const 体 = Readable.toWeb(原始) as unknown as ReadableStream<Uint8Array>
  return {
    url: 网址.toString(),
    status: 状态,
    ok: 状态 >= 200 && 状态 < 300,
    headers: 头,
    body: 体,
    text: async () => {
      let 文本 = ''
      for await (const 块 of 原始) 文本 += Buffer.isBuffer(块) ? 块.toString('utf-8') : String(块)
      return 文本
    }
  }
}

/** 连接已校验的 IP，但保留原始 Host/SNI，避免二次 DNS 解析被 rebinding */
function 请求一次(网址: URL, 安全: 安全地址, 超时毫秒: number): Promise<抓取响应> {
  return new Promise((解决, 拒绝) => {
    const 是HTTPS = 网址.protocol === 'https:'
    const 模块 = 是HTTPS ? https : http
    const 请求 = 模块.request(
      {
        protocol: 网址.protocol,
        hostname: 安全.ip,
        family: 安全.family,
        port: 网址.port || undefined,
        path: `${网址.pathname || '/'}${网址.search}`,
        method: 'GET',
        headers: {
          Host: 网址.host,
          'User-Agent': 浏览器标识,
          Accept: 'text/html,application/json,text/plain,*/*',
          'Accept-Encoding': 'identity'
        },
        servername: 是HTTPS ? 网址.hostname : undefined,
        signal: AbortSignal.timeout(Math.max(3000, Math.min(120000, 超时毫秒)))
      },
      (原始) => {
        解决(包装响应(网址, 原始))
      }
    )
    请求.on('error', 拒绝)
    请求.end()
  })
}

/** 手动跟随最多 5 次重定向，每一跳都重新解析并校验 IP */
async function 请求网页(起始: URL, 超时毫秒: number, 允许内网 = false): Promise<{ 响应: 抓取响应; 最终网址: URL }> {
  let 当前 = 起始
  for (let 跳 = 0; 跳 <= 5; 跳 += 1) {
    const 安全 = await 解析安全地址(当前, 允许内网)
    const 响应 = await 请求一次(当前, 安全, 超时毫秒)
    const 跳转码 = [301, 302, 303, 307, 308].includes(响应.status)
    if (!跳转码) return { 响应, 最终网址: 当前 }

    const 位置 = 响应.headers.get('location')
    if (!位置) return { 响应, 最终网址: 当前 }
    try {
      await 响应.body?.cancel()
    } catch {
      // 取消失败不影响后续重定向
    }
    if (跳 === 5) throw new Error('网页重定向次数过多（超过 5 次）')
    const 下一个 = new URL(位置, 当前)
    if (下一个.protocol !== 'http:' && 下一个.protocol !== 'https:') {
      throw new Error('网页重定向到了非 http / https 地址')
    }
    当前 = 下一个
  }
  throw new Error('网页重定向次数过多（超过 5 次）')
}

/** 读取响应体，超过上限就停止并抛出可识别错误 */
async function 读取受限文本(响应: 抓取响应): Promise<{ 文本: string; 超限: boolean }> {
  const 长度头 = Number(响应.headers.get('content-length') ?? '')
  if (Number.isFinite(长度头) && 长度头 > 响应体上限) {
    throw new Error(`响应体过大（${(长度头 / 1024 / 1024).toFixed(1)} MB），超过 5 MB 抓取上限`)
  }
  if (!响应.body) {
    const 文本 = await 响应.text()
    return { 文本: 文本.slice(0, 响应体上限), 超限: 文本.length > 响应体上限 }
  }

  const 读取器 = 响应.body.getReader()
  const 解码器 = new TextDecoder('utf-8')
  let 文本 = ''
  let 已读字节 = 0

  while (true) {
    const { done, value } = await 读取器.read()
    if (done) break
    已读字节 += value.byteLength
    if (已读字节 > 响应体上限) {
      try {
        await 读取器.cancel()
      } catch {
        // 取消失败不影响结论
      }
      throw new Error('响应体超过 5 MB，已中断抓取（可用 maxChars 控制返回字符数，但源文件本身过大）')
    }
    文本 += 解码器.decode(value, { stream: true })
  }
  文本 += 解码器.decode()
  return { 文本, 超限: false }
}

/** 统一校验协议、元数据地址和字面内网地址 */
function 校验网址(地址: string, 允许内网 = false): URL {
  const 原文 = String(地址 || '').trim()
  if (!原文) throw new Error('网址不能为空')
  let 解析: URL
  try {
    解析 = new URL(原文)
  } catch {
    throw new Error('网址格式不正确，需要以 http:// 或 https:// 开头')
  }
  if (解析.protocol !== 'http:' && 解析.protocol !== 'https:') {
    throw new Error('只支持 http / https 协议的网址')
  }
  if (是元数据地址(解析.hostname)) {
    throw new Error('拒绝抓取云厂商元数据地址（169.254.169.254）')
  }
  if (!允许内网 && 是内网网址(解析.toString())) {
    throw new Error(`拒绝抓取本机或内网地址（${解析.hostname}），避免被诱导探测内网服务`)
  }
  return 解析
}

/** 抓取网页并转成可读文本 */
export async function 抓取网页(地址: string, 最大字符 = 20000, 超时毫秒 = 30000, 允许内网 = false): Promise<网页内容> {
  const 解析 = 校验网址(地址, 允许内网)
  const { 响应, 最终网址 } = await 请求网页(解析, 超时毫秒, 允许内网)

  if (!响应.ok) throw new Error(`抓取失败：HTTP ${响应.status}`)

  const 类型 = 响应.headers.get('content-type') ?? ''
  const { 文本: 原始 } = await 读取受限文本(响应)

  if (类型.includes('application/json')) {
    const 文本 = 原始.slice(0, 最大字符)
    return { url: 最终网址.toString(), title: '（JSON 内容）', text: 文本, truncated: 原始.length > 最大字符 }
  }

  if (
    !类型.includes('text/html') &&
    !类型.includes('text/plain') &&
    !类型.includes('text/markdown') &&
    !类型.includes('text/x-markdown')
  ) {
    throw new Error(`该链接不是网页文本（Content-Type：${类型 || '未知'}），无法阅读`)
  }

  const { 标题, 正文 } = 网页转文本(原始)
  const 截断 = 正文.length > 最大字符
  return {
    url: 最终网址.toString(),
    title: 标题 || '（无标题）',
    text: 截断 ? 正文.slice(0, 最大字符) + '\n\n……（正文过长已截断）' : 正文,
    truncated: 截断
  }
}

/** 抓取原始文本，不做 HTML 转纯文本；用于从网址导入技能等需要保留 Markdown 结构的场景 */
export async function 抓取原始文本(
  地址: string,
  最大字符 = 200000,
  超时毫秒 = 30000,
  允许内网 = false
): Promise<{ url: string; text: string; contentType: string; truncated: boolean }> {
  const 解析 = 校验网址(地址, 允许内网)
  const { 响应, 最终网址 } = await 请求网页(解析, 超时毫秒, 允许内网)
  if (!响应.ok) throw new Error(`抓取失败：HTTP ${响应.status}`)
  const 类型 = (响应.headers.get('content-type') ?? '').toLowerCase()
  const { 文本: 原始 } = await 读取受限文本(响应)
  if (类型.includes('text/html')) {
    throw new Error('这个地址返回的是 HTML 页面，不是技能 Markdown 原文；请填写 raw.githubusercontent.com 等直接返回 .md 的链接')
  }
  const 上限 = Math.max(1000, Math.min(1000000, Math.floor(最大字符)))
  const 截断 = 原始.length > 上限
  return {
    url: 最终网址.toString(),
    text: 截断 ? 原始.slice(0, 上限) : 原始,
    contentType: 类型,
    truncated: 截断
  }
}
