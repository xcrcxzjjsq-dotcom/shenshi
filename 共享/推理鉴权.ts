import crypto from 'node:crypto'

/**
 * 兼容接口令牌鉴权。
 * 抽成纯函数放在共享层：不依赖 http/electron，便于单测，也避免鉴权逻辑散落在服务实现里。
 */
export interface 鉴权请求头 {
  authorization?: string | string[]
  'x-api-key'?: string | string[]
}

function 单值(值: string | string[] | undefined): string {
  if (Array.isArray(值)) return String(值[0] ?? '').trim()
  return String(值 ?? '').trim()
}

/** 从 Authorization: Bearer 或 x-api-key 取出调用方声明令牌 */
export function 提取请求令牌(头: 鉴权请求头): string {
  const 授权 = 单值(头.authorization)
  if (授权.toLowerCase().startsWith('bearer ')) return 授权.slice(7).trim()
  return 单值(头['x-api-key'])
}

/**
 * 恒时比较：先各自取 SHA-256 摘要再定长比较。
 * 不按字符提前返回、也不因长度不同直接短路，避免调用方从耗时推断令牌前缀。
 */
export function 恒时相等(甲: string, 乙: string): boolean {
  const 甲摘要 = crypto.createHash('sha256').update(甲, 'utf8').digest()
  const 乙摘要 = crypto.createHash('sha256').update(乙, 'utf8').digest()
  return crypto.timingSafeEqual(甲摘要, 乙摘要)
}

/**
 * 令牌通过判定。
 * 空令牌一律拒绝：兼容接口永远需要鉴权，不再把「没配令牌」当成放行。
 */
export function 令牌授权通过(头: 鉴权请求头, 令牌: string): boolean {
  const 有效令牌 = String(令牌 || '').trim()
  if (!有效令牌) return false
  const 提交 = 提取请求令牌(头)
  if (!提交) return false
  return 恒时相等(提交, 有效令牌)
}
