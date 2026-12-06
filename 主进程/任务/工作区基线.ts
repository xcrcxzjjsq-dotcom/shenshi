import fs from 'node:fs'
import path from 'node:path'
import { 取快照, 对比快照, type 工作区快照 } from '../引擎/工作区快照'
import { 取任务工作区 } from './任务工作区'
import { 取能力 } from '../内核/能力'
import type {
  任务工作区文件结果,
  任务工作区变更结果,
  任务变更文件,
  任务回滚结果
} from '../../共享/类型'

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')

/**
 * 右侧结果区使用的任务工作区视图：
 * - 文件页只读列出当前会话工作区的文件；
 * - 变更页对比「本轮发送前」与「当前」两份快照；
 * - 回滚只恢复文本文件，二进制文件跳过并明确计数。
 *
 * 基线保存在进程内，不把整棵工作区写进数据库；重启后只保留文件视图，变更页会提示没有本轮基线。
 */
const 基线表 = new Map<string, { 目录: string; 快照: 工作区快照; 时间: number }>()
const 基线保留毫秒 = 6 * 60 * 60 * 1000

function 清理旧基线(): void {
  const 现在 = Date.now()
  for (const [键, 值] of 基线表) {
    if (现在 - 值.时间 > 基线保留毫秒) 基线表.delete(键)
  }
}

export function 会话工作目录(会话id: string): string {
  const 键 = String(会话id || '').trim()
  if (!键) return ''
  return 取任务工作区(键) || 读取设置().workingDir || ''
}

/** 每轮发送前记录一次基线；没有显式任务目录时不记录，避免把全局工作区整棵快照拖慢发送。 */
export function 记录工作区基线(会话id: string, 目录?: string): boolean {
  const 键 = String(会话id || '').trim()
  const 根 = String(目录 || 取任务工作区(键) || '').trim()
  if (!键 || !根) return false
  try {
    if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) return false
    清理旧基线()
    基线表.set(键, {
      目录: path.resolve(根),
      快照: 取快照(根, { 最多文件: 3000, 最大内容字节: 256 * 1024, 最多总字节: 32 * 1024 * 1024, 最大深度: 8 }),
      时间: Date.now()
    })
    return true
  } catch {
    return false
  }
}

function 展示路径(根: string, 绝对: string): string {
  return path.relative(根, 绝对).replace(/\\/g, '/') || '.'
}

/** 列出工作区文件；只展示相对路径、大小和时间，不把文件内容带进渲染进程。 */
export function 列出工作区文件(会话id: string): 任务工作区文件结果 {
  const 目录 = 会话工作目录(会话id)
  if (!目录 || !fs.existsSync(目录) || !fs.statSync(目录).isDirectory()) {
    return { ok: false, 目录: 目录 || '', 文件: [], 截断: false, message: '这个会话还没有可用的工作目录' }
  }
  const 文件: 任务工作区文件结果['文件'] = []
  let 截断 = false
  const 队列: Array<{ 路径: string; 深度: number }> = [{ 路径: 目录, 深度: 0 }]
  while (队列.length > 0) {
    const 当前 = 队列.shift()
    if (!当前) break
    let 项列表: fs.Dirent[]
    try {
      项列表 = fs.readdirSync(当前.路径, { withFileTypes: true })
    } catch {
      continue
    }
    for (const 项 of 项列表) {
      if (文件.length >= 300) {
        截断 = true
        break
      }
      if (项.isSymbolicLink()) continue
      const 绝对 = path.join(当前.路径, 项.name)
      if (项.isDirectory()) {
        if (['.git', 'node_modules', 'dist', 'dist-main', 'dist-renderer', '发布包', '__pycache__', '.venv', 'venv'].includes(项.name)) continue
        文件.push({
          相对路径: 展示路径(目录, 绝对) + '/',
          名称: 项.name,
          目录: true,
          大小: 0,
          修改时间: 0
        })
        if (当前.深度 < 6) 队列.push({ 路径: 绝对, 深度: 当前.深度 + 1 })
        continue
      }
      if (!项.isFile()) continue
      try {
        const 信息 = fs.statSync(绝对)
        文件.push({
          相对路径: 展示路径(目录, 绝对),
          名称: 项.name,
          目录: false,
          大小: 信息.size,
          修改时间: 信息.mtimeMs
        })
      } catch {
        // 读不到元信息的条目直接跳过，不影响其它文件展示
      }
    }
    if (截断) break
  }
  文件.sort((甲, 乙) => 甲.相对路径.localeCompare(乙.相对路径, 'zh-CN'))
  return {
    ok: true,
    目录: path.resolve(目录),
    文件,
    截断,
    message: 文件.length === 0 ? '工作区目前是空的' : `共 ${文件.length} 个条目${截断 ? '，只显示前 300 个' : ''}`
  }
}

