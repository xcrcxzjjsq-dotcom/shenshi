/**
 * 资源采集、下载与市场请求共用的地址安全检查。
 *
 * 默认只允许 http/https；本机回环地址必须与调用方给出的基准地址同源，
 * 其它内网地址默认拒绝，避免把用户本机服务当成公网代理。
 */

interface 地址检查选项 {
  /** 站点根地址；与它同源的 localhost/内网地址允许，其他内网地址拒绝 */
  基准?: string
  /** 仅用于用户明确输入的站点根地址 */
  允许内网?: boolean
}

function 主机名(网址: URL): string {
  return 网址.hostname.toLowerCase().replace(/^\[|\]$/g, '')
}

function 是回环或内网(主机: string): boolean {
  if (!主机) return true
  if (主机 === 'localhost' || 主机.endsWith('.localhost') || 主机.endsWith('.local')) return true
  if (主机 === '::1' || 主机 === '0:0:0:0:0:0:0:1') return true
  if (主机.startsWith('fc') || 主机.startsWith('fd') || 主机.startsWith('fe80:')) return true
  const 段 = 主机.split('.')
  if (段.length === 4 && 段.every((项) => /^\d{1,3}$/.test(项))) {
    const [甲, 乙] = 段.map(Number)
    if (甲 === 10) return true
    if (甲 === 127) return true
    if (甲 === 169 && 乙 === 254) return true
    if (甲 === 172 && 乙 >= 16 && 乙 <= 31) return true
    if (甲 === 192 && 乙 === 168) return true
    if (甲 === 0) return true
  }
  return false
}

function 同源(甲: URL, 乙: URL): boolean {
  return 甲.protocol === 乙.protocol && 甲.hostname.toLowerCase() === 乙.hostname.toLowerCase() && 甲.port === 乙.port
}

export function 校验外联地址(输入: string, 选项: 地址检查选项 = {}): URL {
  const 文本 = String(输入 || '').trim()
  if (!文本) throw new Error('外联地址不能为空')
  let 网址: URL
  try {
    网址 = new URL(文本)
  } catch {
    throw new Error('外联地址格式不正确')
  }
  if (!['http:', 'https:'].includes(网址.protocol)) throw new Error(`不允许的外联协议：${网址.protocol}`)
  if (网址.username || 网址.password) throw new Error('外联地址不能包含账号密码')
  if (选项.允许内网) return 网址
  if (选项.基准) {
    try {
      if (同源(网址, new URL(选项.基准))) return 网址
    } catch {
      // 基准地址不合法时按普通外联处理
    }
  }
  if (是回环或内网(主机名(网址))) {
    throw new Error('内网/本机地址需要与当前站点同源，或由你明确允许内网访问')
  }
  return 网址
}

const 敏感头 = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-goog-api-key',
  'api-key'
])

export function 剥离跨域敏感头(
  请求头: Record<string, string>,
  前地址: string,
  后地址: string
): Record<string, string> {
  try {
    if (同源(new URL(前地址), new URL(后地址))) return { ...请求头 }
  } catch {
    // 地址无法解析时不冒险携带敏感头
  }
  const 出: Record<string, string> = {}
  for (const [键, 值] of Object.entries(请求头 || {})) {
    if (敏感头.has(键.toLowerCase())) continue
    出[键] = 值
  }
  return 出
}
