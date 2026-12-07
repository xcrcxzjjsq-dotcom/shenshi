/**
 * 应用壳与小页面共用的本地存储、时间/大小格式化和剪贴板。
 *
 * 这些函数原先只存在于 应用.tsx，浏览页、悬赏页拆出去后各自复制一份会分叉，
 * 统一放在这里后由各处按需导入。
 */
import type { 消息 } from '../../共享/类型'

export const 本地键 = {
  面: '神识.壳.上次面',
  标签列: '神识.壳.标签列',
  浏览开: '神识.壳.浏览开',
  会话: '神识.壳.上次会话',
  会话栏: '神识.对话.会话栏',
  结果区: '神识.对话.结果区',
  草稿: '神识.对话.草稿.',
  滚动: '神识.对话.滚动.',
  浏览会话: '神识.浏览器.会话',
  浏览侧栏: '神识.浏览器.侧栏',
  浏览侧栏宽: '神识.浏览器.侧栏宽',
  浏览AI开: '神识.浏览器.AI开',
  浏览AI宽: '神识.浏览器.AI宽',
  浏览折叠组: '神识.浏览器.折叠组',
  上次权限: '神识.对话.上次权限',
  上次目录: '神识.对话.上次目录',
  隐藏导航: '神识.壳.隐藏导航',
  导航顺序: '神识.壳.导航顺序',
  导航收起: '神识.壳.导航收起',
  导航宽: '神识.壳.导航宽',
  外侧左宽: '神识.对话.外侧左宽',
  外侧右宽: '神识.对话.外侧右宽'
}

/** 工作区可选图标：id 存库，路径用于内联 SVG */
export const 工作区图标们: Array<{ id: string; 名: string; 路径: string }> = [
  { id: 'folder', 名: '文件夹', 路径: 'M2 4.8c0-.7.5-1.3 1.2-1.3h4.1l1.6 1.8h6.7c.7 0 1.2.6 1.2 1.3v8.4c0 .7-.5 1.3-1.2 1.3H3.2c-.7 0-1.2-.6-1.2-1.3V4.8Z' },
  { id: 'monitor', 名: '电脑', 路径: 'M3 4.5h18v11H3zM9 19.5h6M12 15.5v4' },
  { id: 'flask', 名: '实验', 路径: 'M9 3h6l-1.5 5 5 9.5H5.5L10.5 8 9 3Z' },
  { id: 'crown', 名: '皇冠', 路径: 'M3.5 18h17l-1.6-10-4.4 4.2L12 5l-2.5 7.2L5.1 8l-1.6 10Z' },
  { id: 'sparkle', 名: '灵感', 路径: 'M12 3l1.9 5.4L19.5 10l-5.6 1.6L12 17l-1.9-5.4L4.5 10l5.6-1.6L12 3Z' },
  { id: 'grid', 名: '面板', 路径: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' },
  { id: 'target', 名: '目标', 路径: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z' },
  { id: 'leaf', 名: '生长', 路径: 'M5 19c8.3 0 14-5.7 14-14C10.7 5 5 10.7 5 19Zm0 0c1.8-4.2 5.3-7.7 9.5-9.5' },
  { id: 'moon', 名: '夜间', 路径: 'M20 14.2A8 8 0 0 1 9.8 4 8 8 0 1 0 20 14.2Z' },
  { id: 'book', 名: '文档', 路径: 'M5 4.5h13v15H5zM8 4.5v15M10.5 8h4.5M10.5 12h4.5' }
]

/** 工作区可选颜色：id 存库，CSS 变量在调色板里定义 */
export const 工作区颜色们: Array<{ id: string; 变量: string }> = [
  { id: '绿', 变量: '--x-ws-绿' },
  { id: '青', 变量: '--x-ws-青' },
  { id: '蓝', 变量: '--x-ws-蓝' },
  { id: '橙', 变量: '--x-ws-橙' },
  { id: '黄', 变量: '--x-ws-黄' },
  { id: '粉', 变量: '--x-ws-粉' },
  { id: '紫', 变量: '--x-ws-紫' },
  { id: '红', 变量: '--x-ws-红' },
  { id: '灰', 变量: '--x-ws-灰' },
  { id: '墨', 变量: '--x-ws-墨' },
  { id: '靛', 变量: '--x-ws-靛' },
  { id: '薄荷', 变量: '--x-ws-薄荷' }
]

export function 取工作区图标(id?: string): { id: string; 名: string; 路径: string } {
  return 工作区图标们.find((项) => 项.id === id) || 工作区图标们[0]
}

export function 取工作区颜色(id?: string): string {
  const 项 = 工作区颜色们.find((值) => 值.id === id) || 工作区颜色们[0]
  return `var(${项.变量})`
}

/** 取路径最后一段，界面上只显示文件夹名字，完整路径留给 title */
export function 取末段(路径: string): string {
  const 净 = String(路径 || '').replace(/[\\/]+$/, '')
  const 段 = 净.split(/[\\/]/)
  return 段[段.length - 1] || 净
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
