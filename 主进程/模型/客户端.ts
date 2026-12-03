import type { 应用设置, 供应商模型, 工具调用请求, 连接测试结果, 模型列表结果 } from '../../共享/类型'
import { 记录模型用量, 接口名 } from '../数据层/用量仓库'
import { 估算输入token, 估算文本token } from './token估算'
import { 开始活跃请求 } from './实时负载'
import { 记录响应额度 } from './额度快照'
import { 本地流式生成, 本地一次生成 } from '../本地模型/运行时'
import { 网关鉴权头, 网关状态, 启动自有网关 } from '../自有网关/管理'
import { 同步模型到自有网关 } from '../自有网关/同步'

export type 消息内容 = string | null | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>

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
      /** 流式过程中的估算播报；最终 usage 不带该标记 */
      partial?: boolean
    }

/** 可安全展示给用户的请求错误；限流错误保留可重试标记，供 Agent 决定是否落库部分正文 */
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

/** 拼接 chat/completions 地址，兼容用户填 .../v1、完整地址或自定义路径 */
export function 补全地址(baseUrl: string, 自定义路径 = ''): string {
  const 原文 = String(baseUrl || '').trim()
  if (!原文) throw new Error('请先在设置里填写模型接口地址（Base URL）')
  const 去尾 = 原文.replace(/\/+$/, '')
  const 路径 = String(自定义路径 || '').trim()
  if (路径) {
    if (/^https?:\/\//i.test(路径)) return 路径
    return `${去尾}/${路径.replace(/^\/+/, '')}`
  }
  if (/\/chat\/completions$/i.test(去尾)) return 去尾
  return 去尾 + '/chat/completions'
}

/**
 * 把 fetch 的通用网络错误翻译成可执行的原因。
 * “fetch failed”在本地回环地址上几乎只有一种含义：那个端口没有服务在监听。
 */
function 网络错误说明(错误: unknown, 地址: string): string {
  const 原文 = 错误 instanceof Error ? 错误.message : String(错误)
  if (!/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|UND_ERR/i.test(原文)) return 原文
  let 主机 = ''
  try {
    主机 = new URL(地址).host
  } catch {
    主机 = 地址
  }
  if (/^(127\.0\.0\.1|localhost|\[::1\])/i.test(主机)) {
    return `${原文}（${主机} 上没有服务在监听：外部工具的 OpenAI 兼容服务未启动，或端口写错。先在该端口启动服务，或把模型换成「内置 GGUF」由神识直接加载）`
  }
  return `${原文}（连不上 ${主机 || 地址}：检查网络、代理、接口地址与端口）`
}

/** 拼接模型列表地址；自定义路径可以是相对路径，也可以是完整 URL */
export function 补全模型列表地址(baseUrl: string, 自定义路径 = ''): string {
  const 原文 = String(baseUrl || '').trim()
  if (!原文) throw new Error('请先在设置里填写模型接口地址（Base URL）')
  const 去尾 = 原文.replace(/\/+$/, '')
  const 路径 = String(自定义路径 || '').trim()
  if (路径) {
    if (/^https?:\/\//i.test(路径)) return 路径
    return `${去尾}/${路径.replace(/^\/+/, '')}`
  }
  if (/\/models$/i.test(去尾)) return 去尾
  return 去尾 + '/models'
}

/** 解析设置里的自定义请求头 JSON，禁止换行注入 */
export function 解析自定义请求头(原文: string): Record<string, string> {
  const 文本 = String(原文 || '').trim()
  if (!文本) return {}
  let 对象: unknown
  try {
    对象 = JSON.parse(文本)
  } catch {
    throw new Error('自定义请求头必须是合法 JSON 对象，例如 {"x-api-key":"..."}')
  }
  if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) {
    throw new Error('自定义请求头必须是 JSON 对象，不能是数组或普通字符串')
  }
  const 头: Record<string, string> = {}
  for (const [键, 值] of Object.entries(对象 as Record<string, unknown>)) {
    const 名称 = 键.trim()
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(名称)) {
      throw new Error(`自定义请求头名称不合法：${键}`)
    }
    if (typeof 值 !== 'string') throw new Error(`自定义请求头「${名称}」的值必须是字符串`)
    if (/[\r\n]/.test(名称) || /[\r\n]/.test(值)) throw new Error(`自定义请求头「${名称}」不能包含换行`)
    if ([...值].some((字符) => 字符.codePointAt(0)! > 255)) {
      throw new Error(`自定义请求头「${名称}」只能使用 ASCII/Latin-1 字符，不能包含中文或 emoji`)
    }
    头[名称] = 值
  }
  return 头
}

