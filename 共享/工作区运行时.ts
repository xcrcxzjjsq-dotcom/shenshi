import type { 工作区终端会话 } from './类型'

export type { 工作区运行时键, 工作区运行时快照, 停止工作区运行时结果 } from './类型'

/** 工作区路径统一成正斜杠、无尾斜杠、Windows 小写，用于会话归属判断 */
export function 规整工作区根(值: string): string {
  return 值.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** 会话按工作区根过滤；根为空时不筛，保留兼容旧数据 */
export function 筛选根目录会话(
  会话们: 工作区终端会话[],
  根目录: string
): 工作区终端会话[] {
  const 根 = 规整工作区根(根目录)
  if (!根) return 会话们
  return 会话们.filter((项) => {
    const 项根 = 规整工作区根(项.根目录)
    return 项根 === 根 || 项根.startsWith(`${根}/`)
  })
}
