import { 记录模型用量, 接口名 } from './用量仓库'
import { 估算输入token, 估算文本token } from '../模型/token估算'
import { 开始活跃请求 } from '../模型/实时负载'
import { 记录响应额度 } from '../模型/额度快照'
import { 网关续传地址, 续接回放, SSE解析器, 解析事件序号, type SSE事件 } from './流式续传'
import type { 工具调用请求 } from '../../共享/类型'

export type 消息内容 =
  | string
  | null
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>

export interface 消息负载 {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: 消息内容
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
  name?: string
}

export type 补全事件 =
  | { type: 'content'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool_call'; calls: 工具调用请求[] }
  | { type: 'status'; text: string }
  | { type: '推理'; 标签: '缓存' | '路由'; 说明: string }
  | {
      type: 'usage'
      usage: { promptTokens: number; completionTokens: number; totalTokens: number; estimated: boolean }
      partial?: boolean
    }

/** 可安全展示给用户的请求错误；限流错误保留可重试标记 */
export class 模型请求错误 extends Error {
  readonly 状态码: number
  readonly 可重试: boolean

  constructor(消息: string, 状态码 = 0, 可重试 = false) {
    super(消息)
    this.name = '模型请求错误'
    this.状态码 = 状态码
    this.可重试 = 可重试
  }
}

/** 一次请求解析后的目标；由服务层按模型注册表算出 */
export interface 请求目标 {
  baseUrl: string
  模型: string
  /** 聊天路径；留空走 /chat/completions */
  路径: string
  头: Record<string, string>
  本地: boolean
  供应商id: string
  模型id: string
  温度: number
  思考强度: '低' | '中' | '高'
  空闲超时毫秒?: number
  /** 该目标是否为本机自有网关；是则附加会话头并读取路由响应头 */
  网关?: boolean
}

export function 补全地址(baseUrl: string, 自定义路径 = ''): string {
  const 原文 = String(baseUrl || '').trim()
  if (!原文) throw new Error('模型没有可用的接口地址')
  const 去尾 = 原文.replace(/\/+$/, '')
  const 路径 = String(自定义路径 || '').trim()
  if (路径) {
    if (/^https?:\/\//i.test(路径)) return 路径
    return `${去尾}/${路径.replace(/^\/+/, '')}`
  }
  if (/\/chat\/completions$/i.test(去尾)) return 去尾
  return 去尾 + '/chat/completions'
}

export function 补全模型列表地址(baseUrl: string, 自定义路径 = ''): string {
  const 原文 = String(baseUrl || '').trim()
  if (!原文) throw new Error('模型没有可用的接口地址')
  const 去尾 = 原文.replace(/\/+$/, '')
  const 路径 = String(自定义路径 || '').trim()
  if (路径) {
    if (/^https?:\/\//i.test(路径)) return 路径
    return `${去尾}/${路径.replace(/^\/+/, '')}`
  }
  if (/\/models$/i.test(去尾)) return 去尾
  return 去尾 + '/models'
}

function 可重试状态(状态: number): boolean {
  return 状态 === 429 || 状态 === 408 || 状态 === 425 || 状态 === 500 || 状态 === 502 || 状态 === 503 || 状态 === 504
}

function 可重试文本(文本: string): boolean {
  return /429|rate limit|too many requests|resource_exhausted|限流|请求过多|频率/i.test(文本)
}

function 额度耗尽(文本: string): boolean {
  return /insufficient_quota|quota exceeded|quota_exhausted|billing|balance|余额不足|额度(?:已)?用尽|额度不足|欠费/i.test(
    文本
  )
}

function 等待毫秒(响应: Response | null, 第几次: number): number {
  const 头 = 响应?.headers
  const 原值 =
    头?.get('retry-after') ??
    头?.get('x-ratelimit-reset-after') ??
    头?.get('x-ratelimit-reset-tokens') ??
    头?.get('x-ratelimit-reset-requests') ??
    ''
  if (原值) {
    const 秒 = Number(原值)
    if (Number.isFinite(秒) && 秒 >= 0) return Math.min(90000, Math.max(500, 秒 * 1000))
    const 毫秒 = /^(\d+(?:\.\d+)?)ms$/i.exec(原值)
    if (毫秒) return Math.min(90000, Math.max(500, Number(毫秒[1])))
    const 日期 = Date.parse(原值)
    if (Number.isFinite(日期)) return Math.min(90000, Math.max(500, 日期 - Date.now()))
  }
  const 指数 = Math.min(16000, 1000 * 2 ** Math.max(0, 第几次 - 1))
  return 指数 + Math.floor(Math.random() * 350)
}

function 可中止等待(毫秒: number, 信号?: AbortSignal): Promise<void> {
  return new Promise((解决, 拒绝) => {
    if (信号?.aborted) {
      拒绝(new Error('已停止生成'))
      return
    }
    const 计时 = setTimeout(() => {
      信号?.removeEventListener('abort', 中止)
      解决()
    }, 毫秒)
    const 中止 = () => {
      clearTimeout(计时)
      拒绝(new Error('已停止生成'))
    }
    信号?.addEventListener('abort', 中止, { once: true })
  })
}

interface 用量字段 {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

interface 流片段 {
  error?: { message?: string }
  usage?: 用量字段
  choices?: Array<{
    delta?: {
      content?: string
      reasoning_content?: string
      reasoning?: string
      tool_calls?: Array<{
        index?: number
        id?: string
        function?: { name?: string; arguments?: string }
      }>
    }
    message?: { tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }> }
  }>
}

function 解析用量(值: 用量字段 | undefined): { promptTokens: number; completionTokens: number; totalTokens: number } | null {
  if (!值) return null
  const 输入 = Number(值.prompt_tokens)
  const 输出 = Number(值.completion_tokens)
  const 总 = Number(值.total_tokens)
  if (!Number.isFinite(输入) && !Number.isFinite(输出) && !Number.isFinite(总)) return null
  const 输入数 = Number.isFinite(输入) ? Math.max(0, 输入) : 0
  const 输出数 = Number.isFinite(输出) ? Math.max(0, 输出) : 0
  return { promptTokens: 输入数, completionTokens: 输出数, totalTokens: Number.isFinite(总) ? 总 : 输入数 + 输出数 }
}

async function 读取错误(响应: Response): Promise<string> {
  let 文本 = ''
  try {
    文本 = await 响应.text()
  } catch {
    文本 = ''
  }
  let 服务端消息 = ''
  try {
    const 对象 = JSON.parse(文本) as { error?: { message?: string }; message?: string }
    服务端消息 = String(对象.error?.message ?? 对象.message ?? '')
  } catch {
    // 非 JSON 错误体按原文处理
  }
  if (响应.status === 429 && 额度耗尽(`${服务端消息} ${文本.slice(0, 160)}`)) {
    return `模型账号额度或余额已耗尽（HTTP 429）：${服务端消息 || 文本.slice(0, 240)}。请等待额度重置、充值，或更换凭据。`
  }
  if (响应.status === 429) {
    return `模型服务限流（HTTP 429）：${服务端消息 || 文本.slice(0, 240) || '请求过于频繁'}`
  }
  if (响应.status === 401 || 响应.status === 403) {
    return `模型接口鉴权失败（HTTP ${响应.status}）：请检查凭据是否有效`
  }
  return `模型接口返回 ${响应.status} ${响应.statusText}${文本 ? `：${文本.slice(0, 400)}` : ''}`
}

/** 空闲超时：收到数据就续期，长回答不会被整轮硬超时误杀 */
function 创建空闲超时(空闲毫秒: number): { signal: AbortSignal; 触摸: () => void; 已超时: () => boolean; 释放: () => void } {
  const 控制器 = new AbortController()
  let 计时: ReturnType<typeof setTimeout> | null = null
  let 超时 = false
  const 重置 = (): void => {
    if (超时) return
    if (计时) clearTimeout(计时)
    计时 = setTimeout(() => {
      超时 = true
      控制器.abort()
    }, 空闲毫秒)
    计时.unref?.()
  }
  重置()
  return {
    signal: 控制器.signal,
    触摸: 重置,
    已超时: () => 超时,
    释放: () => {
      if (计时) clearTimeout(计时)
      计时 = null
    }
  }
}

const 最大重试 = 5

/**
 * 统一流式请求：云端与本地（llama-server / Ollama）都走 OpenAI 兼容协议。
 * 只在这里记账一次，避免旧版本客户端与运行时重复统计。
 */
export async function* 流式请求(
  目标: 请求目标,
  消息: 消息负载[],
  工具: unknown[],
  信号?: AbortSignal,
  会话id?: string,
  选项: { 记录用量?: boolean; 技能?: string; runId?: string } = {}
): AsyncGenerator<补全事件> {
  const 地址 = 补全地址(目标.baseUrl, 目标.路径)
  const 模型名 = 目标.模型 || '未命名模型'
  const 输入估算 = 估算输入token(消息, 工具)
  const 开始时间 = Date.now()
  let 重试次数 = 0
  let 请求状态 = '成功'
  let 错误记录 = ''
  let 收到用量: { promptTokens: number; completionTokens: number; totalTokens: number; estimated: boolean } | null = null
  let 输出文本 = ''
  let 思考文本 = ''
  let 网关会话id = ''
  let 续传次数 = 0
  let 最后序号 = 0
  let 上次用量播报 = 0
  const 结束活跃 = 开始活跃请求(目标.baseUrl, 目标.模型)

  const 空闲毫秒 = Math.max(15_000, 目标.空闲超时毫秒 ?? 90_000)
  const 空闲秒 = Math.round(空闲毫秒 / 1000)
  const 空闲 = 创建空闲超时(空闲毫秒)
  const 合并信号 = 信号 ? AbortSignal.any([信号, 空闲.signal]) : 空闲.signal

  const 请求体: Record<string, unknown> = {
    model: 目标.模型,
    messages: 消息,
    temperature: 目标.温度,
    stream: true,
    stream_options: { include_usage: true }
  }
  if (工具.length > 0) {
    请求体.tools = 工具
    请求体.tool_choice = 'auto'
  }
  if (目标.思考强度 === '低') 请求体.reasoning_effort = 'none'
  else if (目标.思考强度 === '高') 请求体.reasoning_effort = 'high'

  try {
    for (let 尝试 = 1; ; 尝试 += 1) {
      if (信号?.aborted) throw new Error('已停止生成')
      空闲.触摸()
      let 响应: Response
      try {
        const 请求头: Record<string, string> = { ...目标.头 }
        if (目标.网关 && 会话id) {
          请求头['x-xiaom-conversation-id'] = 会话id
          请求头['x-xiaom-turn'] = String(消息.filter((项) => 项.role === 'user').length || 1)
        }
        if (!目标.本地 && 选项.技能?.trim()) 请求头['x-xiaom-skill'] = 选项.技能.trim()
        响应 = await fetch(地址, {
          method: 'POST',
          headers: 请求头,
          body: JSON.stringify(请求体),
          signal: 合并信号
        })
      } catch (错误) {
        if (信号?.aborted) throw new Error('已停止生成')
        if (空闲.已超时()) throw new 模型请求错误(`模型服务 ${空闲秒} 秒内没有返回任何响应，本轮已中断。`, 0, true)
        const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
        if (/abort/i.test(文本)) throw new Error('已停止生成')
        // 连接层面失败（本地模型/网关重启中、端口未就绪、DNS 抖动）先退避重试，再报错
        if (尝试 <= 最大重试) {
          重试次数 = 尝试
          const 等待秒 = Math.min(4, 尝试)
          yield {
            type: 'status',
            text: `连接模型服务失败，${等待秒} 秒后自动重试（第 ${尝试} 次，最多 ${最大重试} 次）`
          }
          await 可中止等待(等待秒 * 1000, 信号)
          if (信号?.aborted) throw new Error('已停止生成')
          continue
        }
        throw new 模型请求错误(`连接模型服务失败：${文本}（${接口名(目标.baseUrl)}）`, 0, true)
      }
      空闲.触摸()

      if (!响应.ok) {
        const 错误文本 = await 读取错误(响应).catch(() => `模型接口返回 HTTP ${响应.status}`)
        const 耗尽 = 额度耗尽(错误文本)
        // stream_options 只用于回传用量；旧版 llama-server 和部分兼容端点不支持时降级重试
        if (请求体.stream_options && (响应.status === 400 || 响应.status === 422)) {
          delete 请求体.stream_options
          continue
        }
        if (请求体.reasoning_effort && (响应.status === 400 || 响应.status === 422)) {
          delete 请求体.reasoning_effort
          continue
        }
        const 可重试 = !耗尽 && (可重试状态(响应.status) || 可重试文本(错误文本))
        if (可重试 && 尝试 <= 最大重试) {
          重试次数 = 尝试
          const 等待 = 等待毫秒(响应, 尝试)
          const 秒 = Math.max(1, Math.ceil(等待 / 1000))
          yield { type: 'status', text: `模型通道触发限流，${秒} 秒后自动重试（第 ${尝试} 次，最多 ${最大重试} 次）` }
          await 可中止等待(等待, 信号)
          continue
        }
        throw new 模型请求错误(错误文本, 响应.status, 可重试)
      }

      if (!目标.本地) 记录响应额度(目标.baseUrl, 目标.模型, 响应.headers)
      const 路由意图 = 响应.headers.get('x-xiaom-route-intent')
      if (目标.网关 && 路由意图) {
        const 路由模式 = 响应.headers.get('x-xiaom-route-mode') || 'auto'
        const 置信度 = Number(响应.headers.get('x-xiaom-route-confidence') || 0)
        const 选中 = 响应.headers.get('x-xiaom-route-selected') || ''
        const 影子 = 响应.headers.get('x-xiaom-route-shadow') || ''
        yield {
          type: '推理',
          标签: '路由',
          说明:
            `网关 ${路由模式} → ${选中 || '未选定'}｜意图 ${路由意图}` +
            ` ${Number.isFinite(置信度) ? `${Math.round(置信度 * 100)}%` : ''}` +
            (影子 ? `｜影子 ${影子}` : '')
        }
      }
      if (!响应.body) throw new 模型请求错误('模型接口没有返回流式内容', 响应.status, true)
      if (目标.网关) {
        const 会话头 = 响应.headers.get('x-xiaom-session-id') || ''
        if (会话头) 网关会话id = 会话头
      }

      const 读取器 = 响应.body.getReader()
      const 解码器 = new TextDecoder('utf-8')
      const 工具缓冲 = new Map<number, { id: string; name: string; arguments: string }>()

      const 拼接片段 = (已有: string, 片段: string): string => {
        if (!片段) return 已有
        if (!已有) return 片段
        if (片段 === 已有) return 已有
        if (片段.length > 已有.length && 片段.startsWith(已有)) return 片段
        return 已有 + 片段
      }

      /** 解析一帧已经拼好的 SSE data；返回可向界面发送的补全事件 */
      const 解析数据 = (数据原文: string): 补全事件[] => {
        const 事件: 补全事件[] = []
        const 数据 = String(数据原文 || '').trim()
        if (!数据 || 数据 === '[DONE]') return 事件

        let 片段: 流片段
        try {
          片段 = JSON.parse(数据) as 流片段
        } catch {
          return 事件
        }
        if (片段.error?.message) {
          throw new 模型请求错误(`模型返回错误：${片段.error.message}`, 响应.status, 可重试文本(片段.error.message))
        }

        const 首项 = 片段.choices?.[0]
        if (首项) {
          const 增量 = 首项.delta
          if (增量?.content) {
            输出文本 += 增量.content
            事件.push({ type: 'content', text: 增量.content })
            const 现在 = Date.now()
            if (现在 - 上次用量播报 >= 180) {
              const 输出估算 = Math.max(1, 估算文本token(输出文本))
              事件.push({
                type: 'usage',
                usage: { promptTokens: 输入估算, completionTokens: 输出估算, totalTokens: 输入估算 + 输出估算, estimated: true },
                partial: true
              })
              上次用量播报 = 现在
            }
          }
          const 思考 = 增量?.reasoning_content ?? 增量?.reasoning
          if (思考) {
            思考文本 += String(思考)
            事件.push({ type: 'reasoning', text: String(思考) })
          }

          if (增量?.tool_calls) {
            for (const 调用 of 增量.tool_calls) {
              const 序号 = 调用.index ?? 0
              const 已有 = 工具缓冲.get(序号) ?? { id: '', name: '', arguments: '' }
              if (调用.id) 已有.id = 调用.id
              if (调用.function?.name) 已有.name = 拼接片段(已有.name, 调用.function.name)
              if (调用.function?.arguments) 已有.arguments = 拼接片段(已有.arguments, 调用.function.arguments)
              工具缓冲.set(序号, 已有)
            }
          }
          if (首项.message?.tool_calls) {
            for (const 调用 of 首项.message.tool_calls) {
              const 序号 = 工具缓冲.size
              const 名称 = 调用.function?.name ?? ''
              if (!名称) continue
              工具缓冲.set(序号, { id: 调用.id ?? '', name: 名称, arguments: 调用.function?.arguments ?? '{}' })
            }
          }
        }

        const 用量 = 解析用量(片段.usage)
        if (用量) {
          收到用量 = { ...用量, estimated: false }
          事件.push({ type: 'usage', usage: 收到用量 })
        }
        return 事件
      }

      /** 处理标准 SSE 帧：先按 id 去重，再解析 data；event:error 直接抛错 */
      const 解析帧 = (帧: SSE事件): 补全事件[] => {
        const 序号 = 解析事件序号(帧.id)
        if (序号 !== null) {
          if (序号 <= 最后序号) return []
          最后序号 = 序号
        }
        if (帧.event === 'error') {
          const 文本 = String(帧.data || '').trim()
          throw new 模型请求错误(`模型流返回错误：${文本 || '未知错误'}`, 响应.status, 可重试文本(文本))
        }
        return 解析数据(帧.data)
      }

      const 续传 = async function* (): AsyncGenerator<补全事件> {
        const 起始序号 = 最后序号
        const 从头回放 = 起始序号 <= 0
        const 续传地址 = 网关续传地址(地址, 网关会话id, 起始序号)
        const 续传响应 = await fetch(续传地址, {
          method: 'GET',
          headers: { ...目标.头, Accept: 'text/event-stream' },
          signal: 合并信号
        })
        if (!续传响应.ok) {
          const 文本 = await 读取错误(续传响应).catch(() => `HTTP ${续传响应.status}`)
          throw new 模型请求错误(`网关断点续传失败：${文本}`, 续传响应.status, false)
        }
        if (!续传响应.body) throw new 模型请求错误('网关断点续传没有返回流式内容', 续传响应.status, false)

        const 续传读取器 = 续传响应.body.getReader()
        const 续传解码器 = new TextDecoder('utf-8')
        const 续传工具 = new Map<number, { id: string; name: string; arguments: string }>()
        const 已发内容 = 输出文本
        const 已发思考 = 思考文本
        let 回放内容 = ''
        let 回放思考 = ''
        let 续传用量: { promptTokens: number; completionTokens: number; totalTokens: number; estimated: boolean } | null = null
        let 完成 = false

        const 追加内容 = (增量: string): string => {
          if (!从头回放) return 增量
          const 旧长 = 回放内容.length
          回放内容 += 增量
          return 续接回放(已发内容, 回放内容, 旧长)
        }
        const 追加思考 = (增量: string): string => {
          if (!从头回放) return 增量
          const 旧长 = 回放思考.length
          回放思考 += 增量
          return 续接回放(已发思考, 回放思考, 旧长)
        }

        const 解析续传数据 = (数据原文: string): 补全事件[] => {
          const 事件: 补全事件[] = []
          const 数据 = String(数据原文 || '').trim()
          if (!数据) return 事件
          if (数据 === '[DONE]') {
            完成 = true
            return 事件
          }
          let 片段: 流片段
          try {
            片段 = JSON.parse(数据) as 流片段
          } catch {
            return 事件
          }
          if (片段.error?.message) throw new 模型请求错误(`模型返回错误：${片段.error.message}`, 续传响应.status, false)

          const 首项 = 片段.choices?.[0]
          if (首项) {
            const 增量 = 首项.delta
            if (增量?.content) {
              const 新内容 = 追加内容(增量.content)
              if (新内容) {
                输出文本 += 新内容
                事件.push({ type: 'content', text: 新内容 })
              }
            }
            const 思考 = 增量?.reasoning_content ?? 增量?.reasoning
            if (思考) {
              const 新思考 = 追加思考(String(思考))
              if (新思考) {
                思考文本 += 新思考
                事件.push({ type: 'reasoning', text: 新思考 })
              }
            }
            if (增量?.tool_calls) {
              for (const 调用 of 增量.tool_calls) {
                const 序号 = 调用.index ?? 0
                const 已有 = 续传工具.get(序号) ?? { id: '', name: '', arguments: '' }
                if (调用.id) 已有.id = 调用.id
                if (调用.function?.name) 已有.name = 拼接片段(已有.name, 调用.function.name)
                if (调用.function?.arguments) 已有.arguments = 拼接片段(已有.arguments, 调用.function.arguments)
                续传工具.set(序号, 已有)
              }
            }
            if (首项.message?.tool_calls) {
              for (const 调用 of 首项.message.tool_calls) {
                const 序号 = 续传工具.size
                const 名称 = 调用.function?.name ?? ''
                if (!名称) continue
                续传工具.set(序号, { id: 调用.id ?? '', name: 名称, arguments: 调用.function?.arguments ?? '{}' })
              }
            }
          }
          const 用量 = 解析用量(片段.usage)
          if (用量) 续传用量 = { ...用量, estimated: false }
          return 事件
        }

        const 解析续传帧 = (帧: SSE事件): 补全事件[] => {
          const 序号 = 解析事件序号(帧.id)
          if (序号 !== null) {
            if (序号 <= 最后序号) return []
            最后序号 = 序号
          }
          if (帧.event === 'error') {
            const 文本 = String(帧.data || '').trim()
            throw new 模型请求错误(`模型流返回错误：${文本 || '未知错误'}`, 续传响应.status, false)
          }
          return 解析续传数据(帧.data)
        }

        const 续传解析器 = new SSE解析器()
        while (!完成) {
          if (信号?.aborted) throw new Error('已停止生成')
          const { done, value } = await 续传读取器.read()
          if (done) break
          空闲.触摸()
          for (const 帧 of 续传解析器.push(续传解码器.decode(value, { stream: true }))) {
            for (const 单事件 of 解析续传帧(帧)) yield 单事件
          }
        }
        for (const 帧 of 续传解析器.push(续传解码器.decode(), true)) {
          for (const 单事件 of 解析续传帧(帧)) yield 单事件
        }

        if (续传工具.size > 0) {
          const 调用: 工具调用请求[] = []
          for (const [, 值] of 续传工具) {
            if (!值.name) continue
            调用.push({
              id: 值.id || `call_${Math.random().toString(36).slice(2, 10)}`,
              name: 值.name,
              arguments: 值.arguments || '{}'
            })
          }
          if (调用.length > 0) yield { type: 'tool_call', calls: 调用 }
        }
        if (续传用量) {
          收到用量 = 续传用量
          yield { type: 'usage', usage: 续传用量 }
        } else if (!收到用量) {
          const 输出估算 = Math.max(1, 估算文本token(输出文本))
          收到用量 = {
            promptTokens: 输入估算,
            completionTokens: 输出估算,
            totalTokens: 输入估算 + 输出估算,
            estimated: true
          }
          yield { type: 'usage', usage: 收到用量 }
        }
      }

      try {
        const 解析器 = new SSE解析器()
        while (true) {
          if (信号?.aborted) throw new Error('已停止生成')
          const { done, value } = await 读取器.read()
          if (done) break
          空闲.触摸()
          for (const 帧 of 解析器.push(解码器.decode(value, { stream: true }))) {
            for (const 单事件 of 解析帧(帧)) yield 单事件
          }
        }
        for (const 帧 of 解析器.push(解码器.decode(), true)) {
          for (const 单事件 of 解析帧(帧)) yield 单事件
        }
      } catch (错误) {
        if (信号?.aborted) throw new Error('已停止生成')
        if (空闲.已超时()) throw new 模型请求错误(`模型服务 ${空闲秒} 秒内没有返回任何数据，本轮已中断。`, 0, true)
        if (目标.网关 && 网关会话id && 续传次数 < 2) {
          续传次数 += 1
          yield {
            type: 'status',
            text:
              最后序号 > 0
                ? `连接中断，正在从网关断点续传（从第 ${最后序号} 段之后）…`
                : '连接中断，正在从网关断点续传…'
          }
          try {
            yield* 续传()
            请求状态 = '完成'
            return
          } catch (续传错误) {
            if (信号?.aborted) throw new Error('已停止生成')
            const 续传文本 = 续传错误 instanceof Error ? 续传错误.message : String(续传错误)
            throw new 模型请求错误(`流式连接中断，断点续传失败：${续传文本}`, 0, false)
          }
        }
        throw 错误
      } finally {
        if (信号?.aborted) {
          try {
            await 读取器.cancel()
          } catch {
            // 已关闭的流忽略
          }
        }
      }

      if (工具缓冲.size > 0) {
        const 调用: 工具调用请求[] = []
        for (const [, 值] of 工具缓冲) {
          if (!值.name) continue
          调用.push({
            id: 值.id || `call_${Math.random().toString(36).slice(2, 10)}`,
            name: 值.name,
            arguments: 值.arguments || '{}'
          })
        }
        if (调用.length > 0) yield { type: 'tool_call', calls: 调用 }
      }

      if (!收到用量) {
        const 输出估算 = Math.max(1, 估算文本token(输出文本))
        收到用量 = {
          promptTokens: 输入估算,
          completionTokens: 输出估算,
          totalTokens: 输入估算 + 输出估算,
          estimated: true
        }
        yield { type: 'usage', usage: 收到用量 }
      }
      return
    }
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    if (信号?.aborted || /已停止生成/.test(文本)) {
      请求状态 = '已停止'
    } else {
      请求状态 = '失败'
      错误记录 = 文本
      throw 错误
    }
    throw 错误
  } finally {
    空闲.释放()
    const 输出token = 收到用量?.completionTokens || Math.max(0, 估算文本token(输出文本))
    const 输入token = 收到用量?.promptTokens || 输入估算
    const 总token = 收到用量?.totalTokens || 输入token + 输出token
    结束活跃()
    if (选项.记录用量 !== false) {
      记录模型用量({
        conversationId: 会话id,
        runId: 选项.runId,
        model: 模型名,
        provider: 目标.本地 ? '本地运行时' : 接口名(目标.baseUrl),
        promptTokens: 输入token,
        completionTokens: 输出token,
        totalTokens: 总token,
        durationMs: Date.now() - 开始时间,
        retryCount: 重试次数,
        status: 请求状态,
        estimated: 收到用量 ? 收到用量.estimated : true,
        error: 错误记录
      })
    }
  }
}

/** 非流式一次性请求：后台抽取、标题等短任务使用 */
export async function 一次性请求(
  目标: 请求目标,
  消息: 消息负载[],
  选项: { maxTokens?: number; 允许思考?: boolean; 超时毫秒?: number } = {}
): Promise<string> {
  const 地址 = 补全地址(目标.baseUrl, 目标.路径)
  const 请求体: Record<string, unknown> = {
    model: 目标.模型,
    messages: 消息,
    temperature: 目标.温度,
    stream: false
  }
  const 最大 = Number(选项.maxTokens)
  if (Number.isFinite(最大) && 最大 > 0) 请求体.max_tokens = 最大
  if (!选项.允许思考) {
    if (目标.思考强度 === '低') 请求体.reasoning_effort = 'none'
  }
  // 429/503 与网络瞬时错误重试 2 次（1s/2s 退避），其他错误维持原逻辑
  const 瞬时重试上限 = 2
  for (let 尝试 = 0; ; 尝试 += 1) {
    let 响应: Response
    try {
      响应 = await fetch(地址, {
        method: 'POST',
        headers: 目标.头,
        body: JSON.stringify(请求体),
        signal: AbortSignal.timeout(Math.max(5000, 选项.超时毫秒 ?? 120_000))
      })
    } catch (错误) {
      // 主动超时/取消不再重试：重试会把短任务的超时预算放大到调用方无法接受
      const 名 = 错误 && typeof 错误 === 'object' ? String((错误 as { name?: unknown }).name || '') : ''
      if (名 === 'TimeoutError' || 名 === 'AbortError') throw 错误
      // 网络瞬时错误（连接失败/重置）退避重试；重试用尽后按原逻辑抛出
      if (尝试 >= 瞬时重试上限) throw 错误
      await new Promise((解决) => setTimeout(解决, (尝试 + 1) * 1000))
      continue
    }
    if (!响应.ok) {
      // 429/503 退避重试；其他状态码维持原逻辑直接抛错
      if ((响应.status === 429 || 响应.status === 503) && 尝试 < 瞬时重试上限) {
        await new Promise((解决) => setTimeout(解决, (尝试 + 1) * 1000))
        continue
      }
      throw new 模型请求错误(await 读取错误(响应), 响应.status)
    }
    const 数据 = (await 响应.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>
    }
    const 正文 = 数据.choices?.[0]?.message?.content ?? ''
    return String(正文)
  }
}

/** 轻量健康检测：/models 或最小 chat 请求，返回延迟 */
export async function 检测端点(目标: RequestTargetLike): Promise<{ ok: boolean; message: string; delayMs: number; models: string[] }> {
  const 开始 = Date.now()
  const 头: Record<string, string> = { ...目标.头 }
  try {
    const 地址 = 补全模型列表地址(目标.baseUrl, 目标.列表路径 || '')
    const 响应 = await fetch(地址, { headers: 头, signal: AbortSignal.timeout(12_000) })
    const 延迟 = Date.now() - 开始
    if (响应.ok) {
      const 数据 = (await 响应.json()) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string }> }
      const 模型们 = Array.isArray(数据.data)
        ? 数据.data.map((项) => String(项.id || ''))
        : Array.isArray(数据.models)
          ? 数据.models.map((项) => String(项.name || ''))
          : []
      return {
        ok: true,
        message: `连接正常，延迟 ${延迟}ms`,
        delayMs: 延迟,
        models: 模型们.filter(Boolean)
      }
    }
    return { ok: false, message: `接口返回 HTTP ${响应.status}`, delayMs: 延迟, models: [] }
  } catch (错误) {
    return { ok: false, message: 错误 instanceof Error ? 错误.message : String(错误), delayMs: Date.now() - 开始, models: [] }
  }
}

interface RequestTargetLike {
  baseUrl: string
  头: Record<string, string>
  协议: string
  列表路径?: string
}

