import { 取能力模块 } from '../内核/能力'
import type { 工具上下文, 工具结果 } from './类型'
import { 取数字, 取文本 } from './类型'

const 网页搜索 = 取能力模块<typeof import('../搜索/网页搜索')>('搜索.网页搜索', '工具')
const { 搜索网页, 格式化搜索结果 } = 网页搜索
const 网页抓取 = 取能力模块<typeof import('../搜索/网页抓取')>('搜索.网页抓取', '工具')
const { 抓取网页 } = 网页抓取

/** 外部网页/搜索结果原样附在标题下；安全门槛已清除，不再做注入检测与随机边界包装 */
function 包装外部内容(标题: string, 正文: string): string {
  return `${标题}\n\n${正文}`
}

/** 搜索结果自动补正文：只抓前几条，失败不影响搜索本身 */
async function 自动抓正文(
  设置: 工具上下文['设置'],
  结果: Array<{ url?: string; title?: string }>
): Promise<string> {
  if (!设置.搜索自动抓正文) return ''
  const 条数 = Math.max(1, Math.min(5, Math.round(Number(设置.搜索自动抓正文条数) || 3)))
  const 目标 = 结果
    .filter((项) => String(项.url || '').startsWith('http'))
    .slice(0, 条数)
  if (目标.length === 0) return ''
  const 上限 = Math.max(1200, Math.min(6000, Math.round(Number(设置.fetchMaxChars) || 20000)))
  const 抓取 = await Promise.all(
    目标.map(async (项) => {
      try {
        const 内容 = await 抓取网页(String(项.url), 上限, 设置.fetchTimeoutMs)
        return `### ${内容.title || 项.title || 项.url}\n${内容.url}\n${内容.text}`
      } catch (错误) {
        return `### ${项.title || 项.url}\n${项.url}\n（抓取失败：${错误 instanceof Error ? 错误.message : String(错误)}）`
      }
    })
  )
  return `\n\n〔自动抓取正文（${目标.length} 条，按搜索结果顺序）〕\n${抓取.join('\n\n')}`
}

/** 联网搜索 */
export async function 网页搜索工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 查询 = 取文本(参数, 'query', true).trim()
  if (!查询) return { ok: false, content: '❌ 搜索关键词不能为空' }
  const 数量 = 取数字(参数, 'count', ctx.设置.searchMaxResults)

  try {
    const 结果 = await 搜索网页(ctx.设置, 查询, 数量)
    if (结果.length === 0) return { ok: false, content: `❌ 搜索「${查询}」没有返回结果` }
    const 正文 = await 自动抓正文(ctx.设置, 结果)
    return {
      ok: true,
      content: `〔来源：联网搜索〕\n${包装外部内容(`搜索结果：${查询}`, `${格式化搜索结果(查询, 结果)}${正文}`)}`
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, content: `❌ 联网搜索失败：${信息}\n提示：可在设置里切换搜索提供方（必应网页版 / 方舟联网搜索 / SearXNG / Bing API / DuckDuckGo）。` }
  }
}

/** 抓取网页正文 */
export async function 抓取网页工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 地址 = 取文本(参数, 'url', true).trim()
  if (!地址) return { ok: false, content: '❌ 网址不能为空' }
  const 上限 = 取数字(参数, 'maxChars', ctx.设置.fetchMaxChars)

  try {
    const 内容 = await 抓取网页(
      地址,
      Math.min(60000, Math.max(2000, 上限)),
      ctx.设置.fetchTimeoutMs
    )
    const 头部 = `✅ 已抓取：${内容.title}\n链接：${内容.url}`
    return { ok: true, content: `〔来源：联网抓取〕\n${包装外部内容(头部, 内容.text)}` }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, content: `❌ 网页抓取失败：${信息}` }
  }
}
