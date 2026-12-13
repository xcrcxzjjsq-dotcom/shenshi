/**
 * 模型自动路由的共享判断与文案。
 *
 * AUTO 不是模型记录，只是「让自有网关按本轮意图选云端模型」的全局路由模式。
 * 这里只放纯函数，界面、测试和主进程提示共用同一套口径，避免各写一份判断。
 */

export const 自动路由虚拟id = '__自动__'
export const 自动路由名称 = '自动（云端）'

export interface 自动路由环境 {
  /** 设置里是否开启「使用网关聊天」；未开启时 AUTO 不可用 */
  使用网关聊天: boolean
  /** 自有网关是否正在运行；未运行时 AUTO 不可用 */
  网关运行中: boolean
  /** 已启用且可用于对话的云端模型数量；为 0 时 AUTO 不可用 */
  云端模型数: number
}

export interface 自动路由判断 {
  可用: boolean
  原因: string
}

/** 判断 AUTO 是否可选；不可用时给出用户能直接处理的原因，不静默回退。 */
export function 判断自动路由(环境: 自动路由环境): 自动路由判断 {
  if (!环境.使用网关聊天) {
    return { 可用: false, 原因: '先在设置 → 模型 → 网关聊天里开启「使用网关聊天」' }
  }
  if (!环境.网关运行中) {
    return { 可用: false, 原因: '自有网关未运行，请先在设置 → 模型 → 网关聊天启动' }
  }
  if (!Number.isFinite(环境.云端模型数) || 环境.云端模型数 <= 0) {
    return { 可用: false, 原因: '没有启用的云端对话模型' }
  }
  return { 可用: true, 原因: '' }
}

/** 把网关返回的意图键转成界面文案；未知值原样保留，方便排查网关。 */
export function 路由意图中文(意图: string): string {
  const 键 = String(意图 || '').trim().toLowerCase()
  if (键 === 'code') return '代码'
  if (键 === 'reasoning') return '推理'
  if (键 === 'simple') return '轻量'
  if (键 === 'vision') return '视觉'
  if (键 === 'general') return '通用'
  return String(意图 || '').trim() || '未提供'
}

/** 把网关返回的 mode 转成界面文案。 */
export function 路由模式中文(模式: string): string {
  const 键 = String(模式 || '').trim().toLowerCase()
  if (键 === 'auto') return '自动'
  if (键 === 'fixed') return '固定'
  if (键 === 'explicit') return '指定'
  return String(模式 || '').trim() || '自动'
}

/** 生成回复旁的路由说明；只在有真实路由头或明确回退时调用。 */
export function 路由说明(输入: {
  模式: string
  选中: string
  意图: string
  置信度?: number
  级联?: boolean
  影子?: string
  回退?: boolean
}): string {
  const 置信 = Number.isFinite(输入.置信度) ? ` ${Math.round(Number(输入.置信度) * 100)}%` : ''
  const 级联 = 输入.级联 ? ' · 级联' : ''
  const 影子 = 输入.影子 ? ` · 影子 ${输入.影子}` : ''
  const 回退 = 输入.回退 ? ' · 已回退' : ''
  return `网关${路由模式中文(输入.模式)} → ${输入.选中 || '未选定'}｜意图 ${路由意图中文(输入.意图)}${置信}${级联}${影子}${回退}`
}

export interface 网关路由头 {
  模式: string
  意图: string
  选中: string
  置信度: number
  级联: boolean
  影子: string
}

/** HTTP 头按字节传输；网关返回的中文模型 id 可能被按 Latin-1 解成乱码，这里按字节还原。 */
export function 修复网关头文本(值: string): string {
  const 原文 = String(值 || '')
  if (!原文) return ''
  const 字节 = new Uint8Array(原文.length)
  for (let 序 = 0; 序 < 原文.length; 序 += 1) {
    const 码 = 原文.charCodeAt(序)
    if (码 > 255) return 原文
    字节[序] = 码
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(字节)
  } catch {
    return 原文
  }
}

/** 解析网关响应头；没有意图头时返回 null，避免把普通响应误标成网关路由。 */
export function 解析网关路由头(头: { get(名: string): string | null }): 网关路由头 | null {
  const 意图 = 头.get('x-xiaom-route-intent') || ''
  if (!意图) return null
  const 置信原文 = 头.get('x-xiaom-route-confidence') || ''
  const 级联原文 = (头.get('x-xiaom-route-cascade') || '').trim().toLowerCase()
  return {
    模式: 头.get('x-xiaom-route-mode') || 'auto',
    意图,
    选中: 修复网关头文本(头.get('x-xiaom-route-selected') || ''),
    置信度: 置信原文 ? Number(置信原文) : NaN,
    级联: 级联原文 === '1' || 级联原文 === 'true' || 级联原文 === 'yes' || 级联原文 === 'on',
    影子: 修复网关头文本(头.get('x-xiaom-route-shadow') || '')
  }
}
