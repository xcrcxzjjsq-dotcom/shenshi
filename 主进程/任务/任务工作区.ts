import fs from 'node:fs'
import path from 'node:path'
import { 取能力 } from '../内核/能力'
import type { 任务执行模式, 任务模式结果, 任务工作模式结果, 工作模式 } from '../../共享/类型'
import { 取工作模式, 工作模式执行模式 } from '../../共享/工作模式策略'

// 元数据经内核派发，调用方 '任务'；惰性包装，避免模块循环加载时提前取能力
const 读取元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').读取元数据>) =>
  取能力<typeof import('../数据层/设置仓库').读取元数据>('数据层.读取元数据', '任务')(...参数)
const 写入元数据 = (...参数: Parameters<typeof import('../数据层/设置仓库').写入元数据>) =>
  取能力<typeof import('../数据层/设置仓库').写入元数据>('数据层.写入元数据', '任务')(...参数)

/**
 * 任务级工作目录：只在用户显式给某个会话选过目录时生效。
 * 存元数据而不是改会话表，避免为一个小功能做跨库迁移；上限 200 条，防止无限增长。
 */
const 元数据键 = '任务工作区映射'
const 模式键 = '任务执行模式映射'
const 工作模式键 = '任务工作模式映射'
const 上限 = 200

type 映射 = Record<string, string>

function 读映射(): 映射 {
  try {
    const 原文 = 读取元数据(元数据键) || '{}'
    const 值 = JSON.parse(原文) as unknown
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    const 结果: 映射 = {}
    for (const [键, 目录] of Object.entries(值 as Record<string, unknown>)) {
      if (typeof 键 !== 'string' || !键.trim()) continue
      if (typeof 目录 !== 'string' || !目录.trim()) continue
      结果[键] = path.resolve(目录.trim())
    }
    return 结果
  } catch {
    return {}
  }
}

function 写映射(值: 映射): void {
  const 键们 = Object.keys(值)
  if (键们.length > 上限) {
    // 保留最近写入的 200 条：JSON 顺序近似写入顺序
    const 保留 = 键们.slice(键们.length - 上限)
    const 截断: 映射 = {}
    for (const 键 of 保留) 截断[键] = 值[键]
    写入元数据(元数据键, JSON.stringify(截断))
    return
  }
  写入元数据(元数据键, JSON.stringify(值))
}

/** 读取某会话的任务工作目录；空串表示继续跟随全局工作目录 */
export function 取任务工作区(会话id: string): string {
  const 键 = String(会话id || '').trim()
  if (!键) return ''
  return 读映射()[键] || ''
}

/** 供预览/打开路径做安全根校验：所有显式设置过的任务工作区都算允许范围 */
export function 全部任务工作区目录(): string[] {
  return Object.values(读映射())
}