function 请求头(设置: 应用设置): Record<string, string> {
  const 头: Record<string, string> = { ...解析自定义请求头(设置.modelHeaders) }
  if (!Object.keys(头).some((键) => 键.toLowerCase() === 'content-type')) {
    头['Content-Type'] = 'application/json'
  }
  const 已有授权 = Object.keys(头).some((键) => 键.toLowerCase() === 'authorization')
  if (!已有授权 && 设置.apiKey.trim()) 头.Authorization = `Bearer ${设置.apiKey.trim()}`
  return 头
}

/** 指向本机的 OpenAI 兼容服务（Ollama / LM Studio 等）通常不需要 API Key */
function 是本机地址(baseUrl: string): boolean {
  try {
    const 主机 = new URL(baseUrl).hostname.toLowerCase()
    return 主机 === 'localhost' || 主机 === '127.0.0.1' || 主机 === '::1' || 主机 === '[::1]'
  } catch {
    return false
  }
}

function 检查模型配置(设置: 应用设置): void {
  const 地址 = String(设置.baseUrl || '').trim()
  const 模型 = String(设置.model || '').trim()
  if (!地址 || !模型 || (!是本机地址(地址) && !String(设置.apiKey || '').trim())) {
    throw new 模型请求错误(
      '当前自定义模型未配置接口地址或 API Key，请前往配置后使用（错误码 4100）',
      4100
    )
  }
}

/** 开启自有网关后，聊天请求不再直接携带上游 Key，而是带本机网关令牌与当前配置 id */
async function 实际请求目标(
  设置: 应用设置,
  直连: boolean
): Promise<{ baseUrl: string; modelPath: string; 头: Record<string, string>; 经网关: boolean; 模型: string }> {
  检查模型配置(设置)
  if (直连) {
    return { baseUrl: 设置.baseUrl, modelPath: 设置.modelPath, 头: 请求头(设置), 经网关: false, 模型: 设置.model }
  }
  if (设置.自有网关启用) {
    if (!网关状态().running) await 启动自有网关()
    if (网关状态().running) {
      const 同步 = await 同步模型到自有网关()
      if (同步.ok) {
        const 当前id = String(设置.当前模型配置id || '').trim()
        const 状态 = 网关状态()
        return {
          baseUrl: `${状态.baseUrl.replace(/\/+$/, '')}/v1`,
          modelPath: '',
          头: 网关鉴权头(),
          经网关: true,
          模型: 当前id ? `${当前id}/${设置.model}` : 设置.model
        }
      }
    }
  }
  // 自有网关不可用时退回直连上游，避免聊天被网关故障阻断
  return { baseUrl: 设置.baseUrl, modelPath: 设置.modelPath, 头: 请求头(设置), 经网关: false, 模型: 设置.model }
}

/** 单次对话最多重试 5 次（共 6 次请求），并区分“短时限流”和“额度耗尽” */
const 最大重试 = 5

function 可重试状态(状态: number): boolean {
  return 状态 === 429 || 状态 === 408 || 状态 === 425 || 状态 === 500 || 状态 === 502 || 状态 === 503 || 状态 === 504
}

function 可重试文本(文本: string): boolean {
  return /429|rate limit|too many requests|resource_exhausted|限流|请求过多|频率/i.test(文本)
}

/** 这类 429 不是“等一等就恢复”，继续自动重试只会白白消耗请求次数 */
function 额度耗尽(文本: string): boolean {
  return /insufficient_quota|quota exceeded|quota_exhausted|billing|balance|余额不足|额度(?:已)?用尽|额度不足|欠费/i.test(
    文本
  )
}

/** 优先读取服务端 Retry-After / 速率重置头；没有时按 1、2、4、8、16 秒指数退避并加抖动 */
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

/** 可被 AbortSignal 打断的等待；用户点停止时不再后台空等 */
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

/** 流式响应里的 usage 字段（部分服务商只在最后一个 chunk 给出） */
interface 用量字段 {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  completion_tokens_details?: { reasoning_tokens?: number }
}

