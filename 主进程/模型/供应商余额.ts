import type { 供应商余额 } from '../../共享/类型'
import { 读取元数据, 写入元数据 } from '../数据层/设置仓库'
import { 解析自定义请求头 } from './客户端'

export interface 余额查询输入 {
  名称: string
  baseUrl: string
  apiKey: string
  modelHeaders?: string
}

function 缓存键(providerId: string): string {
  return `供应商余额:${String(providerId || '').trim()}`
}

function 本机地址(baseUrl: string): boolean {
  try {
    const 主机 = new URL(baseUrl).hostname.toLowerCase()
    return 主机 === 'localhost' || 主机 === '127.0.0.1' || 主机 === '::1' || 主机 === '[::1]'
  } catch {
    return false
  }
}

function 失败(说明: string, 来源 = '未提供'): 供应商余额 {
  return { 状态: '查询失败', 来源, 余额: null, 币种: '', 说明, 查询时间: Date.now() }
}

function 请求头(apiKey: string, modelHeaders: string): Record<string, string> {
  const 头: Record<string, string> = { ...解析自定义请求头(modelHeaders) }
  if (!Object.keys(头).some((键) => 键.toLowerCase() === 'authorization') && apiKey.trim()) {
    头.Authorization = `Bearer ${apiKey.trim()}`
  }
  if (!Object.keys(头).some((键) => 键.toLowerCase() === 'accept')) 头.Accept = 'application/json'
  return 头
}

async function 读取错误(响应: Response): Promise<string> {
  try {
    const 文本 = (await 响应.text()).trim()
    return 文本.slice(0, 160)
  } catch {
    return ''
  }
}

/**
 * 只查询供应商公开文档里明确存在的余额接口：
 * DeepSeek `/user/balance`、Kimi `/v1/users/me/balance`、OpenRouter `/api/v1/credits`。
 * 其他供应商没有公开余额接口时返回“未提供”，不做任何推测。
 */
export async function 查询供应商余额(输入: 余额查询输入): Promise<供应商余额> {
  const baseUrl = String(输入.baseUrl || '').trim()
  let 主机 = ''
  try {
    主机 = new URL(baseUrl).hostname.toLowerCase()
  } catch {
    return 失败('供应商接口地址不合法，无法查询余额')
  }
  if (本机地址(baseUrl)) {
    return { 状态: '未提供', 来源: '本机模型', 余额: null, 币种: '', 说明: '本机模型没有账户余额', 查询时间: Date.now() }
  }
  const 是主机 = (域名: string): boolean => 主机 === 域名 || 主机.endsWith(`.${域名}`)
  const 是DeepSeek = 是主机('deepseek.com')
  const 是Kimi = 是主机('moonshot.cn') || 是主机('moonshot.ai') || 是主机('kimi.com')
  const 是OpenRouter = 是主机('openrouter.ai')
  if (!是DeepSeek && !是Kimi && !是OpenRouter) {
    return {
      状态: '未提供',
      来源: '未提供',
      余额: null,
      币种: '',
      说明: '该供应商没有公开的官方余额接口；不显示推测数值',
      查询时间: Date.now()
    }
  }
  const apiKey = String(输入.apiKey || '').trim()
  if (!apiKey) {
    return { 状态: '未配置', 来源: '官方接口', 余额: null, 币种: '', 说明: '填写 API Key 后才能查询官方余额', 查询时间: Date.now() }
  }
  const 源 = 是DeepSeek ? 'DeepSeek 官方余额接口' : 是Kimi ? 'Kimi 官方余额接口' : 'OpenRouter Credits 接口'
  const 地址 = 是DeepSeek
    ? new URL('/user/balance', baseUrl).toString()
    : 是Kimi
      ? new URL('/v1/users/me/balance', baseUrl).toString()
      : new URL('/api/v1/credits', baseUrl).toString()
  try {
    const 响应 = await fetch(地址, {
      method: 'GET',
      headers: 请求头(apiKey, String(输入.modelHeaders || '')),
      signal: AbortSignal.timeout(15000)
    })
    if (!响应.ok) {
      const 文本 = await 读取错误(响应)
      return 失败(`官方余额接口返回 HTTP ${响应.status}${文本 ? `：${文本}` : ''}`, 源)
    }
    const 数据 = (await 响应.json()) as Record<string, unknown>
    if (是DeepSeek) {
      const 余额列表 = Array.isArray(数据.balance_infos) ? 数据.balance_infos as Array<Record<string, unknown>> : []
      const 选中 = 余额列表.find((项) => String(项.currency || '').toUpperCase() === 'CNY') || 余额列表[0]
      const 数 = Number(选中?.total_balance)
      if (!选中 || !Number.isFinite(数)) return 失败('DeepSeek 余额接口没有返回可用余额', 源)
      return {
        状态: '可用',
        来源: 源,
        余额: 数,
        币种: String(选中.currency || 'CNY').toUpperCase(),
        说明: 数据.is_available === false ? '账户余额不足，API 调用可能被拒绝' : '账户可用余额（含赠金与充值）',
        查询时间: Date.now()
      }
    }
    if (是Kimi) {
      const 数据体 = (数据.data && typeof 数据.data === 'object' ? 数据.data : {}) as Record<string, unknown>
      const 数 = Number(数据体.available_balance)
      if (!Number.isFinite(数)) return 失败('Kimi 余额接口没有返回 available_balance', 源)
      return {
        状态: '可用',
        来源: 源,
        余额: 数,
        币种: 主机.includes('moonshot.ai') ? 'USD' : 'CNY',
        说明: '账户可用余额（含代金券与现金）',
        查询时间: Date.now()
      }
    }
    const 数据体 = (数据.data && typeof 数据.data === 'object' ? 数据.data : {}) as Record<string, unknown>
    const 总额 = Number(数据体.total_credits)
    const 已用 = Number(数据体.total_usage)
    if (!Number.isFinite(总额) || !Number.isFinite(已用)) return 失败('OpenRouter Credits 接口没有返回 total_credits / total_usage', 源)
    return {
      状态: '可用',
      来源: 源,
      余额: Math.round((总额 - 已用) * 100) / 100,
      币种: 'USD',
      说明: '购买额度减去已用额度；需要 Management Key',
      查询时间: Date.now()
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return 失败(`查询官方余额失败：${信息}`, 源)
  }
}

export function 读取供应商余额缓存(providerId: string): 供应商余额 {
  try {
    const 原文 = 读取元数据(缓存键(providerId))
    if (!原文) {
      return { 状态: '未查询', 来源: '官方接口', 余额: null, 币种: '', 说明: '模型页会自动查询官方余额', 查询时间: 0 }
    }
    const 解析 = JSON.parse(原文) as Partial<供应商余额>
    const 状态 = ['可用', '未提供', '未配置', '查询失败'].includes(String(解析.状态))
      ? String(解析.状态) as 供应商余额['状态']
      : '未查询'
    return {
      状态,
      来源: String(解析.来源 || ''),
      余额: typeof 解析.余额 === 'number' ? 解析.余额 : null,
      币种: String(解析.币种 || ''),
      说明: String(解析.说明 || ''),
      查询时间: typeof 解析.查询时间 === 'number' ? 解析.查询时间 : 0
    }
  } catch {
    return { 状态: '未查询', 来源: '官方接口', 余额: null, 币种: '', 说明: '余额缓存读取失败', 查询时间: 0 }
  }
}

export function 写入供应商余额缓存(providerId: string, 余额: 供应商余额): void {
  try {
    写入元数据(缓存键(providerId), JSON.stringify(余额))
  } catch {
    // 缓存失败不能影响模型页
  }
}
