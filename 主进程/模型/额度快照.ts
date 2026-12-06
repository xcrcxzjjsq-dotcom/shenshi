import type { 模型额度快照 } from '../../共享/类型'
import { 取能力 } from '../内核/能力'

// 元数据经内核派发，调用方 '模型'；惰性包装，避免模块循环加载时提前取能力
const 读取元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').读取元数据>) =>
  取能力<typeof import('../数据层/设置仓库').读取元数据>('数据层.读取元数据', '模型')(...参数)
const 写入元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').写入元数据>) =>
  取能力<typeof import('../数据层/设置仓库').写入元数据>('数据层.写入元数据', '模型')(...参数)

function 键(baseUrl: string, model: string): string {
  return `模型额度:${String(baseUrl || '').trim()}::${String(model || '').trim()}`
}

function 整数(原文: string | null): number | null {
  if (原文 === null || 原文 === undefined) return null
  const 数 = Number(String(原文).trim())
  return Number.isFinite(数) && 数 >= 0 ? Math.round(数) : null
}

/** 把 `1s` / `30m` / `2h` 这类速率重置窗口换算成时间戳；无法识别时保留 0 */
function 重置时间(原文: string | null, 现在: number): number {
  if (!原文) return 0
  const 文本 = String(原文).trim()
  const 数 = Number(文本)
  if (Number.isFinite(数) && 数 > 0) {
    if (数 > 1_000_000_000_000) return Math.round(数)
    if (数 > 1_000_000_000) return Math.round(数 * 1000)
    return Math.round(现在 + 数 * 1000)
  }
  const 匹配 = 文本.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/i)
  if (!匹配) {
    const 日期 = Date.parse(文本)
    return Number.isFinite(日期) ? 日期 : 0
  }
  const 值 = Number(匹配[1])
  const 单位 = 匹配[2].toLowerCase()
  const 倍率 = 单位 === 'ms' ? 1 : 单位 === 's' ? 1000 : 单位 === 'm' ? 60000 : 单位 === 'h' ? 3600000 : 86400000
  return Math.round(现在 + 值 * 倍率)
}

function 头(响应头: Headers, 名称: string): string | null {
  return 响应头.get(名称)
}

/**
 * 从供应商真实响应头里读取剩余额度。供应商没有返回这些头时不写任何值，
 * 界面会明确显示“供应商未返回”，不会用本机统计冒充剩余余额。
 */
export function 记录响应额度(baseUrl: string, model: string, 响应头: Headers): void {
  const 现在 = Date.now()
  const 剩余tokens = 整数(头(响应头, 'x-ratelimit-remaining-tokens'))
  const 总tokens = 整数(头(响应头, 'x-ratelimit-limit-tokens'))
  const 剩余请求 = 整数(头(响应头, 'x-ratelimit-remaining-requests'))
  const 总请求 = 整数(头(响应头, 'x-ratelimit-limit-requests'))
  if (剩余tokens === null && 总tokens === null && 剩余请求 === null && 总请求 === null) return
  const 快照: 模型额度快照 = {
    剩余tokens,
    总tokens,
    剩余请求,
    总请求,
    重置时间: 重置时间(头(响应头, 'x-ratelimit-reset-tokens') || 头(响应头, 'x-ratelimit-reset-requests'), 现在),
    查询时间: 现在,
    来源: '响应头'
  }
  try {
    写入元数据(键(baseUrl, model), JSON.stringify(快照))
  } catch {
    // 额度快照失败不能影响对话
  }
}

export function 读取模型额度(baseUrl: string, model: string): 模型额度快照 | null {
  try {
    const 原文 = 读取元数据(键(baseUrl, model))
    if (!原文) return null
    const 解析 = JSON.parse(原文) as Partial<模型额度快照>
    if (!解析 || typeof 解析 !== 'object') return null
    if (
      解析.剩余tokens == null &&
      解析.总tokens == null &&
      解析.剩余请求 == null &&
      解析.总请求 == null
    ) return null
    return {
      剩余tokens: typeof 解析.剩余tokens === 'number' ? 解析.剩余tokens : null,
      总tokens: typeof 解析.总tokens === 'number' ? 解析.总tokens : null,
      剩余请求: typeof 解析.剩余请求 === 'number' ? 解析.剩余请求 : null,
      总请求: typeof 解析.总请求 === 'number' ? 解析.总请求 : null,
      重置时间: typeof 解析.重置时间 === 'number' ? 解析.重置时间 : 0,
      查询时间: typeof 解析.查询时间 === 'number' ? 解析.查询时间 : 0,
      来源: String(解析.来源 || '响应头')
    }
  } catch {
    return null
  }
}
