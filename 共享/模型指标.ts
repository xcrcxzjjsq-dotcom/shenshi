/** 模型库与对话选择器共用的纯展示计算；不访问数据库、不发请求。 */

export function 格式token(值: number): string {
  const 数 = Number.isFinite(值) ? Math.max(0, 值) : 0
  if (数 >= 1_000_000) return `${(数 / 1_000_000).toFixed(数 >= 10_000_000 ? 0 : 1)}M`
  if (数 >= 1000) return `${(数 / 1000).toFixed(数 >= 10_000 ? 0 : 1)}K`
  return String(Math.round(数))
}

/** 近 N 分钟 token 总量换算成每分钟速度，保留一位小数 */
export function 计算消耗速度(窗口tokens: number, 分钟 = 5): number {
  const 时长 = Math.max(1, 分钟)
  const 总量 = Number.isFinite(窗口tokens) ? Math.max(0, 窗口tokens) : 0
  return Math.round((总量 / 时长) * 10) / 10
}

export function 计算成功率(成功: number, 总数: number): number | null {
  const 全部 = Math.max(0, 总数)
  if (全部 <= 0) return null
  const 命中 = Math.min(全部, Math.max(0, 成功))
  return Math.round((命中 / 全部) * 100)
}

/**
 * 负载只用本机实际观测：进行中的请求、近 5 分钟请求量、今日请求占本机上限比例。
 * 它表示“这台机器当前给该模型的压力”，不是供应商全局负载。
 */
export function 计算负载等级(
  活跃请求: number,
  近5分钟请求: number,
  今日请求: number,
  每日请求上限: number
): '空闲' | '轻载' | '中载' | '高载' {
  const 活跃 = Math.max(0, 活跃请求)
  const 近期 = Math.max(0, 近5分钟请求)
  const 今日 = Math.max(0, 今日请求)
  const 上限 = Math.max(0, 每日请求上限)
  const 日占比 = 上限 > 0 ? 今日 / 上限 : 0
  const 分钟请求 = 近期 / 5
  if (活跃 >= 3 || 分钟请求 >= 10 || 日占比 >= 0.8) return '高载'
  if (活跃 >= 1 || 分钟请求 >= 2 || 日占比 >= 0.5) return '中载'
  if (近期 > 0 || 今日 > 0) return '轻载'
  return '空闲'
}

export function 格式余额(余额: number | null, 币种: string): string {
  if (余额 === null || !Number.isFinite(余额)) return '未提供'
  const 数 = Math.abs(余额) >= 1000 ? 余额.toFixed(0) : 余额.toFixed(2)
  if (币种 === 'CNY') return `¥${数}`
  if (币种 === 'USD') return `$${数}`
  if (币种 === 'credits') return `${数} credits`
  return 币种 ? `${数} ${币种}` : 数
}

/** 额度来源的短标签，明确是供应商响应头还是本机额度 */
export function 额度标签(来源: string): string {
  if (来源 === '响应头') return '供应商响应头'
  if (来源 === '官方接口') return '供应商官方接口'
  if (来源 === '本机额度') return '本机额度'
  return 来源 || '未提供'
}
