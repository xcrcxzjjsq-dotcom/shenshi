/**
 * 页面路径：一级 / 二级 / 详情 + 参数。
 *
 * 只做导航契约，不绑定 React、路由库或具体页面：
 * - 应用页：`对话`
 * - 设置页：`设置/通用/界面与传音`
 * - 详情可继续追加，例如 `能力/客卿/某专家`
 *
 * 旧格式由各域适配层兼容；本模块不猜业务。
 */
export interface 页面路径 {
  一级: string
  二级?: string
  详情?: string
  参数?: Record<string, string>
}

function 解码(值: string): string {
  try {
    return decodeURIComponent(值)
  } catch {
    return 值
  }
}

function 规范段(值?: string): string {
  return String(值 || '').trim()
}

/** 段内只转义会破坏路径结构的字符；中文保持可读。 */
function 编码段(值: string): string {
  return 值.replace(/%/g, '%25').replace(/\//g, '%2F').replace(/\?/g, '%3F').replace(/#/g, '%23')
}

/** 生成可持久化、可放进深链的稳定路径；中文保持可读，参数单独编码。 */
export function 页面路径串(路径: 页面路径): string {
  const 一级 = 规范段(路径.一级)
  if (!一级) return ''
  const 段 = [一级, 规范段(路径.二级), 规范段(路径.详情)].filter(Boolean).map(编码段)
  const 参数 = new URLSearchParams()
  for (const [键, 值] of Object.entries(路径.参数 || {})) {
    const 名 = 键.trim()
    if (!名 || 值 === undefined || 值 === null || 值 === '') continue
    参数.set(名, String(值))
  }
  const 查询 = 参数.toString()
  return `${段.join('/')}${查询 ? `?${查询}` : ''}`
}

/** 解析路径；不接受空一级，不把 `页:子页` 这类旧格式猜成新路径。 */
export function 解析页面路径(串?: string | null): 页面路径 | null {
  const 值 = String(串 || '').trim()
  if (!值) return null
  const 问号 = 值.indexOf('?')
  const 路径部分 = 问号 >= 0 ? 值.slice(0, 问号) : 值
  const 查询部分 = 问号 >= 0 ? 值.slice(问号 + 1) : ''
  const 段 = 路径部分
    .split('/')
    .map((项) => 解码(项).trim())
    .filter(Boolean)
  if (!段.length) return null
  const 参数: Record<string, string> = {}
  if (查询部分) {
    const 搜索 = new URLSearchParams(查询部分)
    搜索.forEach((值, 键) => {
      if (键) 参数[键] = 值
    })
  }
  return {
    一级: 段[0],
    二级: 段[1] || undefined,
    详情: 段[2] || undefined,
    参数: Object.keys(参数).length ? 参数 : undefined
  }
}

/** 同路径判断：空二级/空详情视为缺失，参数按集合比较。 */
export function 同页面路径(甲: 页面路径 | null | undefined, 乙: 页面路径 | null | undefined): boolean {
  if (!甲 || !乙) return 甲 === 乙
  if (甲.一级 !== 乙.一级) return false
  if (规范段(甲.二级) !== 规范段(乙.二级)) return false
  if (规范段(甲.详情) !== 规范段(乙.详情)) return false
  const 甲参 = 甲.参数 || {}
  const 乙参 = 乙.参数 || {}
  const 甲键 = Object.keys(甲参).sort()
  const 乙键 = Object.keys(乙参).sort()
  if (甲键.length !== 乙键.length) return false
  return 甲键.every((键, 序) => 键 === 乙键[序] && String(甲参[键]) === String(乙参[键]))
}

/** 返回栈压入：同路径不重复压，最多保留 50 层，避免长会话无限增长。 */
export function 压入路径栈(栈: 页面路径[], 路径: 页面路径): 页面路径[] {
  const 上一 = 栈[栈.length - 1]
  if (同页面路径(上一, 路径)) return 栈
  return [...栈, 路径].slice(-50)
}

/** 从栈顶取上一级；空栈返回 null。 */
export function 弹出路径栈(栈: 页面路径[]): { 栈: 页面路径[]; 路径: 页面路径 | null } {
  if (!栈.length) return { 栈, 路径: null }
  return { 栈: 栈.slice(0, -1), 路径: 栈[栈.length - 1] }
}
