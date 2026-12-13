/**
 * 工作区运行时统一门面。
 *
 * 编码、浏览器、终端各自仍是独立实现，但渲染层只面对这一组通道：
 * 读取一次返回三路快照，停止一次按类型分派；关闭页签与停止进程继续分离。
 */
import { 取浏览器窗口, 注册通道 } from './基础'
import type { 注册器 } from './基础'
import {
  关闭编码Shell,
  停止编码运行时,
  启动目录Shell,
  读取编码运行时,
  列出Shell会话
} from '../编码/入口'
import { 关闭内置浏览器, 打开内置浏览器, 读取内置浏览器状态 } from '../浏览器/内置浏览器'
import { 筛选根目录会话, 规整工作区根 } from '../../共享/工作区运行时'
import type {
  工作区运行时快照,
  工作区运行时键,
  停止工作区运行时结果,
  启动工作区运行时结果,
  编码Shell会话
} from '../../共享/类型'
import type { BrowserWindow } from 'electron'

function 安全读取<T>(动作: () => T, 兜底: T, 键: 工作区运行时键, 失败: 工作区运行时键[]): T {
  try {
    return 动作()
  } catch {
    失败.push(键)
    return 兜底
  }
}

export function 读取工作区运行时(根目录 = ''): 工作区运行时快照 {
  const 失败: 工作区运行时键[] = []
  return {
    编码: 安全读取(() => 读取编码运行时(), null, '编码', 失败),
    浏览器: 安全读取(() => 读取内置浏览器状态(), null, '浏览器', 失败),
    终端: 安全读取(() => 筛选根目录会话(列出Shell会话(), 根目录), [], '终端', 失败),
    失败
  }
}

function 终端目标(根目录: string, 当前终端?: 编码Shell会话 | null): Map<string, string> {
  const 目标 = new Map<string, string>()
  for (const 项 of 筛选根目录会话(列出Shell会话(), 根目录)) {
    目标.set(项.id, 项.根目录)
  }
  if (!当前终端?.id) return 目标
  const 根 = 规整工作区根(根目录)
  const 当前根 = 规整工作区根(当前终端.根目录 || '')
  if (!根 || 当前根 === 根 || 当前根.startsWith(`${根}/`)) {
    目标.set(当前终端.id, 当前终端.根目录)
  }
  return 目标
}

function 停止终端运行时(根目录: string, 当前终端?: 编码Shell会话 | null): 停止工作区运行时结果 {
  const 目标 = 终端目标(根目录, 当前终端)
  if (!目标.size) return { ok: true, message: '当前工作区没有终端会话', 数量: 0 }
  let 已关闭 = 0
  let 失败 = 0
  for (const id of 目标.keys()) {
    try {
      const 结果 = 关闭编码Shell(id)
      if (结果.ok) 已关闭 += 1
      else 失败 += 1
    } catch {
      失败 += 1
    }
  }
  return {
    ok: 失败 === 0,
    message: 失败
      ? `已停止 ${已关闭} 个终端会话，${失败} 个未能关闭`
      : `已停止 ${已关闭} 个终端会话`,
    数量: 已关闭
  }
}

export async function 停止工作区运行时(
  键: 工作区运行时键,
  根目录 = '',
  当前终端?: 编码Shell会话 | null
): Promise<停止工作区运行时结果> {
  try {
    if (键 === '编码') return 停止编码运行时()
    if (键 === '浏览器') {
      await 关闭内置浏览器()
      return { ok: true, message: '内嵌浏览器已停止' }
    }
    if (键 === '终端') return 停止终端运行时(根目录, 当前终端)
    return { ok: false, message: '未知的运行时类型' }
  } catch (错误) {
    return { ok: false, message: `停止运行时失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export function 启动工作区运行时(
  键: 工作区运行时键,
  根目录 = '',
  地址 = '',
  窗口: BrowserWindow | null = null
): 启动工作区运行时结果 {
  try {
    if (键 === '终端') {
      const 原根 = String(根目录 || '').trim().replace(/[\\/]+$/, '')
      const 根 = 规整工作区根(原根)
      if (!根) return { ok: false, 键, message: '缺少终端工作目录' }
      const 已有 = 筛选根目录会话(列出Shell会话(), 根).find((项) => !项.忙碌)
      if (已有) return { ok: true, 键, message: '已连接已有终端', 会话: 已有, 复用: true }
      const 会话 = 启动目录Shell(原根)
      return { ok: true, 键, message: '终端已就绪', 会话, 复用: false }
    }
    if (键 === '浏览器') {
      if (!窗口 || 窗口.isDestroyed()) return { ok: false, 键, message: '浏览器所在窗口已关闭' }
      const 状态 = 打开内置浏览器(窗口, String(地址 || ''))
      return { ok: true, 键, message: '内嵌浏览器已打开', 浏览器: 状态 }
    }
    return { ok: false, 键, message: '编码编辑器由右栏视图打开，没有需要启动的后台进程' }
  } catch (错误) {
    return { ok: false, 键, message: `启动运行时失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

export function 注册运行时通道(注册通道: 注册器): void {
  注册通道('运行时:快照', (_事件, 根目录?: string) => 读取工作区运行时(String(根目录 ?? '')))
  注册通道(
    '运行时:启动',
    (事件, 键: string, 根目录?: string, 地址?: string) =>
      启动工作区运行时(
        键 as 工作区运行时键,
        String(根目录 ?? ''),
        String(地址 ?? ''),
        键 === '浏览器' ? 取浏览器窗口(事件) : null
      )
  )
  注册通道(
    '运行时:停止',
    (_事件, 键: string, 根目录?: string, 当前终端?: 编码Shell会话 | null) =>
      停止工作区运行时(键 as 工作区运行时键, String(根目录 ?? ''), 当前终端 ?? null)
  )
}
