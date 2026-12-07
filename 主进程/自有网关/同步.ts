import { 读取模型列表, 读取当前模型id, 读取供应商, 读取供应商密钥 } from '../模型中枢/仓库'
import { 网关控制请求, 启动自有网关, 网关状态 } from './管理'

/**
 * 把神识 模型库里的真实模型与密钥同步到自有网关。
 *
 * 自有网关只持有副本，用来做 provider/model 路由、多账户轮换和故障切换。
 * 每次同步都读取明文 Key，但不会把密钥写进任何前端可见结构。
 */

interface 网关能力 {
  known: boolean
  purpose: string
  tools: boolean
  vision: boolean
  reasoning: boolean
  json: boolean
  stream: boolean
  context_input: number
  context_output: number
  cost_tier: number
}

interface 网关Provider {
  id: string
  type: string
  base_url: string
  api_key: string
  models: string[]
  model_caps: Record<string, 网关能力>
  priority: number
  enabled: boolean
  accounts: Array<{ id: string; api_key: string; weight?: number; enabled?: boolean }>
  headers: Record<string, string>
  timeout_secs: number
  failure_threshold: number
  cooldown_secs: number
  max_retries: number
  notes: string
}

interface 网关配置 {
  providers: 网关Provider[]
  routes: Record<string, string[]>
  revision?: number
  router: {
    auto_models: string[]
    default_targets: string[]
    simple_targets: string[]
    code_targets: string[]
    reasoning_targets: string[]
    enabled?: boolean
    max_attempts?: number
    smart_classify?: boolean
    semantic?: boolean
    skill_routes?: Record<string, string[]>
    auto_targets?: string[]
  }
  [键: string]: unknown
}

function 判断协议(服务商: string, baseUrl: string): string {
  const 文本 = `${服务商} ${baseUrl}`.toLowerCase()
  if (文本.includes('anthropic') || 文本.includes('claude')) return 'anthropic'
  if (文本.includes('gemini') || 文本.includes('generativelanguage') || 文本.includes('google')) return 'gemini'
  return 'openai_compatible'
}

function 解析请求头(原文: string): Record<string, string> {
  const 文本 = String(原文 ?? '').trim()
  if (!文本) return {}
  try {
    const 对象 = JSON.parse(文本) as unknown
    if (!对象 || typeof 对象 !== 'object' || Array.isArray(对象)) return {}
    const 头: Record<string, string> = {}
    for (const [键, 值] of Object.entries(对象 as Record<string, unknown>)) {
      if (typeof 值 === 'string') 头[键] = 值
    }
    return 头
  } catch {
    return {}
  }
}

function 目标(模型id: string, 模型名: string): string {
  return `${模型id}/${模型名}`
}

export interface 同步结果 {
  ok: boolean
  模型数: number
  路由: string[]
  错误: string
}

export interface 分流候选 {
  目标: string
  名称: string
  模型: string
  用途: string
  服务商: string
}

type 分流角色 = 'code' | 'reasoning' | 'simple'

function 候选文本(候选: 分流候选): string {
  return `${候选.名称} ${候选.模型} ${候选.用途} ${候选.服务商}`.toLowerCase()
}

function 分流评分(角色: 分流角色, 文本: string): number {
  const 命中 = (表达式: RegExp, 分值: number) => (表达式.test(文本) ? 分值 : 0)
  if (角色 === 'code') {
    return Math.max(
      命中(/coder|coding|\bcode\b|代码|编程|developer/i, 6),
      命中(/qwen|deepseek/i, 2),
      命中(/\bpro\b|\bmax\b/i, 1)
    )
  }
  if (角色 === 'reasoning') {
    return Math.max(
      命中(/reasoner|reasoning|thinking|推理|深度思考|\br1\b|\bo1\b|\bo3\b/i, 6),
      命中(/\bpro\b|\bmax\b|opus/i, 2),
      命中(/deepseek/i, 1)
    )
  }
  return Math.max(
    命中(/flash|mini|small|lite|fast|turbo|haiku|轻量|极速|快速/i, 6),
    命中(/free|免费/i, 3),
    命中(/glm|ernie/i, 1)
  )
}