/** 混元 Hy 系列默认开启深度思考，后台 JSON 任务必须显式关闭，否则思考会吃满 max_tokens。 */
function 支持关闭思考(模型: string): boolean {
  return /(?:^|[/:_-])hy\d(?:[.-]|$)/i.test(模型)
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
  let 代码 = ''
  let 服务端消息 = ''
  try {
    const 对象 = JSON.parse(文本) as { error?: { code?: string; message?: string }; code?: string; message?: string }
    const 错误 = 对象.error ?? 对象
    代码 = String(错误.code ?? '')
    服务端消息 = String(错误.message ?? '')
  } catch {
    // 非 JSON 错误体按原文处理
  }
  if (/InvalidEndpointOrModel|ModelNotFound|NotFound/i.test(代码) || /does not exist|no access to it/i.test(服务端消息)) {
    return `模型 ID 不存在或当前账号未开通（HTTP ${响应.status}）。请在设置里点「拉取可用模型」，从列表中选择一个已开通的模型。服务端原文：${服务端消息 || 文本.slice(0, 200)}`
  }
  if (响应.status === 429 && 额度耗尽(`${代码} ${服务端消息} ${文本.slice(0, 160)}`)) {
    return `模型账号额度或余额已耗尽（HTTP 429）：${服务端消息 || 文本.slice(0, 240) || 'insufficient quota'}。自动重试不会恢复，请等待额度周期重置、充值/升级套餐，或更换有额度的 Key。`
  }
  if (响应.status === 429 || 可重试文本(`${代码} ${服务端消息}`)) {
    return `模型服务触发限流（HTTP ${响应.status}）：${服务端消息 || 文本.slice(0, 240) || '请求过于频繁'}`
  }
  const 截断 = 文本.slice(0, 400)
  return `模型接口返回 ${响应.status} ${响应.statusText}${截断 ? `：${截断}` : ''}`
}

/** 拉取服务商 /models 列表，只保留支持 chat/completions 的文本模型，并保留接口实际返回的参数 */
export async function 拉取模型列表(设置: 应用设置): Promise<模型列表结果> {
  try {
    const 响应 = await fetch(补全模型列表地址(设置.baseUrl, 设置.modelsPath), {
      headers: 请求头(设置),
      signal: AbortSignal.timeout(20000)
    })
    if (!响应.ok) {
      return { ok: false, message: await 读取错误(响应), models: [] }
    }
    const 数据 = (await 响应.json()) as Record<string, unknown>
    const 原始列表 = (Array.isArray(数据.data) ? 数据.data : Array.isArray(数据.models) ? 数据.models : [])
      .map((项) => 对象字段(项))
      .filter((项): 项 is Record<string, unknown> => Boolean(项))
      .slice(0, 2000)
    const 条目 = 原始列表
      .filter((项) => {
        const 支持 = 对象字段(项.api_supported)
        if (支持 && 支持['chat/completions'] === false) return false
        const 领域 = 文本字段(项, 'domain').toLowerCase()
        if (领域 === 'image' || 领域 === 'video' || 领域 === 'audio') return false
        if (/seedream|seedance|seededit|tts|asr|embedding|rerank/i.test(文本字段(项, 'id', 'model', 'name'))) return false
        return true
      })
      .map(解析供应商模型)
      .filter((项): 项 is 供应商模型 => Boolean(项))
      .sort((甲, 乙) => 甲.model.localeCompare(乙.model))
    const 列表 = 条目.map((项) => 项.model)
    if (列表.length === 0) {
      return { ok: false, message: '服务商返回的模型列表里没有支持对话的文本模型', models: [] }
    }
    const 带参数 = 条目.filter((项) => 项.参数来源 === '接口').length
    return {
      ok: true,
      message: 带参数 > 0
        ? `已拉取 ${列表.length} 个可用对话模型；其中 ${带参数} 个由供应商接口返回了上下文或能力参数，其余可保存后在模型详情里补充。`
        : `已拉取 ${列表.length} 个可用对话模型；供应商只返回了模型 ID，没有上下文或能力参数，可在保存后逐项补充。`,
      models: 列表,
      条目
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, message: `拉取模型列表失败：${信息}（部分服务商不提供 /models，可直接手填模型名）`, models: [] }
  }
}

function 对象字段(值: unknown): Record<string, unknown> | null {
  return 值 && typeof 值 === 'object' && !Array.isArray(值) ? 值 as Record<string, unknown> : null
}

function 文本字段(对象: Record<string, unknown>, ...键名: string[]): string {
  for (const 键 of 键名) {
    const 值 = 对象[键]
    if (typeof 值 === 'string' && 值.trim()) return 值.trim()
    if (typeof 值 === 'number' && Number.isFinite(值)) return String(值)
  }
  return ''
}

