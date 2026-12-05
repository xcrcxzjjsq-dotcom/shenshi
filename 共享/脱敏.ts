/**
 * 诊断包与审计链共用的脱敏工具（纯函数，便于单测）。
 *
 * 目标不是“猜出所有秘密”，而是保证常见的密钥字段、Bearer 头、URL 查询参数
 * 和整段环境变量/请求头不会以原文离开本机。
 */

const 敏感键 = /(api.?key|密钥|令牌|token|password|passwd|secret|credential|authorization|私钥|cookie|session)/i
const 全量隐藏键 = /^(env|environment|headers|请求头)$/i

/** 首尾保留的掩码；短值只显示长度 */
export function 掩码文本(值: string): string {
  const 文本 = String(值 || '')
  if (!文本) return '（未配置）'
  if (文本.length <= 8) return `****（长度 ${文本.length}）`
  return `${文本.slice(0, 4)}****${文本.slice(-4)}（长度 ${文本.length}）`
}

/** 对任意文本做启发式脱敏，适合审计参数、工具结果和日志 */
export function 脱敏文本(文本: string): string {
  let 出 = String(文本 ?? '')
  if (!出) return 出
  // Authorization: Bearer xxx
  出 = 出.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[已隐藏]')
  // apiKey / token / password / secret / 密钥 / 令牌 / 密码 赋值
  出 = 出.replace(
    /((?:api[_-]?key|token|password|passwd|secret|authorization|credential|密钥|令牌|密码)\s*["']?\s*[:=]\s*["']?)([^"'\s,;}]{6,})/gi,
    '$1[已隐藏]'
  )
  // sk-xxx 形式的常见密钥
  出 = 出.replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[已隐藏]')
  // URL 查询参数里的 token/key/password
  出 = 出.replace(/([?&](?:token|key|api_key|access_token|password|secret)=)[^&\s#]+/gi, '$1[已隐藏]')
  return 出
}

/** 递归脱敏设置对象；字符串会走文本规则，敏感键值会走首尾掩码 */
export function 脱敏值(值: unknown, 键 = ''): unknown {
  if (typeof 值 === 'string') {
    if (敏感键.test(键)) return 掩码文本(值)
    if (键 === '外部市场配置' || 键 === '推理MCP配置') {
      try {
        return 脱敏值(JSON.parse(值), 键)
      } catch {
        return 值 ? `[已隐藏] ${键}（长度 ${值.length}）` : ''
      }
    }
    return 脱敏文本(值)
  }
  if (Array.isArray(值)) return 值.map((项) => 脱敏值(项, 键))
  if (值 && typeof 值 === 'object') {
    const 出: Record<string, unknown> = {}
    for (const [子键, 子值] of Object.entries(值)) {
      if (全量隐藏键.test(子键)) {
        出[子键] =
          子值 && typeof 子值 === 'object'
            ? Object.fromEntries(Object.keys(子值 as object).map((名) => [名, '[已隐藏]']))
            : '[已隐藏]'
        continue
      }
      出[子键] = 脱敏值(子值, 子键)
    }
    return 出
  }
  return 值
}

/** 设置对象整体脱敏；返回可直接写进诊断包的普通对象 */
export function 脱敏设置(设置: object): Record<string, unknown> {
  return 脱敏值(设置) as Record<string, unknown>
}
