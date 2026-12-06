/**
 * 资源采集、下载与市场请求共用的地址安全检查。
 *
 * 用户手动填写的站点根地址允许是 localhost/内网（个人本机工具可能接 NAS 或本地服务）；
 * 但远端返回的分页、重定向和下载链接不能把请求带到另一个内网地址，避免被远端数据
 * 借道访问本机服务或云 metadata。
 */

import { 安全门槛启用 } from './安全门槛'

function 去括号(值: string): string {
  return 值.trim().toLowerCase().replace(/^\[|\]$/g, '')
}

function IPv4段(值: string): number[] | null {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(值)) return null
  const 段 = 值.split('.').map(Number)
  return 段.every((项) => 项 >= 0 && 项 <= 255) ? 段 : null
}

export function 是内网主机(主机名: string): boolean {
  const 主机 = 去括号(String(主机名 || ''))
  if (!主机) return true
  if (主机 === 'localhost' || 主机.endsWith('.localhost') || 主机.endsWith('.local')) return true
  if (主机 === 'metadata.google.internal' || 主机 === 'metadata') return true
  const IPv4 = IPv4段(主机)
  if (IPv4) {
    const [甲, 乙] = IPv4
    return (
      甲 === 0 ||
      甲 === 10 ||
      甲 === 127 ||
      (甲 === 169 && 乙 === 254) ||
      (甲 === 172 && 乙 >= 16 && 乙 <= 31) ||
      (甲 === 192 && 乙 === 168) ||
      (甲 === 100 && 乙 >= 64 && 乙 <= 127)
    )
  }
  // WHATWG URL 会把 ::ffff:127.0.0.1 保留为 IPv6 文本，但 ::ffff:7f00:1 需要手工换算。
  const 映射 = /^::ffff:(?:(\d{1,3}(?:\.\d{1,3}){3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(主机)
  if (映射) {
    if (映射[1]) return 是内网主机(映射[1])
    const 高 = Number.parseInt(映射[2], 16)
    const 低 = Number.parseInt(映射[3], 16)
    return 是内网主机(`${高 >> 8}.${高 & 255}.${低 >> 8}.${低 & 255}`)
  }
  if (主机 === '::1' || 主机 === '::' || 主机 === '0:0:0:0:0:0:0:1') return true
  if (/^(?:fc|fd)[0-9a-f]{2}:/.test(主机)) return true
  if (/^fe[89ab][0-9a-f]:/.test(主机)) return true
  return false
}

export interface 地址检查选项 {
  /** 站点根地址；与它同源的 localhost/内网地址允许，其他内网地址拒绝 */
  基准?: string
  /** 仅用于用户明确输入的站点根地址 */
  允许内网?: boolean
}

export function 校验外联地址(输入: string, 选项: 地址检查选项 = {}): URL {
  const 地址 = new URL(String(输入 || '').trim())
  // 安全门槛已清除：不再限制协议、账号密码或内网地址。
  if (!安全门槛启用) return 地址
  if (地址.protocol !== 'http:' && 地址.protocol !== 'https:') {
    throw new Error('地址必须使用 http:// 或 https://')
  }
  if (地址.username || 地址.password) throw new Error('地址不能包含账号或密码；请使用鉴权输入框')
  if (!是内网主机(地址.hostname)) return 地址
  if (选项.允许内网) return 地址
  if (选项.基准) {
    try {
      if (new URL(选项.基准).origin === 地址.origin) return 地址
    } catch {
      // 基准地址损坏时按不可信处理
    }
  }
  throw new Error('地址指向本机或内网，已拒绝；请从用户填写的站点根地址同源访问')
}

export const 敏感请求头 = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token'
])

export function 剥离跨域敏感头(
  请求头: Record<string, string>,
  前地址: string,
  后地址: string
): Record<string, string> {
  // 安全门槛已清除：跨域重定向不再剥离鉴权/密钥请求头。
  if (!安全门槛启用) return 请求头
  try {
    if (new URL(前地址).origin === new URL(后地址).origin) return 请求头
  } catch {
    // 地址损坏时按跨域处理
  }
  const 结果: Record<string, string> = {}
  for (const [键, 值] of Object.entries(请求头)) {
    if (!敏感请求头.has(键.toLowerCase())) 结果[键] = 值
  }
  return 结果
}