function 数字字段(对象: Record<string, unknown>, ...键名: string[]): number {
  for (const 键 of 键名) {
    const 值 = 对象[键]
    const 数 = typeof 值 === 'number' ? 值 : typeof 值 === 'string' ? Number(值) : NaN
    if (Number.isFinite(数) && 数 > 0) return Math.round(数)
  }
  return 0
}

function 层级对象(对象: Record<string, unknown>): Record<string, unknown>[] {
  const 层 = [对象]
  for (const 键 of ['meta', 'model_info', 'details', 'limits', 'architecture', 'config']) {
    const 子 = 对象字段(对象[键])
    if (子) 层.push(子)
  }
  for (const 键 of ['input', 'output']) {
    const 子 = 对象字段(对象.limits && 对象字段(对象.limits)?.[键])
    if (子) 层.push(子)
  }
  return 层
}

function 深度数字(对象: Record<string, unknown>, 模式: RegExp): number {
  for (const 层 of 层级对象(对象)) {
    for (const [键, 值] of Object.entries(层)) {
      if (!模式.test(键)) continue
      const 数 = typeof 值 === 'number' ? 值 : typeof 值 === 'string' ? Number(值) : NaN
      if (Number.isFinite(数) && 数 > 0) return Math.round(数)
    }
  }
  return 0
}

function 能力词(对象: Record<string, unknown>): string[] {
  const 词: string[] = []
  for (const 键 of ['capabilities', 'capability', 'features', 'supported_features']) {
    const 值 = 对象[键]
    if (Array.isArray(值)) {
      for (const 项 of 值) if (typeof 项 === 'string') 词.push(项.toLowerCase())
    } else if (typeof 值 === 'string') {
      词.push(...值.toLowerCase().split(/[,\s|]+/))
    } else {
      const 子 = 对象字段(值)
      if (子) {
        for (const [名, 开] of Object.entries(子)) if (开 === true) 词.push(名.toLowerCase())
      }
    }
  }
  return 词
}

function 能力开关(对象: Record<string, unknown>, 显式键: string[], 词: string[]): boolean | null {
  for (const 键 of 显式键) {
    const 值 = 对象[键]
    if (typeof 值 === 'boolean') return 值
  }
  return 词.some((项) => 词.some((词项) => 项.includes(词项))) ? true : null
}

function 解析供应商模型(原始: Record<string, unknown>): 供应商模型 | null {
  const model = 文本字段(原始, 'id', 'model', 'name')
  if (!model) return null
  const 名称 = 文本字段(原始, 'display_name', 'displayName', 'title') || (model !== 文本字段(原始, 'name') ? 文本字段(原始, 'name') : '') || model
  const 词 = 能力词(原始)
  const 上下文输入 = 数字字段(原始, 'context_length', 'context_window', 'max_context_length', 'max_model_len', 'max_input_tokens', 'input_token_limit', 'max_context_tokens')
    || 深度数字(原始, /context_length|context_window|max_model_len|max_input_tokens|input_token_limit|max_context_tokens/i)
  const 上下文输出 = 数字字段(原始, 'max_output_tokens', 'max_completion_tokens', 'output_token_limit', 'max_new_tokens')
    || 深度数字(原始, /max_output_tokens|max_completion_tokens|output_token_limit|max_new_tokens/i)
  const 工具调用 = 能力开关(原始, ['supports_tools', 'tool_calling', 'supports_tool_calling', 'function_calling', 'supports_function_calling'], 词.filter((项) => /tool|function/i.test(项)))
  const 图片输入 = 能力开关(原始, ['supports_vision', 'vision', 'image_input', 'supports_images', 'multimodal'], 词.filter((项) => /vision|image|multimodal/i.test(项)))
  const 推理模式 = 能力开关(原始, ['supports_reasoning', 'reasoning', 'supports_thinking', 'thinking'], 词.filter((项) => /reason|think/i.test(项)))
  const 有参数 = 上下文输入 > 0 || 上下文输出 > 0 || 工具调用 !== null || 图片输入 !== null || 推理模式 !== null
  return {
    model,
    名称,
    上下文输入,
    上下文输出,
    工具调用,
    图片输入,
    推理模式,
    参数来源: 有参数 ? '接口' : '未知',
    归属: 文本字段(原始, 'owned_by', 'owner', 'organization', 'publisher', 'created_by'),
    创建时间: 数字字段(原始, 'created', 'created_at', 'createdAt')
  }
}

