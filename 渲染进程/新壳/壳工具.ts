/**
 * 应用壳与小页面共用的本地存储、时间/大小格式化和剪贴板。
 *
 * 这些函数原先只存在于 应用.tsx，浏览页、悬赏页拆出去后各自复制一份会分叉，
 * 统一放在这里后由各处按需导入。
 */
import type { 消息 } from '../../共享/类型'

export const 本地键 = {
  面: '神识.壳.上次面',
  浏览开: '神识.壳.浏览开',
  会话: '神识.壳.上次会话',
  会话栏: '神识.对话.会话栏',
  结果区: '神识.对话.结果区',
  草稿: '神识.对话.草稿.',
  滚动: '神识.对话.滚动.',
  浏览会话: '神识.浏览器.会话',
  上次权限: '神识.对话.上次权限',
  上次目录: '神识.对话.上次目录',
  隐藏导航: '神识.壳.隐藏导航',
  导航顺序: '神识.壳.导航顺序',
  导航收起: '神识.壳.导航收起'
}

export function 读本地(键: string): string {
  try {
    return window.localStorage.getItem(键) || ''
  } catch {
    return ''
  }
}

export function 写本地(键: string, 值: string): void {
  try {
    if (值) window.localStorage.setItem(键, 值)
    else window.localStorage.removeItem(键)
  } catch {
    // 隐私模式或磁盘写满时不影响主流程
  }
}

export function 读本地对象<T>(键: string): T | null {
  try {
    const 原文 = window.localStorage.getItem(键)
    return 原文 ? (JSON.parse(原文) as T) : null
  } catch {
    return null
  }
}

export function 写本地对象(键: string, 值: unknown): void {
  try {
    window.localStorage.setItem(键, JSON.stringify(值))
  } catch {
    // 同上
  }
}

export function 站点名(地址: string): string {
  try {
    const 对象 = new URL(地址)
    if (对象.protocol === 'file:') return '本地文件'
    if (!/^https?:/.test(对象.protocol)) return 对象.protocol.replace(':', '') || '页面'
    return 对象.hostname || 对象.protocol.replace(':', '')
  } catch {
    return ''
  }
}

export function 站点来源(地址: string): string {
  try {
    const 对象 = new URL(地址)
    return /^(https?|file):/.test(对象.protocol) ? `${对象.protocol}//${对象.host}` : ''
  } catch {
    return ''
  }
}

export function 短路径(路径: string, 上限 = 34): string {
  if (!路径) return ''
  const 文 = 路径.replace(/\\/g, '/')
  if (文.length <= 上限) return 文
  return `…/${文.split('/').filter(Boolean).slice(-2).join('/')}`
}

export function 取时间(时间戳: number): string {
  if (!时间戳) return ''
  const 日期 = new Date(时间戳)
  const 时 = String(日期.getHours()).padStart(2, '0')
  const 分 = String(日期.getMinutes()).padStart(2, '0')
  return `${日期.getMonth() + 1}-${日期.getDate()} ${时}:${分}`
}

export function 秒(毫秒: number): string {
  return `${Math.max(0, Math.round(毫秒 / 1000))} 秒`
}

export function 多久前(时间戳: number): string {
  if (!时间戳) return '从未'
  const 差 = Date.now() - 时间戳
  if (差 < 60_000) return '刚刚'
  if (差 < 3600_000) return `${Math.round(差 / 60_000)} 分钟前`
  if (差 < 86400_000) return `${Math.round(差 / 3600_000)} 小时前`
  return `${Math.round(差 / 86400_000)} 天前`
}

export function 字节大小(字节: number): string {
  const 值 = Math.max(0, Number(字节) || 0)
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

/** 粗估上下文 token：中日韩字符约 1.6 字/token，其余约 4 字符/token */
export function 估算上下文用量(消息们: 消息[]): number {
  let 汉字 = 0
  let 其他 = 0
  for (const 项 of 消息们) {
    for (const 字 of 项.content || '') {
      if (字.charCodeAt(0) > 0x2e80) 汉字 += 1
      else 其他 += 1
    }
  }
  return Math.round(汉字 / 1.6 + 其他 / 4)
}

export async function 复制到剪贴板(文本: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(文本)
    return true
  } catch {
    // 继续走选区复制
  }
  const 区 = document.createElement('textarea')
  区.value = 文本
  区.setAttribute('readonly', '')
  区.style.position = 'fixed'
  区.style.left = '-9999px'
  区.style.top = '0'
  document.body.appendChild(区)
  try {
    区.focus()
    区.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    区.remove()
  }
}
