/**
 * 外部 MCP 插件的统一落盘入口。
 *
 * 市场安装、资源汇聚安装都走这里，避免一条链路调用「设置:保存」、
 * 另一条直接写设置库，导致 MCP 没有重载、设置抽屉也收不到变更广播。
 */
import type { 外部插件配置, 插件安装结果 } from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 广播设置变更 } from '../设置窗口'

// 设置能力经内核派发，调用方 '市场'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '市场')

const 保存设置 = 取能力<typeof import('../数据层/设置仓库').保存设置>('数据层.保存设置', '市场')

const MCP后端 = 取能力模块<typeof import('../推理后端/MCP')>('推理后端.MCP', '市场')
const { 重载MCP } = MCP后端

function 读取服务器们(): 外部插件配置[] {
  const 原文 = 读取设置().推理MCP配置 || '{"servers":[]}'
  try {
    const 值 = JSON.parse(原文) as { servers?: 外部插件配置[] }
    return Array.isArray(值.servers) ? 值.servers.filter((项) => 项 && typeof 项.名称 === 'string') : []
  } catch {
    throw new Error('本地 MCP 配置不是有效 JSON；请先在设置里修复或清空后再安装')
  }
}

function 规范化配置(名称: string, 配置: 外部插件配置): 外部插件配置 {
  const 传输 = 配置.传输 === 'http' ? 'http' : 'stdio'
  if (传输 === 'http' && !配置.地址?.trim()) throw new Error('远程插件缺少服务地址')
  if (传输 === 'stdio' && !配置.命令?.trim()) throw new Error('本地插件缺少启动命令')
  const 图标原文 = String(配置.图标 || '').trim()
  return {
    ...配置,
    名称: String(名称 || 配置.名称 || '').trim(),
    传输,
    命令: 传输 === 'http' ? '' : String(配置.命令 || '').trim(),
    参数: 传输 === 'http' ? [] : (Array.isArray(配置.参数) ? 配置.参数.map(String) : []),
    地址: 传输 === 'http' ? String(配置.地址 || '').trim() : '',
    环境变量: 配置.环境变量 && typeof 配置.环境变量 === 'object' ? { ...配置.环境变量 } : {},
    请求头: 配置.请求头 && typeof 配置.请求头 === 'object' ? { ...配置.请求头 } : undefined,
    启用: Boolean(配置.启用),
    图标: 图标原文 ? 图标原文.slice(0, /^data:image\//i.test(图标原文) ? 200_000 : 512) : undefined,
    市场名称: String(配置.市场名称 || '').trim().slice(0, 80) || undefined,
    描述: String(配置.描述 || '').trim().slice(0, 500) || undefined,
    分类: Array.isArray(配置.分类) ? 配置.分类.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 12) : undefined
  }
}

/**
 * 把一个插件配置写入本机 MCP。返回是否覆盖了同名条目。
 * 覆盖时保留已有环境变量值和用户原先的启用状态，避免安装新版本把已填的 Key 擦掉。
 */
export function 保存本机插件(名称: string, 配置: 外部插件配置, 启用 = false): { 配置: 外部插件配置; 已存在: boolean } {
  const 服务器们 = 读取服务器们()
  const 新配置 = 规范化配置(名称, 配置)
  const 序号 = 服务器们.findIndex((项) => 项.名称.trim().toLowerCase() === 新配置.名称.toLowerCase())
  const 已存在 = 序号 >= 0
  if (序号 >= 0) {
    const 旧 = 服务器们[序号]
    const 合并环境: Record<string, string> = { ...(旧.环境变量 || {}) }
    for (const [键, 值] of Object.entries(新配置.环境变量 || {})) {
      if (String(值 || '').trim()) 合并环境[键] = 值
    }
    新配置.环境变量 = 合并环境
    新配置.请求头 = 新配置.请求头?.Authorization || 新配置.请求头?.authorization ? 新配置.请求头 : (旧.请求头 || 新配置.请求头)
    新配置.启用 = 启用 || Boolean(旧.启用)
    新配置.图标 = 新配置.图标 || 旧.图标
    新配置.市场名称 = 新配置.市场名称 || 旧.市场名称
    新配置.描述 = 新配置.描述 || 旧.描述
    新配置.分类 = 新配置.分类?.length ? 新配置.分类 : 旧.分类
    新配置.来源 = 配置.来源 || 旧.来源 || '本地'
    服务器们[序号] = 新配置
  } else {
    新配置.启用 = 启用
    新配置.来源 = 配置.来源 || '本地'
    服务器们.push(新配置)
  }
  const 序列化 = JSON.stringify({ servers: 服务器们 })
  if (序列化.length > 60000) throw new Error('本地 MCP 配置容量不足；请清理不用的外部插件后再安装')
  保存设置({ 推理MCP配置: 序列化 })
  // 安装只写条目，不代为打开 MCP 总开关与工具权限：
  // 市场来源不可信时，自动授权等于把本机工具执行权交给第三方包。需要用户在设置里显式开启。
  // 设置:保存 通道会做同样的重载与广播；这里直接写库，必须自己补齐，否则新插件要重启后才出现。
  void 重载MCP(读取设置()).catch(() => {})
  广播设置变更()
  return { 配置: 新配置, 已存在 }
}

