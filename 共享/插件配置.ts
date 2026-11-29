import type { 外部插件配置 } from './类型'

const 插件数量上限 = 100

function 取字段(记录: Record<string, unknown>, ...键: string[]): unknown {
  for (const 名 of 键) {
    if (记录[名] !== undefined && 记录[名] !== null) return 记录[名]
  }
  return undefined
}

function 转参数(值: unknown): string[] {
  if (Array.isArray(值)) return 值.map((项) => String(项)).filter(Boolean)
  if (typeof 值 === 'string' && 值.trim()) return [值.trim()]
  return []
}

function 转环境(值: unknown): Record<string, string> {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
  const 结果: Record<string, string> = {}
  for (const [键, 条目] of Object.entries(值 as Record<string, unknown>)) {
    if (!键) continue
    结果[键] = String(条目 ?? '')
  }
  return 结果
}

function 规范条目(名称: string, 记录: Record<string, unknown>): 外部插件配置 {
  const 地址 = String(取字段(记录, '地址', 'url', 'endpoint') || '')
  const 传输文本 = String(取字段(记录, '传输', 'transport', 'type') || (地址 ? 'http' : 'stdio')).toLowerCase()
  const 传输: 'stdio' | 'http' =
    传输文本 === 'http' || 传输文本 === 'sse' || 传输文本 === 'streamable-http' ? 'http' : 'stdio'
  return {
    名称: String(取字段(记录, '名称', 'name', 'id') || 名称).trim().slice(0, 80),
    传输,
    命令: String(取字段(记录, '命令', 'command') || '').trim(),
    参数: 转参数(取字段(记录, '参数', 'args')),
    地址,
    环境变量: 转环境(取字段(记录, '环境变量', 'env', 'environment')),
    启用: 取字段(记录, '启用', 'enabled') === undefined ? true : Boolean(取字段(记录, '启用', 'enabled'))
  }
}

function 收集容器(容器: unknown): Array<{ 名称: string; 记录: Record<string, unknown> }> {
  if (Array.isArray(容器)) {
    return 容器
      .filter((项): 项 is Record<string, unknown> => Boolean(项) && typeof 项 === 'object')
      .map((项, 序) => ({
        名称: String(取字段(项, '名称', 'name', 'id') || `mcp-${序 + 1}`),
        记录: 项
      }))
  }
  if (容器 && typeof 容器 === 'object') {
    return Object.entries(容器 as Record<string, unknown>)
      .filter(([, 值]) => Boolean(值) && typeof 值 === 'object')
      .map(([名称, 值]) => ({ 名称, 记录: 值 as Record<string, unknown> }))
  }
  return []
}

/**
 * 解析 MCP JSON。兼容常见 mcpServers 对象、servers 数组和单个插件对象。
 * 不合法条目会被过滤，但保留已识别条目；完全无法识别时抛错，避免静默导入空列表。
 */
export function 解析外部插件文本(文本: string): 外部插件配置[] {
  let 对象: unknown
  try {
    对象 = JSON.parse(String(文本 || '').replace(/^\uFEFF/, '').trim())
  } catch (错误) {
    throw new Error(`JSON 格式不正确：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  if (!对象 || typeof 对象 !== 'object') throw new Error('插件文件必须是 JSON 对象或数组')

  const 根 = 对象 as Record<string, unknown>
  const 原始: Array<{ 名称: string; 记录: Record<string, unknown> }> = []
  for (const 键 of ['servers', 'mcpServers', 'plugins', '插件']) {
    if (根[键] !== undefined) 原始.push(...收集容器(根[键]))
  }
  if (Array.isArray(对象)) 原始.push(...收集容器(对象))
  if (原始.length === 0 && (取字段(根, '名称', 'name', 'command', '命令', 'url', '地址') !== undefined)) {
    原始.push({ 名称: String(取字段(根, '名称', 'name') || 'mcp-1'), 记录: 根 })
  }
  if (原始.length === 0) throw new Error('没有找到 MCP 插件配置（需要 servers、mcpServers 或单个插件对象）')

  const 结果: 外部插件配置[] = []
  for (const { 名称, 记录 } of 原始.slice(0, 插件数量上限)) {
    const 项 = 规范条目(名称, 记录)
    if (!项.名称) continue
    if (项.传输 === 'stdio' && !项.命令) continue
    if (项.传输 === 'http' && !项.地址) continue
    结果.push(项)
  }
  if (结果.length === 0) throw new Error('插件条目缺少名称、启动命令或服务地址')
  return 结果
}

export function 序列化外部插件列表(列表: 外部插件配置[]): string {
  return JSON.stringify(
    {
      servers: 列表.map((项) => ({
        名称: 项.名称,
        传输: 项.传输,
        命令: 项.传输 === 'stdio' ? 项.命令 : '',
        参数: 项.传输 === 'stdio' ? 项.参数 : [],
        地址: 项.传输 === 'http' ? 项.地址 : '',
        环境变量: 项.环境变量,
        启用: 项.启用
      }))
    },
    null,
    2
  )
}
