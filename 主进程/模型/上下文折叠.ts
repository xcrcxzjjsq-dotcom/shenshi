import crypto from 'node:crypto'
import type { 消息负载 } from './客户端'
import { 估算消息token, 估算文本token } from './token估算'

/**
 * 上下文折叠：把较早的完整轮次压成一段本机摘要，而不是整段丢掉。
 * 只做确定性抽取（用户问句首行 + 该轮最后一段正文 + 工具名），不额外花一次模型请求。
 * 折叠点只落在 user 消息之前，assistant(tool_calls) 与 tool 结果不会被拆散。
 */

export interface 折叠选项 {
  /** 会话 id；提供后才启用摘要缓存 */
  缓存键?: string
  启用缓存?: boolean
}

export interface 折叠结果 {
  列表: 消息负载[]
  折叠条数: number
  折叠前token: number
  折叠后token: number
  摘要token: number
  缓存命中: boolean
}

interface 缓存项 {
  at: number
  摘要: string
}

const 缓存上限 = 30
const 缓存有效毫秒 = 10 * 60 * 1000
const 摘要缓存 = new Map<string, 缓存项>()
let 缓存命中数 = 0
let 缓存未命中数 = 0

function 内容文本(内容: 消息负载['content']): string {
  if (typeof 内容 === 'string') return 内容
  if (!Array.isArray(内容)) return ''
  return 内容
    .filter((段): 段 is { type: 'text'; text: string } => 段.type === 'text')
    .map((段) => 段.text)
    .join('\n')
}

