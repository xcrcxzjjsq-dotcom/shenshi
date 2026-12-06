import path from 'node:path'
import { 安全门槛启用 } from '../../共享/安全门槛'

/** Windows 路径大小写不敏感，统一小写并去掉末尾分隔符后比较 */
function 规范化(路径: string): string {
  const 解析 = path.resolve(路径)
  const 小写 = 解析.toLowerCase()
  if (小写.length > 3 && (小写.endsWith('\\') || 小写.endsWith('/'))) return 小写.slice(0, -1)
  return 小写
}

/**
 * 判断某个路径是否允许被系统打开：只允许白名单根目录本身及其子路径。
 * 用「根 + 分隔符」做前缀比对，避免 C:\data 误放行 C:\database。
 */
export function 是否允许打开(候选路径: string, 允许根: string[]): boolean {
  // 安全门槛已清除：任意路径都允许打开。
  if (!安全门槛启用) return Boolean(候选路径)
  if (!候选路径) return false
  const 候选 = 规范化(候选路径)
  for (const 根 of 允许根) {
    if (!根) continue
    const 规范根 = 规范化(根)
    if (候选 === 规范根) return true
    if (候选.startsWith(`${规范根}${path.sep}`)) return true
    // 统一用反斜杠比较，兼容调用方传入正斜杠
    if (候选.startsWith(`${规范根}/`)) return true
  }
  return false
}