interface 流片段 {
  usage?: 用量字段
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
      tool_calls?: Array<{
        index?: number
        id?: string
        function?: { name?: string; arguments?: string }
      }>
    }
    finish_reason?: string | null
    message?: {
      content?: string | null
      tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>
    }
  }>
  error?: { message?: string }
}

/** 流式对话：逐段产出正文 / 思考 / 工具调用 */
/**
 * 空闲超时：每次收到新数据就重新计时，只有连续「空闲毫秒」没有任何产出才中止。
 * 这样长回答（长代码、长文档）不会被整轮硬超时误杀，而真正挂死的服务也能被及时掐断。
 */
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

export async function* 流式对话(
  设置: 应用设置,
  消息: 消息负载[],
  工具: unknown[],
  信号?: AbortSignal,
  会话id?: string,
  选项: { 记录用量?: boolean; 直连?: boolean; 技能?: string; 空闲超时毫秒?: number } = {}
): AsyncGenerator<补全事件> {
  if (设置.当前模型运行器 === '内置GGUF' && 设置.当前本地模型路径) {
    const 开始时间 = Date.now()
    let 输出文本 = ''
    let 状态 = '成功'
    let 错误记录 = ''
    let 用量: { promptTokens: number; completionTokens: number; totalTokens: number; estimated: boolean } | null = null
    try {
      for await (const 事件 of 本地流式生成(设置, 消息, 工具, 信号)) {
        if (事件.type === 'content') 输出文本 += 事件.text
        if (事件.type === 'usage') 用量 = 事件.usage
        yield 事件
      }
    } catch (错误) {
      状态 = '失败'
      错误记录 = 错误 instanceof Error ? 错误.message : String(错误)
      throw 错误
    } finally {
      const 输入token = 用量?.promptTokens || 估算输入token(消息, 工具)
      const 输出token = 用量?.completionTokens || Math.max(0, 估算文本token(输出文本))
      if (选项.记录用量 !== false) {
        记录模型用量({
          conversationId: 会话id,
          model: 设置.model || '本地 GGUF',
          provider: '内置 GGUF',
          promptTokens: 输入token,
          completionTokens: 输出token,
          totalTokens: 用量?.totalTokens || 输入token + 输出token,
          durationMs: Date.now() - 开始时间,
          retryCount: 0,
          status: 状态,
          estimated: true,
          error: 错误记录
        })
      }
    }
    return
  }

  const 目标 = await 实际请求目标(设置, Boolean(选项.直连))
  const 地址 = 补全地址(目标.baseUrl, 目标.modelPath)
  const 模型 = 设置.model || '未命名模型'
  const 输入估算 = 估算输入token(消息, 工具)
  const 开始时间 = Date.now()
  let 重试次数 = 0
  let 请求状态 = '成功'
  let 错误记录 = ''
  let 收到用量: { promptTokens: number; completionTokens: number; totalTokens: number; estimated: boolean } | null = null
  let 输出文本 = ''
  let 实际服务商 = 目标.经网关 ? `自有网关 / ${接口名(设置.baseUrl)}` : 接口名(设置.baseUrl)
  let 上次用量播报 = 0
  // 模型库用这个计数显示“本机正在跑多少个请求”，请求结束（含失败）必须释放
  const 结束活跃 = 开始活跃请求(设置.baseUrl, 设置.model)

  // 用户点「停止」的 signal + 空闲超时：服务端挂住时不会让界面永远停在「生成中」，
  // 但只要有数据在流就一直继续，不再整轮固定 4 分钟硬砍
  const 空闲 = 创建空闲超时(Math.max(15_000, 选项.空闲超时毫秒 ?? 90_000))
  const 合并信号 = 信号 ? AbortSignal.any([信号, 空闲.signal]) : 空闲.signal

  const 请求体: Record<string, unknown> = {
    model: 目标.模型,
    messages: 消息,
    temperature: 设置.temperature,
    stream: true
  }
  if (工具.length > 0) {
    请求体.tools = 工具
    请求体.tool_choice = 'auto'
  }
  // 思考强度：低=直接给答案（关闭思考）、高=显式要求详尽推理、中=不干预走模型默认
  if (设置.思考强度 === '低') 请求体.reasoning_effort = 'none'
  else if (设置.思考强度 === '高') 请求体.reasoning_effort = 'high'

  try {
    for (let 尝试 = 1; ; 尝试 += 1) {
      if (信号?.aborted) throw new Error('已停止生成')
      // 重试间隔也算空闲等待，但重试本身要给它一个新的计时窗口
      空闲.触摸()
      let 响应: Response
      try {
        响应 = await fetch(地址, {
          method: 'POST',
          headers: {
            ...目标.头,
            ...(目标.经网关 && 选项.技能?.trim() ? { 'x-xiaom-skill': 选项.技能.trim() } : {})
          },
          body: JSON.stringify(请求体),
          signal: 合并信号
        })
      } catch (错误) {
        if (信号?.aborted) throw new Error('已停止生成')
        const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
        if (空闲.已超时()) throw new 模型请求错误('模型服务 90 秒内没有返回任何响应，本轮已中断。', 0, true)
        if (/abort/i.test(文本)) throw new Error('已停止生成')
        throw new 模型请求错误(`连接模型服务失败：${文本}`, 0, true)
      }
      // 收到响应头就开始算「有产出」，之后的每个数据块再刷新一次空闲计时
      空闲.触摸()

      if (!响应.ok) {
        let 错误文本 = ''
        try {
          错误文本 = await 读取错误(响应)
        } catch {
          错误文本 = `模型接口返回 HTTP ${响应.status}`
        }
        const 是额度耗尽 = 额度耗尽(错误文本)
        const 是断网 = 响应.status === 502 && /error sending request|网络请求失败|connection refused|dns|无法连接/i.test(错误文本)
        // 少数服务商不认 reasoning_effort 字段：去掉后重试一次，别让整轮对话失败
        if (请求体.reasoning_effort && (响应.status === 400 || 响应.status === 422)) {
          delete 请求体.reasoning_effort
          continue
        }
        const 可重试 = !是额度耗尽 && !是断网 && (可重试状态(响应.status) || 可重试文本(错误文本))
        if (可重试 && 尝试 <= 最大重试) {
          重试次数 = 尝试
          const 等待 = 等待毫秒(响应, 尝试)
          const 秒 = Math.max(1, Math.ceil(等待 / 1000))
          yield {
            type: 'status',
            text: `模型通道触发限流，${秒} 秒后自动重试（第 ${尝试} 次，最多 ${最大重试} 次）`
          }
          await 可中止等待(等待, 信号)
          continue
        }
        throw new 模型请求错误(错误文本, 响应.status, 可重试)
      }
      if (!目标.经网关) 记录响应额度(设置.baseUrl, 设置.model, 响应.headers)
      if (!响应.body) throw new 模型请求错误('模型接口没有返回流式内容', 响应.status, true)
      const 网关头 = 响应.headers.get('x-xiaom-upstream')
      if (网关头) {
        try {
          实际服务商 = decodeURIComponent(网关头)
        } catch {
          实际服务商 = 网关头
        }
      }

      const 读取器 = 响应.body.getReader()
      const 解码器 = new TextDecoder('utf-8')
      let 缓冲 = ''
      const 工具缓冲 = new Map<number, { id: string; name: string; arguments: string }>()

      /**
       * 拼接流式片段：标准 OpenAI 是增量片段，但部分兼容网关会重发「到目前为止的完整值」。
       * 这里用前缀判断同时兼容两种行为，避免拼成 write_filewrite_file。
       */
      const 拼接片段 = (已有: string, 片段: string): string => {
        if (!片段) return 已有
        if (!已有) return 片段
        if (片段 === 已有) return 已有
        if (片段.length > 已有.length && 片段.startsWith(已有)) return 片段
        return 已有 + 片段
      }

      /** 解析单行 SSE，返回本条产生的语义事件（工具调用只累积，不在这里产出） */
      const 解析单行 = (单行: string): 补全事件[] => {
        const 事件: 补全事件[] = []
        const 去掉空白 = 单行.trim()
        if (!去掉空白) return 事件
        if (!去掉空白.startsWith('data:')) return 事件
        const 数据 = 去掉空白.slice(5).trim()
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
                usage: {
                  promptTokens: 输入估算,
                  completionTokens: 输出估算,
                  totalTokens: 输入估算 + 输出估算,
                  estimated: true
                },
                partial: true
              })
              上次用量播报 = 现在
            }
          }

          const 思考 = 增量?.reasoning_content ?? 增量?.reasoning
          if (思考) 事件.push({ type: 'reasoning', text: String(思考) })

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

          // 少数服务在流式里直接给完整 message
          if (首项.message?.tool_calls) {
            for (const 调用 of 首项.message.tool_calls) {
              const 序号 = 工具缓冲.size
              const 名称 = 调用.function?.name ?? ''
              if (!名称) continue
              工具缓冲.set(序号, {
                id: 调用.id ?? '',
                name: 名称,
                arguments: 调用.function?.arguments ?? '{}'
              })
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

      try {
        while (true) {
          if (信号?.aborted) throw new Error('已停止生成')
          const { done, value } = await 读取器.read()
          if (done) break
          空闲.触摸()
          缓冲 += 解码器.decode(value, { stream: true })

          // 按行切分，保留最后一段不完整内容
          const 行 = 缓冲.split(/\r?\n/)
          缓冲 = 行.pop() ?? ''

          for (const 单行 of 行) {
            for (const 单事件 of 解析单行(单行)) yield 单事件
          }
        }

        // 收尾：最后一行可能没有换行符（部分网关/代理会这样），不处理会丢掉正文或工具参数
        const 尾行 = `${缓冲}${解码器.decode()}`
        for (const 片段体 of 尾行.split(/\r?\n/)) {
          for (const 单事件 of 解析单行(片段体)) yield 单事件
        }
      } catch (错误) {
        if (信号?.aborted) throw new Error('已停止生成')
        if (空闲.已超时()) throw new 模型请求错误('模型服务 90 秒内没有返回任何数据，本轮已中断。', 0, true)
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
      错误记录 = ''
    } else {
      请求状态 = '失败'
      错误记录 = 网络错误说明(错误, 地址)
      throw new Error(错误记录)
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
        model: 模型,
        provider: 实际服务商,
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

/** 非流式一次性对话（用于自进化、记忆抽取等后台任务） */
export async function 一次性对话(
  设置: 应用设置,
  消息: 消息负载[],
  选项: { temperature?: number; maxTokens?: number; 记录用量?: boolean; 直连?: boolean; 超时毫秒?: number; 允许思考?: boolean } = {}
): Promise<string> {
  if (设置.当前模型运行器 === '内置GGUF' && 设置.当前本地模型路径) {
    const 开始时间 = Date.now()
    const 输入估算 = 估算输入token(消息, [])
    let 状态 = '成功'
    let 错误记录 = ''
    let 输出 = ''
    try {
      输出 = await 本地一次生成(设置, 消息, {
        temperature: 选项.temperature ?? 设置.temperature,
        maxTokens: 选项.maxTokens
      })
      return 输出
    } catch (错误) {
      状态 = '失败'
      错误记录 = 错误 instanceof Error ? 错误.message : String(错误)
      throw 错误
    } finally {
      const 输出token = Math.max(0, 估算文本token(输出))
      if (选项.记录用量 !== false) {
        记录模型用量({
          model: 设置.model || '本地 GGUF',
          provider: '内置 GGUF',
          promptTokens: 输入估算,
          completionTokens: 输出token,
          totalTokens: 输入估算 + 输出token,
          durationMs: Date.now() - 开始时间,
          retryCount: 0,
          status: 状态,
          estimated: true,
          error: 错误记录
        })
      }
    }
  }

  const 目标 = await 实际请求目标(设置, Boolean(选项.直连))
  const 地址 = 补全地址(目标.baseUrl, 目标.modelPath)
   const 请求体: Record<string, unknown> = {
    model: 目标.模型,
    messages: 消息,
    temperature: 选项.temperature ?? 设置.temperature,
    stream: false
  }
  if (选项.maxTokens) 请求体.max_tokens = 选项.maxTokens
  if (!选项.允许思考 && 支持关闭思考(目标.模型)) {
    请求体.thinking = { type: 'disabled' }
  }

  const 开始时间 = Date.now()
  const 输入估算 = 估算输入token(消息, [])
  let 状态 = '成功'
  let 错误记录 = ''
  let 输出 = ''
  let 收到用量: { promptTokens: number; completionTokens: number; totalTokens: number } | null = null
  const 结束活跃 = 开始活跃请求(设置.baseUrl, 设置.model)

  try {
    const 响应 = await fetch(地址, {
      method: 'POST',
      headers: 目标.头,
      body: JSON.stringify(请求体),
      // 本地小模型生成大 JSON 往往超过 2 分钟，允许调用方放宽；云端仍走默认 120s
      signal: AbortSignal.timeout(Math.max(10_000, 选项.超时毫秒 ?? 120000))
    })

    if (!响应.ok) {
      const 错误文本 = await 读取错误(响应)
      throw new 模型请求错误(错误文本, 响应.status, !额度耗尽(错误文本) && 可重试状态(响应.status))
    }
    if (!目标.经网关) 记录响应额度(设置.baseUrl, 设置.model, 响应.headers)

    const 数据 = (await 响应.json()) as {
      choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> }; finish_reason?: string }>
      usage?: 用量字段
    }
    收到用量 = 解析用量(数据.usage)
    const 结束原因 = 数据.choices?.[0]?.finish_reason ?? ''
    const 思考tokens = Number(数据.usage?.completion_tokens_details?.reasoning_tokens) || 0
    const 内容 = 数据.choices?.[0]?.message?.content
    if (typeof 内容 === 'string') 输出 = 内容
    else if (Array.isArray(内容)) 输出 = 内容.map((段) => 段.text ?? '').join('')
    if (!输出.trim()) {
      if (结束原因 === 'length' && 思考tokens > 0) {
        throw new Error(
          `模型把 ${思考tokens} 个输出 token 全部用于思考，未生成最终回答（finish_reason=length）。请关闭深度思考或提高 max_tokens。`
        )
      }
      throw new Error(`模型返回空内容（finish_reason=${结束原因 || '未知'}），未生成最终回答。`)
    }
    return 输出
  } catch (错误) {
    状态 = '失败'
    错误记录 = 网络错误说明(错误, 地址)
    throw new Error(错误记录)
  } finally {
    const 输出token = 收到用量?.completionTokens || Math.max(0, 估算文本token(输出))
    const 输入token = 收到用量?.promptTokens || 输入估算
    结束活跃()
    if (选项.记录用量 !== false) {
      记录模型用量({
        model: 设置.model || '未命名模型',
        provider: 目标.经网关 ? `自有网关 / ${接口名(设置.baseUrl)}` : 接口名(设置.baseUrl),
        promptTokens: 输入token,
        completionTokens: 输出token,
        totalTokens: 收到用量?.totalTokens || 输入token + 输出token,
        durationMs: Date.now() - 开始时间,
        retryCount: 0,
        status: 状态,
        estimated: !收到用量,
        error: 错误记录
      })
    }
  }
}

/** 设置面板里的“测试连接”：先测普通对话，再测 function calling 是否被触发 */
export async function 测试模型连接(
  设置: 应用设置,
  选项: { 记录用量?: boolean } = { 记录用量: false }
): Promise<连接测试结果> {
  try {
    const 回复 = await 一次性对话(
      设置,
      [
        { role: 'system', content: '你是连接测试助手。' },
        { role: 'user', content: '请只回复两个字：可用' }
      ],
      { temperature: 0, maxTokens: 32, 记录用量: 选项.记录用量 === true, 直连: true }
    )
    const 文本 = 回复.trim()

    // 第二步：给一个最简单的工具，看模型会不会主动发 tool_calls
    let 工具结论 = '未触发（模型直接回复，无法确认是否支持工具调用）'
    let 工具检测失败 = ''
    try {
      const 测试工具 = [
        {
          type: 'function' as const,
          function: {
            name: 'get_current_time',
            description: '查询当前本地时间',
            parameters: { type: 'object' as const, properties: {}, required: [] }
          }
        }
      ]
      const 信号 = AbortSignal.timeout(60000)
      let 调用名单: string[] = []
      for await (const 事件 of 流式对话(
        设置,
        [
          { role: 'system', content: '你可以调用工具。' },
          { role: 'user', content: '请调用工具 get_current_time 查询现在几点，不要直接回答。' }
        ],
        测试工具,
        信号,
        undefined,
        { 直连: true, 记录用量: false }
      )) {
        if (事件.type === 'tool_call') 调用名单 = 事件.calls.map((调用) => 调用.name)
      }
      if (调用名单.includes('get_current_time')) {
        工具结论 = '支持（模型正确发起了 get_current_time 调用）'
      } else if (调用名单.length > 0) {
        工具结论 = `部分支持（模型发起了其它工具：${调用名单.join('、')}）`
      }
    } catch (工具错误) {
      工具检测失败 = 工具错误 instanceof Error ? 工具错误.message : String(工具错误)
      工具结论 = `检测失败：${工具检测失败}`
    }

    return {
      // 对话成功不代表工具调用可用；工具检测异常时不能返回绿色成功
      ok: !工具检测失败,
      message: `对话正常，模型回复：${文本 || '（空）'}；工具调用：${工具结论}`,
      model: 设置.model
    }
  } catch (错误) {
    return { ok: false, message: `连接失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