/** MCP 总开关与工具权限是否都没打开：用于安装后的提示文案 */
function MCP总开关已开(): boolean {
  const 设置 = 读取设置()
  return Boolean(设置.推理MCP启用 && 设置.自有网关.权限.MCP服务器)
}

/**
 * 用户在已安装条目上手动点「启用」时才代为打开 MCP 总开关与权限：
 * 否则条目显示已启用却拿不到任何工具。安装流程不会调用这里。
 */
function 打开MCP总开关(): boolean {
  const 设置 = 读取设置()
  if (设置.推理MCP启用 && 设置.自有网关.权限.MCP服务器) return false
  保存设置({
    推理MCP启用: true,
    自有网关: {
      ...设置.自有网关,
      权限: { ...设置.自有网关.权限, MCP服务器: true }
    }
  })
  return true
}

/**
 * 启用插件时必须同时打开 MCP 总开关与权限开关：重载逻辑在两处任一关闭时直接跳过连接，
 * 只把条目改成“启用”而不开总闸，用户会看到已启用但一个工具都拿不到。
 * 这里保留为用户手动操作时的说明，不再由安装流程自动调用。
 */
export function 安装本机插件(名称: string, 配置: 外部插件配置, 启用 = false): 插件安装结果 {
  const 结果 = 保存本机插件(名称, 配置, 启用)
  const 提示 = MCP总开关已开() ? '' : '；MCP 总开关仍关闭，需在 设置 → 安全 → 权限 手动开启后才会连接'
  return {
    ok: true,
    message: `${结果.已存在 ? `已更新「${名称}」` : `已安装「${名称}」`}并重新加载 MCP${提示}`,
    配置: 结果.配置,
    已存在: 结果.已存在
  }
}

export function 读取本机插件(名称: string): 外部插件配置 | undefined {
  const 目标 = String(名称 || '').trim().toLowerCase()
  return 读取服务器们().find((项) => 项.名称.trim().toLowerCase() === 目标)
}

/** 返回本机 MCP 配置，供内库「法宝 · 已安装」和神识设置页共用。 */
export function 列出本机插件(): 外部插件配置[] {
  return 读取服务器们().map((项) => ({
    ...项,
    参数: [...(项.参数 || [])],
    环境变量: { ...(项.环境变量 || {}) },
    请求头: 项.请求头 ? { ...项.请求头 } : undefined
  }))
}

/** 只切换已存在条目的启用状态，不新增、不删除配置。 */
export function 设置本机插件启用(名称: string, 启用: boolean): 插件安装结果 {
  const 服务器们 = 读取服务器们()
  const 序号 = 服务器们.findIndex((项) => 项.名称.trim().toLowerCase() === String(名称 || '').trim().toLowerCase())
  if (序号 < 0) throw new Error('法宝不存在，可能已被移除')
  const 新配置 = { ...服务器们[序号], 启用: Boolean(启用) }
  服务器们[序号] = 新配置
  const 序列化 = JSON.stringify({ servers: 服务器们 })
  if (序列化.length > 60000) throw new Error('本地 MCP 配置容量不足；请清理不用的外部插件后再切换')
  保存设置({ 推理MCP配置: 序列化 })
  const 开了总闸 = 启用 ? 打开MCP总开关() : false
  void 重载MCP(读取设置()).catch(() => {})
  广播设置变更()
  return {
    ok: true,
    message: `${启用 ? '已启用' : '已停用'}「${新配置.名称}」并重新加载 MCP${开了总闸 ? '（已同时打开 MCP 总开关与权限）' : ''}`,
    配置: 新配置,
    已存在: true
  }
}

/** 供安装事务回滚：把同名插件还原为旧配置，旧配置为空时直接移除。 */
export function 还原本机插件(名称: string, 旧?: 外部插件配置): void {
  const 目标 = String(名称 || '').trim().toLowerCase()
  const 服务器们 = 读取服务器们().filter((项) => 项.名称.trim().toLowerCase() !== 目标)
  if (旧) 服务器们.push(旧)
  const 序列化 = JSON.stringify({ servers: 服务器们 })
  if (序列化.length > 60000) throw new Error('本地 MCP 配置容量不足，无法回滚')
  保存设置({ 推理MCP配置: 序列化 })
  void 重载MCP(读取设置()).catch(() => {})
  广播设置变更()
}