export function 读取工作区变更(会话id: string): 任务工作区变更结果 {
  const 键 = String(会话id || '').trim()
  const 基线 = 基线表.get(键)
  const 目录 = 基线?.目录 || 会话工作目录(键)
  if (!键) return { ok: false, 目录: '', 变更: [], 统计: { 新增数: 0, 修改数: 0, 删除数: 0 }, 截断: false, message: '缺少会话 id' }
  if (!基线) {
    return {
      ok: false,
      目录,
      变更: [],
      统计: { 新增数: 0, 修改数: 0, 删除数: 0 },
      截断: false,
      message: '本轮还没有工作区基线；先显式选择任务目录并发送一轮，才能看到文件变更'
    }
  }
  try {
    const 当前 = 取快照(基线.目录, { 最多文件: 3000, 最大内容字节: 256 * 1024, 最多总字节: 32 * 1024 * 1024, 最大深度: 8 })
    const 差异 = 对比快照(基线.快照, 当前)
    const 全部: 任务变更文件[] = [...差异.新增, ...差异.修改, ...差异.删除].map((项) => ({
      相对路径: 项.相对路径,
      类型: 项.类型,
      二进制: 项.二进制,
      前内容: 项.前内容,
      后内容: 项.后内容,
      前大小: 项.前大小,
      后大小: 项.后大小
    }))
    全部.sort((甲, 乙) => 甲.相对路径.localeCompare(乙.相对路径, 'zh-CN'))
    const 截断 = 全部.length > 80
    return {
      ok: true,
      目录: 基线.目录,
      变更: 全部.slice(0, 80),
      统计: 差异.统计,
      截断,
      message: 全部.length === 0 ? '本轮没有检测到工作区文件变化' : `本轮 ${差异.统计.新增数} 新增 / ${差异.统计.修改数} 修改 / ${差异.统计.删除数} 删除`
    }
  } catch (错误) {
    return {
      ok: false,
      目录: 基线.目录,
      变更: [],
      统计: { 新增数: 0, 修改数: 0, 删除数: 0 },
      截断: false,
      message: `读取工作区变更失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    }
  }
}

function 安全路径(根: string, 相对: string): string | null {
  const 完整 = path.resolve(根, 相对)
  const 关系 = path.relative(根, 完整)
  if (!关系 || 关系.startsWith('..') || path.isAbsolute(关系)) return null
  return 完整
}

/** 撤销单个文件到基线：新增文件删除，修改/删除按前内容恢复；不动其它文件和基线本身。 */
export function 回滚单个文件(会话id: string, 相对路径: string): 任务回滚结果 {
  const 键 = String(会话id || '').trim()
  const 相对 = String(相对路径 || '').replace(/\\/g, '/').trim()
  const 基线 = 基线表.get(键)
  if (!基线) return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: '本轮没有可回滚的基线' }
  if (!相对) return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: '缺少文件路径' }
  try {
    const 当前 = 取快照(基线.目录, { 最多文件: 3000, 最大内容字节: 256 * 1024, 最多总字节: 32 * 1024 * 1024, 最大深度: 8 })
    const 差异 = 对比快照(基线.快照, 当前)
    const 项 = [...差异.新增, ...差异.修改, ...差异.删除].find((条) => 条.相对路径.replace(/\\/g, '/') === 相对)
    if (!项) return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: '本轮没有这个文件的变化，可能已撤销或未改动' }
    const 目标 = 安全路径(基线.目录, 项.相对路径)
    if (!目标) return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 1, message: '文件路径越界，已拒绝撤销' }
    if (项.类型 === '新增') {
      if (!fs.existsSync(目标) || !fs.statSync(目标).isFile()) {
        return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 1, message: '新增文件已经不在工作区，无需撤销' }
      }
      fs.unlinkSync(目标)
      return { ok: true, 已恢复: 0, 已删除: 1, 跳过: 0, message: `已撤销新增文件：${相对}` }
    }
    if (项.二进制 || 项.前内容 === null) {
      return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 1, message: `二进制文件不支持逐文件撤销：${相对}` }
    }
    fs.mkdirSync(path.dirname(目标), { recursive: true })
    fs.writeFileSync(目标, 项.前内容, 'utf8')
    return { ok: true, 已恢复: 1, 已删除: 0, 跳过: 0, message: `已撤销改动：${相对}` }
  } catch (错误) {
    return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: `撤销失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

/** 把工作区恢复到基线。只处理文本/可还原内容，二进制跳过，避免误删大文件。 */
export function 回滚工作区(会话id: string): 任务回滚结果 {
  const 键 = String(会话id || '').trim()
  const 基线 = 基线表.get(键)
  if (!基线) return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: '本轮没有可回滚的基线' }
  try {
    const 当前 = 取快照(基线.目录, { 最多文件: 3000, 最大内容字节: 256 * 1024, 最多总字节: 32 * 1024 * 1024, 最大深度: 8 })
    const 差异 = 对比快照(基线.快照, 当前)
    let 已恢复 = 0
    let 已删除 = 0
    let 跳过 = 0
    for (const 项 of [...差异.新增, ...差异.修改, ...差异.删除]) {
      const 目标 = 安全路径(基线.目录, 项.相对路径)
      if (!目标) {
        跳过 += 1
        continue
      }
      if (项.类型 === '新增') {
        try {
          if (fs.existsSync(目标) && fs.statSync(目标).isFile()) {
            fs.unlinkSync(目标)
            已删除 += 1
          } else {
            跳过 += 1
          }
        } catch {
          跳过 += 1
        }
        continue
      }
      if (项.二进制 || 项.前内容 === null) {
        跳过 += 1
        continue
      }
      try {
        fs.mkdirSync(path.dirname(目标), { recursive: true })
        fs.writeFileSync(目标, 项.前内容, 'utf8')
        已恢复 += 1
      } catch {
        跳过 += 1
      }
    }
    基线表.delete(键)
    return {
      ok: true,
      已恢复,
      已删除,
      跳过,
      message: `已恢复 ${已恢复} 个文件、删除 ${已删除} 个新增文件${跳过 ? `，${跳过} 个二进制/越界文件已跳过` : ''}`
    }
  } catch (错误) {
    return { ok: false, 已恢复: 0, 已删除: 0, 跳过: 0, message: `回滚失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}