/** 设置/清除任务工作目录；目录必须是已存在的文件夹，空串表示恢复跟随全局 */
export function 设任务工作区(会话id: string, 目录: string): { ok: boolean; 目录: string; message: string } {  const 键 = String(会话id || '').trim()
  if (!键) return { ok: false, 目录: '', message: '缺少会话 id' }
  const 原文 = String(目录 || '').trim()
  if (!原文) {
    const 值 = 读映射()
    delete 值[键]
    写映射(值)
    return { ok: true, 目录: '', message: '已恢复跟随全局工作目录' }
  }
  const 完整 = path.resolve(原文)
  try {
    if (!fs.existsSync(完整) || !fs.statSync(完整).isDirectory()) {
      return { ok: false, 目录: '', message: '这个路径不是已存在的文件夹' }
    }
  } catch (错误) {
    return { ok: false, 目录: '', message: `读取目录失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
  const 值 = 读映射()
  // 重新插入以更新顺序
  delete 值[键]
  值[键] = 完整
  写映射(值)
  return { ok: true, 目录: 完整, message: '已设置本会话工作目录' }
}

function 模式值(值: unknown): 任务执行模式 {
  return 值 === '规划' || 值 === '问答' ? 值 : '自动'
}

function 读模式映射(): Record<string, 任务执行模式> {
  try {
    const 原文 = 读取元数据(模式键) || '{}'
    const 值 = JSON.parse(原文) as unknown
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    const 结果: Record<string, 任务执行模式> = {}
    for (const [键, 模式] of Object.entries(值 as Record<string, unknown>)) {
      if (typeof 键 === 'string' && 键.trim()) 结果[键] = 模式值(模式)
    }
    return 结果
  } catch {
    return {}
  }
}

function 写模式映射(值: Record<string, 任务执行模式>): void {
  const 键们 = Object.keys(值)
  const 保留 = 键们.length > 上限 ? 键们.slice(键们.length - 上限) : 键们
  const 截断: Record<string, 任务执行模式> = {}
  for (const 序 of 保留) 截断[序] = 值[序]
  写入元数据(模式键, JSON.stringify(截断))
}

function 读工作模式映射(): Record<string, 工作模式> {
  try {
    const 原文 = 读取元数据(工作模式键) || '{}'
    const 值 = JSON.parse(原文) as unknown
    if (!值 || typeof 值 !== 'object' || Array.isArray(值)) return {}
    const 结果: Record<string, 工作模式> = {}
    for (const [键, 模式] of Object.entries(值 as Record<string, unknown>)) {
      const 会话id = String(键 || '').trim()
      if (!会话id || (模式 !== '工作' && 模式 !== '编码')) continue
      结果[会话id] = 模式
    }
    return 结果
  } catch {
    return {}
  }
}

function 写工作模式映射(值: Record<string, 工作模式>): void {
  const 键们 = Object.keys(值)
  const 保留 = 键们.length > 上限 ? 键们.slice(键们.length - 上限) : 键们
  const 截断: Record<string, 工作模式> = {}
  for (const 序 of 保留) 截断[序] = 值[序]
  写入元数据(工作模式键, JSON.stringify(截断))
}

/** 读取本会话产品模式；未设置时为对话 */
export function 取任务工作模式(会话id: string): 工作模式 {
  const 键 = String(会话id || '').trim()
  if (!键) return '对话'
  return 读工作模式映射()[键] || '对话'
}

/** 读取本会话执行模式；对话模式固定问答，工作/编码只保留自动或规划 */
export function 取任务执行模式(会话id: string): 任务执行模式 {
  const 键 = String(会话id || '').trim()
  if (!键) return '问答'
  const 工作 = 读工作模式映射()[键] || '对话'
  const 存储 = 读模式映射()[键] || '自动'
  return 工作模式执行模式(工作, 存储 === '规划' ? '规划' : '自动')
}

/** 设置本会话执行模式；问答只在对话模式成立，自动等价于默认 */
export function 设任务执行模式(会话id: string, 模式: 任务执行模式): 任务模式结果 {
  const 键 = String(会话id || '').trim()
  if (!键) return { ok: false, 模式: '问答', message: '缺少会话 id' }
  const 目标 = 模式 === '规划' || 模式 === '问答' ? 模式 : '自动'
  const 工作 = 读工作模式映射()[键] || '对话'
  if (工作 === '对话' && 目标 !== '问答') {
    return { ok: false, 模式: '问答', message: '对话模式固定问答，不执行工具' }
  }
  if (工作 !== '对话' && 目标 === '问答') {
    return { ok: false, 模式: 取任务执行模式(键), message: '问答只用于对话模式，工作/编码请用自动或规划' }
  }
  const 值 = 读模式映射()
  if (目标 === '自动' || (工作 === '对话' && 目标 === '问答')) {
    delete 值[键]
  } else {
    delete 值[键]
    值[键] = 目标
  }
  写模式映射(值)
  return { ok: true, 模式: 目标, message: 目标 === '自动' ? '已恢复自动执行' : `已切换到${目标}模式` }
}

/** 设置本会话产品模式；同一请求里把执行方式收口，避免 UI 与真正下发不一致 */
export function 设任务工作模式(会话id: string, 模式: 工作模式): 任务工作模式结果 {
  const 键 = String(会话id || '').trim()
  if (!键) return { ok: false, 模式: '对话', 执行模式: '问答', message: '缺少会话 id' }
  const 目标 = 取工作模式(模式)
  const 旧执行 = 读模式映射()[键] || '自动'
  const 新执行 = 工作模式执行模式(目标, 旧执行 === '规划' ? '规划' : '自动')
  const 工作值 = 读工作模式映射()
  if (目标 === '对话') delete 工作值[键]
  else 工作值[键] = 目标
  写工作模式映射(工作值)
  const 执行值 = 读模式映射()
  if (新执行 === '自动' || 目标 === '对话') delete 执行值[键]
  else 执行值[键] = 新执行
  写模式映射(执行值)
  return {
    ok: true,
    模式: 目标,
    执行模式: 新执行,
    message: 目标 === '对话' ? '已切换到对话模式' : `已切换到${目标}模式`
  }
}