/** 按模型用途给代码/推理/日常各挑一个目标；用户手工设过且仍有效的分类目标优先保留。 */
export function 选择分流目标(
  候选: 分流候选[],
  默认目标: string,
  旧路由?: { default_targets?: string[]; code_targets?: string[]; reasoning_targets?: string[]; simple_targets?: string[]; auto_targets?: string[] }
): { default_targets: string[]; code_targets: string[]; reasoning_targets: string[]; simple_targets: string[]; auto_targets: string[] } {
  const 默认 = 默认目标 || 候选[0]?.目标 || ''
  const 可选 = new Set(候选.map((项) => 项.目标))
  const 旧默认 = 旧路由?.default_targets?.[0]
  const 旧自动 = new Set(Array.isArray(旧路由?.auto_targets) ? 旧路由.auto_targets : [])
  const 旧三项 = [旧路由?.code_targets?.[0], 旧路由?.reasoning_targets?.[0], 旧路由?.simple_targets?.[0]].filter(
    (项): 项 is string => Boolean(项)
  )
  const 旧三项全同 = 旧三项.length === 3 && 旧三项.every((项) => 项 === 旧三项[0])
  const 是自动写入 = (值: string): boolean => {
    if (旧自动.has(值)) return true
    if (旧自动.size > 0) return false
    // 没有标记的旧配置：四类全写默认，或三项完全相同，都是旧版同步留下的自动值。
    return 值 === 旧默认 || 旧三项全同
  }
  const 选 = (角色: 分流角色, 旧列表?: string[]): { 目标: string[]; 手工?: string } => {
    const 旧值 = Array.isArray(旧列表) ? 旧列表[0] : ''
    if (旧值 && 可选.has(旧值) && 旧值 !== 默认 && !是自动写入(旧值)) {
      return { 目标: 默认 ? [旧值, 默认] : [旧值], 手工: 旧值 }
    }
    const 排序 = [...候选].sort((甲, 乙) => {
      const 分差 = 分流评分(角色, 候选文本(乙)) - 分流评分(角色, 候选文本(甲))
      if (分差 !== 0) return 分差
      // 同分时优先非默认模型，避免“自动分流”又落回当前模型。
      return Number(甲.目标 === 默认) - Number(乙.目标 === 默认)
    })
    const 最佳 = 排序.find((项) => 分流评分(角色, 候选文本(项)) > 0)
    if (最佳 && 最佳.目标 !== 默认) return { 目标: 默认 ? [最佳.目标, 默认] : [最佳.目标] }
    return { 目标: 默认 ? [默认] : [] }
  }
  const 代码 = 选('code', 旧路由?.code_targets)
  const 推理 = 选('reasoning', 旧路由?.reasoning_targets)
  const 日常 = 选('simple', 旧路由?.simple_targets)
  const 手工目标 = new Set([代码.手工, 推理.手工, 日常.手工].filter((项): 项 is string => Boolean(项)))
  return {
    default_targets: 默认 ? [默认] : [],
    code_targets: 代码.目标,
    reasoning_targets: 推理.目标,
    simple_targets: 日常.目标,
    // 手工目标不属于自动写入，后续同步必须继续保留。
    auto_targets: Array.from(
      new Set([...代码.目标, ...推理.目标, ...日常.目标].filter((项) => Boolean(项) && !手工目标.has(项)))
    )
  }
}