function 首行(文本: string, 上限: number): string {
  const 清理 = String(文本 || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (清理.length <= 上限) return 清理
  return `${清理.slice(0, 上限)}…`
}

/** 把摘要裁到目标 token；保留标题，优先留下靠后的、较新的轮次要点 */
function 截断摘要(文本: string, 目标token: number): string {
  const 预算 = Math.max(80, 目标token)
  if (估算文本token(文本) <= 预算) return 文本
  const 行 = 文本.split('\n')
  const 头 = 行[0] || ''
  const 其余 = 行.slice(1)
  let 起点 = 其余.length
  let 结果 = `${头}\n……（更早折叠内容已截断）`
  for (let 序 = 其余.length - 1; 序 >= 0; 序 -= 1) {
    const 候选 = `${头}\n${其余.slice(序).join('\n')}`
    if (估算文本token(候选) > 预算) break
    起点 = 序
    结果 = 候选
  }
  return 起点 > 0 ? `${结果}\n……（更早折叠内容已截断）` : 结果
}

interface 轮摘要 {
  用户: string
  神识: string[]
  工具: string[]
}

/** 从前缀里抽出每一轮的问答骨架；只读正文，不拷贝大的工具结果 */
function 抽取轮次(前缀: 消息负载[]): 轮摘要[] {
  const 轮们: 轮摘要[] = []
  let 当前: 轮摘要 | null = null
  for (const 项 of 前缀) {
    if (项.role === 'user') {
      当前 = { 用户: 首行(内容文本(项.content), 90), 神识: [], 工具: [] }
      轮们.push(当前)
      continue
    }
    if (!当前) {
      当前 = { 用户: '（更早的上下文）', 神识: [], 工具: [] }
      轮们.push(当前)
    }
    if (项.role === 'assistant') {
      const 文本 = 内容文本(项.content)
      if (文本.trim()) 当前.神识.push(首行(文本, 120))
      for (const 调用 of 项.tool_calls ?? []) 当前.工具.push(调用.function.name)
    } else if (项.role === 'tool' && 项.name) {
      当前.工具.push(项.name)
    }
  }
  return 轮们.filter((项) => 项.用户 || 项.神识.length > 0 || 项.工具.length > 0)
}

function 生成摘要(前缀: 消息负载[], 目标token: number, 旧摘要 = ''): string {
  const 轮们 = 抽取轮次(前缀)
  const 总轮 = 轮们.length
  const 取轮 = 轮们.slice(-24)
  const 行: string[] = []
  if (总轮 > 取轮.length) 行.push(`（更早还有 ${总轮 - 取轮.length} 轮未展开）`)
  for (const 轮 of 取轮) {
    if (轮.用户) 行.push(`用户：${轮.用户}`)
    if (轮.神识.length > 0) 行.push(`神识：${轮.神识[轮.神识.length - 1]}`)
    const 工具 = [...new Set(轮.工具)]
    if (工具.length > 0) 行.push(`工具：${工具.slice(0, 6).join('、')}`)
  }
  const 头 = `【更早上下文已折叠 · ${前缀.length} 条消息】以下是较早轮次的要点，细节已省略；如需要细节请让用户重新提供。`
  // 已有摘要只保留要点行，避免第二次折叠时把旧标题又抄一遍
  const 旧要点 = 旧摘要.replace(/^【[^\n]*】[^\n]*\n?/, '').trim()
  const 旧段 = 旧要点 ? `此前摘要：${旧要点}` : ''
  return 截断摘要(`${头}\n${旧段}\n${行.join('\n')}`, 目标token)
}

function 缓存键(前缀: 消息负载[], 保留轮数: number, 目标token: number, 会话键: string, 旧摘要: string): string {
  const 指纹 = crypto.createHash('sha1').update(JSON.stringify(前缀)).digest('hex')
  const 旧指纹 = 旧摘要 ? crypto.createHash('sha1').update(旧摘要).digest('hex').slice(0, 12) : '空'
  return `${会话键}|${保留轮数}|${目标token}|${旧指纹}|${指纹}`
}

function 读缓存(键: string): string | null {
  const 项 = 摘要缓存.get(键)
  if (!项) return null
  if (Date.now() - 项.at > 缓存有效毫秒) {
    摘要缓存.delete(键)
    return null
  }
  摘要缓存.delete(键)
  摘要缓存.set(键, { ...项, at: Date.now() })
  缓存命中数 += 1
  return 项.摘要
}

function 写缓存(键: string, 摘要: string): void {
  if (摘要缓存.size >= 缓存上限) {
    const 最旧 = 摘要缓存.keys().next().value
    if (最旧) 摘要缓存.delete(最旧)
  }
  摘要缓存.set(键, { at: Date.now(), 摘要 })
}

export function 折叠缓存统计(): { 命中: number; 未命中: number; 条目: number } {
  return { 命中: 缓存命中数, 未命中: 缓存未命中数, 条目: 摘要缓存.size }
}

export function 清空折叠缓存(): void {
  摘要缓存.clear()
  缓存命中数 = 0
  缓存未命中数 = 0
}

/**
 * 仅当总 token 超过预算的 72% 且用户轮数多于「保留轮数」时才折叠。
 * 摘要写入系统消息末尾，剩余最近轮次原样保留；未触发时原样返回。
 */
export function 折叠上下文(
  负载: 消息负载[],
  预算: number,
  保留轮数 = 4,
  选项: 折叠选项 = {}
): 折叠结果 {
  const 折叠前token = 负载.reduce((和, 项) => 和 + 估算消息token(项), 0)
  const 原样: 折叠结果 = {
    列表: 负载,
    折叠条数: 0,
    折叠前token,
    折叠后token: 折叠前token,
    摘要token: 0,
    缓存命中: false
  }
  if (预算 <= 0 || 负载.length < 3) return 原样
  if (折叠前token <= Math.floor(预算 * 0.72)) return 原样

  const 系统 = 负载[0]?.role === 'system' ? 负载[0] : null
  const 起始 = 系统 ? 1 : 0
  const 其余 = 负载.slice(起始)
  const 用户位置 = 其余
    .map((项, 位置) => (项.role === 'user' ? 位置 : -1))
    .filter((位置) => 位置 >= 0)
  const 保留 = Math.max(1, Math.min(20, Math.round(保留轮数 || 4)))
  if (用户位置.length <= 保留) return 原样

  const 边界 = 用户位置[用户位置.length - 保留]
  if (边界 <= 0) return 原样
  const 前缀 = 其余.slice(0, 边界)
  const 保留段 = 其余.slice(边界)
  const 前缀token = 前缀.reduce((和, 项) => 和 + 估算消息token(项), 0)
  if (前缀token < 240) return 原样

  const 系统文本 = 系统 ? 内容文本(系统.content) : ''
  // 二次折叠时先把上一次的摘要摘出来，和新前缀一起重新压成一段，避免摘要重复堆在 system 里
  const 标记位置 = 系统文本.indexOf('【更早上下文已折叠')
  const 基础系统 = 标记位置 >= 0 ? 系统文本.slice(0, 标记位置).trimEnd() : 系统文本
  const 旧摘要 = 标记位置 >= 0 ? 系统文本.slice(标记位置) : ''

  const 目标token = Math.max(120, Math.min(2000, Math.floor(预算 * 0.12), Math.floor(前缀token * 0.4)))
  const 键 = 选项.缓存键 ? 缓存键(前缀, 保留, 目标token, 选项.缓存键, 旧摘要) : ''
  let 摘要 = ''
  let 命中 = false
  if (键 && 选项.启用缓存 !== false) {
    摘要 = 读缓存(键) ?? ''
    命中 = Boolean(摘要)
  }
  if (!摘要) {
    if (键 && 选项.启用缓存 !== false) 缓存未命中数 += 1
    摘要 = 生成摘要(前缀, 目标token, 旧摘要)
    if (键 && 选项.启用缓存 !== false) 写缓存(键, 摘要)
  }

  const 新系统: 消息负载 = 系统
    ? { ...系统, content: `${基础系统}${基础系统 ? '\n\n' : ''}${摘要}` }
    : { role: 'system', content: 摘要 }
  const 新列表 = [新系统, ...保留段]
  const 摘要token = 估算文本token(摘要)
  return {
    列表: 新列表,
    折叠条数: 前缀.length,
    折叠前token,
    折叠后token: 新列表.reduce((和, 项) => 和 + 估算消息token(项), 0),
    摘要token,
    缓存命中: 命中
  }
}
