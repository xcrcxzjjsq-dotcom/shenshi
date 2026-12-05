import { 是对话模型标识, type 中枢发现候选, type 中枢发现结果, type 中枢供应商 } from '../../共享/模型中枢'
import { 读取供应商列表, 读取供应商密钥, 读取供应商, 接口名 } from './仓库'

interface 候选原始 {
  来源: 中枢发现候选['来源']
  名称: string
  模型标识: string
  baseUrl: string
  协议: 中枢发现候选['协议']
  上下文?: number
  大小GB?: number
  说明?: string
}

async function 取json(地址: string, 超时 = 4000): Promise<unknown | null> {
  try {
    const 响应 = await fetch(地址, { signal: AbortSignal.timeout(超时) })
    if (!响应.ok) return null
    return await 响应.json()
  } catch {
    return null
  }
}

/** 探测本机 Ollama：/api/tags 给模型列表，/api/show 给上下文 */
export async function 发现Ollama(): Promise<候选原始[]> {
  const 基础 = 'http://127.0.0.1:11434'
  const 数据 = (await 取json(`${基础}/api/tags`)) as { models?: Array<{ name?: string; size?: number; details?: { parameter_size?: string } }> } | null
  if (!数据 || !Array.isArray(数据.models)) return []
  const 结果: 候选原始[] = []
  for (const 项 of 数据.models.slice(0, 200)) {
    const 标识 = String(项.name || '').trim()
    if (!标识) continue
    结果.push({
      来源: 'Ollama',
      名称: 标识,
      模型标识: 标识,
      baseUrl: `${基础}/v1`,
      协议: 'ollama',
      大小GB: Math.round(((Number(项.size) || 0) / 1024 ** 3) * 10) / 10,
      说明: 项.details?.parameter_size ? `Ollama · ${项.details.parameter_size}` : 'Ollama 本机服务'
    })
  }
  return 结果
}

/** 探测 LM Studio：默认 1234 端口的 OpenAI 兼容接口 */
export async function 发现LMStudio(): Promise<候选原始[]> {
  const 基础 = 'http://127.0.0.1:1234/v1'
  const 数据 = (await 取json(`${基础}/models`)) as { data?: Array<{ id?: string }> } | null
  if (!数据 || !Array.isArray(数据.data)) return []
  return 数据.data
    .map((项) => String(项.id || '').trim())
    .filter(Boolean)
    .slice(0, 200)
    .map((标识) => ({
      来源: 'LM Studio' as const,
      名称: 标识,
      模型标识: 标识,
      baseUrl: 基础,
      协议: 'lmstudio' as const,
      说明: 'LM Studio 本机服务'
    }))
}

/** 拉取一个供应商的 /models；兼容 OpenAI 与自定义路径 */
export async function 拉取供应商模型(供应商: 中枢供应商, apiKey?: string): Promise<string[]> {
  const 基础 = String(供应商.baseUrl || '').trim().replace(/\/+$/, '')
  if (!基础) return []
  const 路径 = String(供应商.列表路径 || '').trim().replace(/^\/+/, '')
  const 地址 = 路径 ? (/^https?:\/\//i.test(路径) ? 路径 : `${基础}/${路径}`) : /\/models$/i.test(基础) ? 基础 : `${基础}/models`
  const 头: Record<string, string> = { 'Content-Type': 'application/json' }
  const 密钥 = apiKey !== undefined ? apiKey : 读取供应商密钥(供应商.id)
  if (密钥) 头.Authorization = `Bearer ${密钥}`
  try {
    const 响应 = await fetch(地址, { headers: 头, signal: AbortSignal.timeout(15000) })
    if (!响应.ok) throw new Error(`HTTP ${响应.status}`)
    const 数据 = (await 响应.json()) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string }> }
    const 列表 = Array.isArray(数据.data)
      ? 数据.data.map((项) => String(项.id || ''))
      : Array.isArray(数据.models)
        ? 数据.models.map((项) => String(项.name || ''))
        : []
    return [...new Set(列表.filter(Boolean))].filter(是对话模型标识)
  } catch (错误) {
    throw new Error(`拉取 ${接口名(基础)} 模型失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

function 已在库(候选: 候选原始, 已有: 中枢供应商[]): boolean {
  const 供应商 = 已有.find((项) => 项.baseUrl.toLowerCase() === 候选.baseUrl.toLowerCase())
  return Boolean(供应商)
}

/** 并行探测本机服务与已配置供应商 */
export async function 自动发现(): Promise<中枢发现结果> {
  const 已有 = 读取供应商列表()
  const 提示: string[] = []
  const 候选: 中枢发现候选[] = []

  const [ollama, lmstudio] = await Promise.all([发现Ollama().catch(() => []), 发现LMStudio().catch(() => [])])
  if (ollama.length === 0) 提示.push('未发现本机 Ollama（127.0.0.1:11434）')
  if (lmstudio.length === 0) 提示.push('未发现本机 LM Studio（127.0.0.1:1234）')

  for (const 项 of [...ollama, ...lmstudio]) {
    候选.push({
      id: `${项.来源}:${项.模型标识}`,
      来源: 项.来源,
      名称: 项.名称,
      模型标识: 项.模型标识,
      baseUrl: 项.baseUrl,
      协议: 项.协议,
      上下文: 项.上下文 || 0,
      大小GB: 项.大小GB || 0,
      已在库: 已在库(项, 已有),
      说明: 项.说明 || ''
    })
  }

  for (const 供应商 of 已有.filter((项) => 项.启用 && 项.协议 === 'openai')) {
    try {
      const 列表 = await 拉取供应商模型(供应商)
      for (const 标识 of 列表.slice(0, 30)) {
        候选.push({
          id: `${供应商.id}:${标识}`,
          来源: 'OpenAI 兼容',
          名称: 标识,
          模型标识: 标识,
          baseUrl: 供应商.baseUrl,
          协议: 'openai',
          上下文: 0,
          大小GB: 0,
          已在库: true,
          说明: 供应商.名称
        })
      }
    } catch {
      提示.push(`供应商「${供应商.名称}」模型列表读取失败`)
    }
  }

  return { 候选, 提示 }
}