export async function 同步模型到自有网关(): Promise<同步结果> {
  if (!网关状态().running) {
    const 状态 = await 启动自有网关()
    if (!状态.running) return { ok: false, 模型数: 0, 路由: [], 错误: 状态.error || '自有网关未运行' }
  }

  let 配置: 网关配置
  try {
    const 结果 = await 网关控制请求<{ config: 网关配置 }>('/control/config')
    配置 = 结果.config
  } catch (错误) {
    return { ok: false, 模型数: 0, 路由: [], 错误: 错误 instanceof Error ? 错误.message : String(错误) }
  }

  const 当前id = 读取当前模型id()
  const 可接入 = 读取模型列表()
    .filter((模型) => 模型.启用 && 模型.来源 === '云端' && 模型.供应商id)
    .map((模型) => {
      const 供应商 = 读取供应商(模型.供应商id)
      return {
        id: 模型.id,
        名称: 模型.名称,
        用途: 模型.用途,
        服务商: 供应商?.名称 || '',
        baseUrl: 供应商?.baseUrl || '',
        model: 模型.模型标识,
        modelHeaders: 供应商?.请求头 || '',
        apiKey: 读取供应商密钥(模型.供应商id),
        当前: 模型.id === 当前id,
        能力: {
          known: true,
          purpose: 模型.用途,
          tools: Boolean(模型.工具调用),
          vision: Boolean(模型.图片输入),
          reasoning: Boolean(模型.推理模式),
          // 云端对话接口普遍支持 JSON 输出与流式；模型库暂未单列这两项。
          json: 模型.用途 === '通用' || 模型.用途 === '视觉',
          stream: true,
          context_input: Number(模型.上下文输入) || 0,
          context_output: Number(模型.上下文输出) || 0,
          cost_tier: 0
        } satisfies 网关能力
      }
    })
    .filter((项) => /^https?:\/\//i.test(项.baseUrl) && Boolean(项.model))

  if (可接入.length === 0) {
    return { ok: false, 模型数: 0, 路由: [], 错误: '模型中枢里没有可经 HTTP 接入的启用云端模型' }
  }

  // 保留用户手工添加的 Provider；每次同步只重写 m-* 开头的模型库映射
  const 保留 = 配置.providers.filter((项) => !String(项.id).startsWith('m-'))
  const 新Provider: 网关Provider[] = []
  const 新路由: Record<string, string[]> = { ...(配置.routes ?? {}) }
  const 路由名: string[] = []
  const 候选: 分流候选[] = []
  for (const [序号, 模型] of 可接入.entries()) {
    const 协议 = 判断协议(模型.服务商, 模型.baseUrl)
    const 键 = 模型.id
    const 上游 = 模型.model.trim()
    新Provider.push({
      id: 键,
      type: 协议,
      base_url: 模型.baseUrl.trim(),
      api_key: 模型.apiKey,
      models: [上游],
      model_caps: { [上游]: 模型.能力 },
      priority: 10 + 序号,
      enabled: true,
      accounts: [],
      headers: 解析请求头(模型.modelHeaders),
      timeout_secs: 120,
      failure_threshold: 3,
      cooldown_secs: 20,
      max_retries: 2,
      notes: `神识模型库同步：${模型.名称}`
    })
    const 路由目标 = [目标(键, 上游)]
    新路由[模型.id] = 路由目标
    新路由[键] = 路由目标
    路由名.push(模型.id)
    候选.push({
      目标: 路由目标[0],
      名称: 模型.名称,
      模型: 上游,
      用途: 模型.用途,
      服务商: 模型.服务商
    })
    // 当前模型额外给一个稳定别名，聊天层不需要写死具体模型 id
    if (模型.当前) {
      新路由['app-current'] = 路由目标
      新路由['xiaom-current'] = 路由目标
    }
  }

  const 当前目标 = 新路由['app-current'] ?? (新Provider[0] ? [目标(新Provider[0].id, 新Provider[0].models[0])] : [])
  配置.providers = [...保留, ...新Provider]
  配置.routes = 新路由
  const 分流目标 = 选择分流目标(候选, 当前目标[0] ?? '', 配置.router)
  配置.router = {
    ...(配置.router ?? {}),
    auto_models: Array.from(new Set([...(配置.router?.auto_models ?? []), 'auto', 'app-current', ''])).filter((项) => 项 !== ''),
    ...分流目标
   }

  try {
    const 版本参数 = Number.isFinite(Number(配置.revision)) ? `&revision=${Number(配置.revision)}` : ''
    await 网关控制请求(`/control/config?keep_cache=true${版本参数}`, { method: 'POST', body: 配置 })
  } catch (错误) {
    return { ok: false, 模型数: 可接入.length, 路由: 路由名, 错误: 错误 instanceof Error ? 错误.message : String(错误) }
  }
  return { ok: true, 模型数: 可接入.length, 路由: 路由名, 错误: '' }
}
