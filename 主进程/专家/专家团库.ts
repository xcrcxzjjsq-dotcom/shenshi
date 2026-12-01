import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { 数据子目录 } from '../数据层/数据根'
import type { 专家团信息, 专家团写入, 专家团编排 } from '../../共享/类型'

const 库文件名 = '专家团库.json'
const 名称上限 = 40
const 描述上限 = 240
const 成员上限 = 8
const 替补上限 = 6
const 团队上限 = 40
const 默认超时秒 = 45
const 默认预算秒 = 180
const 默认Token预算 = 0
const Token预算上限 = 2_000_000

interface 库文件 {
  版本: 1
  条目: 专家团信息[]
}

function 库路径(): string {
  return path.join(数据子目录('专家团'), 库文件名)
}

function 短文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

function id值(值: unknown, 序: number): string {
  const 原 = String(值 ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
  return 原 || `team-${序 + 1}-${crypto.randomBytes(3).toString('hex')}`
}

function 编排值(值: unknown): 专家团编排 {
  return 值 === '串行' ? '串行' : '并行'
}

function id列表(值: unknown, 上限: number): string[] {
  return Array.isArray(值)
    ? 值
        .map((项) => String(项 || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80))
        .filter(Boolean)
        .filter((项, 位置, 全部) => 全部.indexOf(项) === 位置)
        .slice(0, 上限)
    : []
}

function 超时值(值: unknown): number {
  const 数 = Math.round(Number(值))
  if (!Number.isFinite(数)) return 默认超时秒
  return Math.max(10, Math.min(120, 数))
}

function 预算值(值: unknown): number {
  const 数 = Math.round(Number(值))
  if (!Number.isFinite(数)) return 默认预算秒
  return Math.max(30, Math.min(600, 数))
}

function Token预算值(值: unknown): number {
  const 数 = Math.round(Number(值))
  if (!Number.isFinite(数) || 数 <= 0) return 默认Token预算
  return Math.min(Token预算上限, 数)
}

function 工具名列表(值: unknown): string[] {
  return Array.isArray(值)
    ? [...new Set(值.map((名称) => 短文本(名称, 100)).filter(Boolean))].slice(0, 30)
    : []
}

/** 逐成员 token 上限；只为当前团长/成员/替补保留正整数，0 表示跟随团队、不单独限制 */
function 成员Token预算值(值: unknown, 专家ids: string[]): Record<string, number> | undefined {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return undefined
  const 结果: Record<string, number> = {}
  for (const 专家id of 专家ids.slice(0, 成员上限 + 替补上限 + 1)) {
    const 数 = Math.round(Number((值 as Record<string, unknown>)[专家id]))
    if (!Number.isFinite(数) || 数 <= 0) continue
    结果[专家id] = Math.min(Token预算上限, 数)
  }
  return Object.keys(结果).length > 0 ? 结果 : undefined
}

/** 逐成员工具分配；键必须是当前团长/成员/替补，空数组表示这位专家没有工具 */
function 工具分配值(值: unknown, 专家ids: string[]): Record<string, string[]> | undefined {
  if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return undefined
  const 结果: Record<string, string[]> = {}
  for (const 专家id of 专家ids.slice(0, 成员上限 + 替补上限 + 1)) {
    const 原 = (值 as Record<string, unknown>)[专家id]
    if (!Array.isArray(原)) continue
    结果[专家id] = 工具名列表(原)
  }
  return Object.keys(结果).length > 0 ? 结果 : undefined
}

function 规范化(项: Partial<专家团信息>, 序: number): 专家团信息 | null {
  const 名称 = 短文本(项.名称, 名称上限)
  if (!名称) return null
  const id = id值(项.id, 序)
  const 时间 = Number(项.createdAt) || Date.now()
  const 成员ids = id列表(项.成员ids, 成员上限)
  const 团长id = String(项.团长id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
  const 替补ids = id列表(项.替补ids, 替补上限).filter((成员) => 成员 !== 团长id && !成员ids.includes(成员))
  const 专家ids = [团长id, ...成员ids, ...替补ids].filter(Boolean)
  const 工具成员ids = Array.isArray(项.工具成员ids)
    ? id列表(项.工具成员ids, 成员上限 + 替补上限 + 1).filter((id) => 专家ids.includes(id))
    : undefined
  const 允许工具ids = Array.isArray(项.允许工具ids) ? 工具名列表(项.允许工具ids) : undefined
  const 工具分配 = 工具分配值(项.工具分配, 专家ids)
  const 成员Token预算 = 成员Token预算值(项.成员Token预算, 专家ids)
  return {
    id,
    名称,
    描述: 短文本(项.描述, 描述上限),
    团长id,
    成员ids,
    替补ids,
    成员超时秒: 超时值(项.成员超时秒),
    团队预算秒: 预算值(项.团队预算秒),
    团队Token预算: Token预算值(项.团队Token预算),
    ...(成员Token预算 ? { 成员Token预算 } : {}),
    允许只读工具: Boolean(项.允许只读工具),
    允许写入工具: Boolean(项.允许写入工具),
    允许MCP工具: Boolean(项.允许MCP工具),
    ...(工具分配 ? { 工具分配 } : {}),
    ...(工具分配 ? {} : 工具成员ids ? { 工具成员ids } : {}),
    ...(工具分配 ? {} : 允许工具ids ? { 允许工具ids } : {}),
    编排: 编排值(项.编排),
    启用: Boolean(项.启用),
    createdAt: 时间,
    updatedAt: Number(项.updatedAt) || 时间
  }
}

function 写入文件(条目: 专家团信息[]): void {
  const 目标 = 库路径()
  const 临时 = `${目标}.tmp`
  try {
    fs.writeFileSync(临时, `${JSON.stringify({ 版本: 1, 条目 } satisfies 库文件, null, 2)}\n`, 'utf-8')
    fs.renameSync(临时, 目标)
  } finally {
    try {
      if (fs.existsSync(临时)) fs.rmSync(临时, { force: true })
    } catch {
      // 临时文件清理失败不影响主文件
    }
  }
}

function 读取原文件(): 库文件 {
  const 目标 = 库路径()
  if (!fs.existsSync(目标)) return { 版本: 1, 条目: [] }
  try {
    const 原文 = JSON.parse(fs.readFileSync(目标, 'utf-8')) as Partial<库文件>
    const 条目 = Array.isArray(原文.条目) ? 原文.条目 : []
    return { 版本: 1, 条目: 条目.slice(0, 团队上限) }
  } catch {
    const 备份 = `${目标}.损坏-${Date.now()}`
    try {
      fs.copyFileSync(目标, 备份)
    } catch {
      // 备份失败也要继续返回空库，不能阻塞设置窗口
    }
    throw new Error(`专家团库读取失败，已备份原文件到 ${备份}`)
  }
}

export function 列出专家团(): 专家团信息[] {
  const 原 = 读取原文件()
  return 原.条目
    .map((项, 序) => 规范化(项, 序))
    .filter((项): 项 is 专家团信息 => Boolean(项))
}

export function 取专家团(id: string): 专家团信息 | null {
  const 目标 = String(id || '').trim()
  if (!目标) return null
  return 列出专家团().find((项) => 项.id === 目标) || null
}

export function 保存专家团(输入: 专家团写入): 专家团信息 {
  const 原 = 读取原文件()
  const 已有 = 原.条目.map((项, 序) => 规范化(项, 序)).filter((项): 项 is 专家团信息 => Boolean(项))
  const 目标id = String(输入.id || '').trim()
  const 旧 = 目标id ? 已有.find((项) => 项.id === 目标id) : undefined
  const 时间 = Date.now()
  const 合并: Partial<专家团信息> = {
    ...旧,
    ...输入,
    id: 旧?.id || 目标id || `team-${时间.toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
    createdAt: 旧?.createdAt || 时间,
    updatedAt: 时间
  }
  const 规范 = 规范化(合并, 已有.length)
  if (!规范) throw new Error('专家团名称不能为空')
  const 成员ids = 规范.成员ids.filter((成员) => 成员 !== 规范.团长id)
  if (成员ids.length === 0) throw new Error('专家团至少要有 1 位成员（团长不计入成员）')
  const 新项: 专家团信息 = { ...规范, 成员ids }
  const 位置 = 已有.findIndex((项) => 项.id === 新项.id)
  if (位置 >= 0) 已有[位置] = 新项
  else {
    if (已有.length >= 团队上限) throw new Error(`专家团最多 ${团队上限} 个`)
    已有.push(新项)
  }
  写入文件(已有)
  return 新项
}

export function 删除专家团(id: string): 专家团信息[] {
  const 目标 = String(id || '').trim()
  const 剩余 = 列出专家团().filter((项) => 项.id !== 目标)
  写入文件(剩余)
  return 剩余
}
