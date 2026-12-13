import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { 取快照, 对比快照, type 工作区快照 } from '../基础/工作区快照'
import { 取任务工作区 } from './任务工作区'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 计算文本差异, 划分差异块, 拒绝差异块 } from '../../共享/文本差异'
import type { 持久审阅记录 } from '../数据层/变更审阅'
import type {
  任务工作区文件结果,
  任务工作区变更结果,
  任务变更文件,
  任务变更块结果,
  任务变更审阅记录,
  任务变更重做结果,
  任务回滚结果
} from '../../共享/类型'

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')
const 写审计 = 取能力<typeof import('../数据层/审计链').追加审计>('数据层.审计', '任务')
const 审阅数据 = 取能力模块<typeof import('../数据层/变更审阅')>('数据层.变更审阅', '任务')

/**
 * 右侧结果区使用的任务工作区视图：
 * - 文件页只读列出当前会话工作区的文件；
 * - 变更页对比「本轮发送前」与「当前」两份快照；
 * - 回滚只恢复文本文件，二进制文件跳过并明确计数。
 *
 * 基线保存在进程内，不把整棵工作区写进数据库；重启后只保留文件视图，变更页会提示没有本轮基线。
 * 按块审阅记录和重做正文由数据层持久化，因此重启或下一轮后仍可查看并在文件未变时重做。
 */
const 基线表 = new Map<string, { 目录: string; 快照: 工作区快照; 时间: number }>()
const 基线保留毫秒 = 6 * 60 * 60 * 1000

interface 内部审阅记录 extends 任务变更审阅记录 {
  /** 拒绝前的「修改后」全文，内存缓存并持久化，用于跨重启重做 */
  后内容: string
  /** 拒绝前磁盘版本的哈希（渲染层传入的期望后哈希） */
  原后哈希: string
  /** 拒绝写盘后的哈希；新增文件被整块拒绝时为空 */
  拒绝后哈希: string
  重做时间: number
  /** 审阅发生时的绝对工作区根；持久化后跨重启/下一轮仍可定位 */
  基线目录: string
}

const 审阅记录表 = new Map<string, 内部审阅记录[]>()
/** 每个会话保留最近 8 条审阅；正文落数据层，审计链只存元数据摘要 */
const 审阅记录上限 = 8
const 审阅内容字节上限 = 2 * 1024 * 1024

function 记审计(输入: Parameters<typeof 写审计>[0]): void {
  try {
    写审计(输入)
  } catch {
    // 审计链不可用不能阻断用户的文件操作；审计失败由审计模块自身记录
  }
}

function 清理旧基线(): void {
  const 现在 = Date.now()
  for (const [键, 值] of 基线表) {
    if (现在 - 值.时间 > 基线保留毫秒) {
      基线表.delete(键)
      审阅记录表.delete(键)
    }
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
      后大小: 项.后大小,
      前哈希: 项.前哈希,
      后哈希: 项.后哈希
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

/** 计算文件字节的 SHA-256，用于校验渲染层看到的「修改后」版本。 */
function 取文件哈希(缓冲: Buffer): string {
  return crypto.createHash('sha256').update(缓冲).digest('hex')
}

function 解码文本(缓冲: Buffer): string | null {
  if (缓冲.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(缓冲)
  } catch {
    try {
      return new TextDecoder('gb18030', { fatal: true }).decode(缓冲)
    } catch {
      return null
    }
  }
}

/** 读取一个仍可安全写入的普通文本文件；越界、符号链接或超大文件返回 null。 */
function 取普通文件(根: string, 相对: string): { 目标: string; 缓冲: Buffer } | null {
  const 目标 = 安全路径(根, 相对)
  if (!目标) return null
  try {
    if (!fs.existsSync(目标)) return null
    const 状态 = fs.lstatSync(目标)
    if (!状态.isFile() || 状态.isSymbolicLink()) return null
    const 根真实 = fs.realpathSync(根)
    const 目标真实 = fs.realpathSync(目标)
    const 关系 = path.relative(根真实, 目标真实)
    if (!关系 || 关系.startsWith('..') || path.isAbsolute(关系)) return null
    const 缓冲 = fs.readFileSync(目标)
    if (缓冲.length > 审阅内容字节上限) return null
    return { 目标, 缓冲 }
  } catch {
    return null
  }
}

/** 新增文件被整块拒绝后可能已删除；重做前要求路径仍不存在且父目录没有越界。 */
function 取可写删除目标(根: string, 相对: string): string | null {
  const 目标 = 安全路径(根, 相对)
  if (!目标 || fs.existsSync(目标)) return null
  try {
    const 父 = path.dirname(目标)
    if (!fs.existsSync(父)) return null
    const 根真实 = fs.realpathSync(根)
    const 父真实 = fs.realpathSync(父)
    const 关系 = path.relative(根真实, 父真实)
    if (关系.startsWith('..') || path.isAbsolute(关系)) return null
    return 目标
  } catch {
    return null
  }
}

function 记录可重做(记录: 内部审阅记录): boolean {
  if (记录.已重做) return false
  const 根 = String(记录.基线目录 || '').trim()
  if (!根) return false
  try {
    if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) return false
  } catch {
    return false
  }
  if (记录.文件已删除) return Boolean(取可写删除目标(根, 记录.相对路径))
  const 文件 = 取普通文件(根, 记录.相对路径)
  return Boolean(文件 && 取文件哈希(文件.缓冲) === 记录.拒绝后哈希)
}

function 从持久记录(记录: 持久审阅记录): 内部审阅记录 {
  return {
    ...记录,
    已拒绝块: [...记录.已拒绝块],
    可重做: false
  }
}

/** 保存一次按块审阅：内存给当前运行兜底，数据层负责跨重启/跨轮持久化。 */
function 保存审阅记录(键: string, 记录: 内部审阅记录): boolean {
  const 列表 = 审阅记录表.get(键) ?? []
  列表.unshift(记录)
  if (列表.length > 审阅记录上限) 列表.length = 审阅记录上限
  审阅记录表.set(键, 列表)
  try {
    return Boolean(审阅数据.保存变更审阅({ ...记录, 会话id: 键 }))
  } catch {
    return false
  }
}

/** 优先读持久记录；数据层不可用（例如纯单测环境）时回退到本次运行的内存记录。 */
function 取审阅记录(键: string): 内部审阅记录[] {
  const 内存 = 审阅记录表.get(键) ?? []
  let 持久: 持久审阅记录[] | null = null
  try {
    const 结果 = 审阅数据.读取变更审阅(键, 审阅记录上限)
    if (Array.isArray(结果)) 持久 = 结果
  } catch {
    持久 = null
  }
  if (持久 !== null) {
    // 数据层可用时以持久表为准；空表也会清掉内存里已被清理的旧记录
    const 转换 = 持久.map(从持久记录)
    审阅记录表.set(键, 转换)
    return 转换
  }
  return 内存
}

export function 读取变更审阅记录(会话id: string): 任务变更审阅记录[] {
  const 键 = String(会话id || '').trim()
  if (!键) return []
  return 取审阅记录(键)
    .map((记录) => ({
      id: 记录.id,
      相对路径: 记录.相对路径,
      保留块数: 记录.保留块数,
      已拒绝块: [...记录.已拒绝块],
      应用时间: 记录.应用时间,
      已重做: 记录.已重做,
      可重做: 记录可重做(记录),
      文件已删除: 记录.文件已删除
    }))
    .sort((甲, 乙) => 乙.应用时间 - 甲.应用时间)
}

/**
 * 按块拒绝本轮改动：命中块恢复修改前内容，未命中块保留修改后内容。
 * 只接受文本文件，并要求渲染层传入的「后哈希」与磁盘一致；不满足时拒绝执行。
 */
export function 拒绝工作区变更块(
  会话id: string,
  相对路径: string,
  块序号们: number[],
  期望后哈希 = ''
): 任务变更块结果 {
  const 键 = String(会话id || '').trim()
  const 相对 = String(相对路径 || '').replace(/\\/g, '/').trim()
  const 基线 = 基线表.get(键)
  if (!基线) return { ok: false, 已拒绝块: 0, message: '本轮没有可回滚的基线' }
  if (!相对) return { ok: false, 已拒绝块: 0, message: '缺少文件路径' }
  if (!期望后哈希) return { ok: false, 已拒绝块: 0, message: '缺少文件校验值，请刷新变更列表后再试' }
  const 目标 = 安全路径(基线.目录, 相对)
  if (!目标) return { ok: false, 已拒绝块: 0, message: '文件路径越界，已拒绝操作' }
  try {
    if (!fs.existsSync(目标)) {
      return { ok: false, 已拒绝块: 0, message: '文件已不存在；删除文件请使用整文件撤销' }
    }
    const 文件状态 = fs.lstatSync(目标)
    if (!文件状态.isFile() || 文件状态.isSymbolicLink()) {
      return { ok: false, 已拒绝块: 0, message: '目标不是普通文件，已拒绝操作' }
    }
    const 根真实 = fs.realpathSync(基线.目录)
    const 目标真实 = fs.realpathSync(目标)
    const 相对真实 = path.relative(根真实, 目标真实)
    if (!相对真实 || 相对真实.startsWith('..') || path.isAbsolute(相对真实)) {
      return { ok: false, 已拒绝块: 0, message: '文件真实路径越界，已拒绝操作' }
    }
    const 当前缓冲 = fs.readFileSync(目标)
    if (取文件哈希(当前缓冲) !== 期望后哈希) {
      return { ok: false, 已拒绝块: 0, message: '文件内容已变化，请刷新变更列表后再试' }
    }
    const 当前文本 = 解码文本(当前缓冲)
    if (当前文本 === null) return { ok: false, 已拒绝块: 0, message: '二进制或无法识别的文本不支持按块拒绝' }
    const 前项 = 基线.快照.条目[相对]
    if (前项?.二进制) return { ok: false, 已拒绝块: 0, message: '二进制文件不支持按块拒绝' }
    if (前项 && 前项.内容 === null) {
      return { ok: false, 已拒绝块: 0, message: '修改前内容超出快照上限，不支持按块拒绝' }
    }
    const 前文本 = 前项?.内容 ?? ''
    const 差异 = 计算文本差异(前文本, 当前文本, { 最大行数: 50_000, 最大字符: 4_000_000 })
    if (差异.截断) return { ok: false, 已拒绝块: 0, message: '文件较大，当前只支持整文件撤销' }
    const 块们 = 划分差异块(差异.行)
    if (块们.length === 0) return { ok: false, 已拒绝块: 0, message: '没有可拒绝的差异块' }
    const 有效块 = [...new Set(块序号们.map((项) => Number(项)))].filter(
      (项) => Number.isInteger(项) && 项 >= 1 && 项 <= 块们.length
    )
    if (有效块.length === 0) return { ok: false, 已拒绝块: 0, message: '没有选中有效的差异块' }
    const 还原 = 拒绝差异块(差异, 有效块)
    const 换行 = 当前文本.includes('\r\n') ? '\r\n' : '\n'
    const 末尾有换行 = /\r?\n$/.test(当前文本)
    let 内容 = 还原.行.join(换行)
    if (还原.行.length > 0 && 末尾有换行) 内容 += 换行
    const 审阅id = crypto.randomUUID()
    const 保留块数 = 块们.length - 还原.拒绝块数
    const 保留块 = 块们.map((_, 序) => 序 + 1).filter((序) => !有效块.includes(序))
    const 应用时间 = Date.now()
    let 文件已删除 = false
    let 消息 = `已拒绝 ${还原.拒绝块数} 个变更块：${相对}`
    if (内容.length === 0 && !前项) {
      fs.unlinkSync(目标)
      文件已删除 = true
      消息 = `已拒绝 ${还原.拒绝块数} 个变更块，新增文件已清空并删除：${相对}`
    } else {
      fs.mkdirSync(path.dirname(目标), { recursive: true })
      fs.writeFileSync(目标, 内容, 'utf8')
    }
    const 拒绝后哈希 = 文件已删除 ? '' : 取文件哈希(Buffer.from(内容, 'utf8'))
    const 可保留重做 = 当前缓冲.length <= 审阅内容字节上限
    let 已持久化 = false
    if (可保留重做) {
      已持久化 = 保存审阅记录(键, {
        id: 审阅id,
        相对路径: 相对,
        保留块数,
        已拒绝块: 有效块,
        应用时间,
        已重做: false,
        可重做: true,
        文件已删除,
        后内容: 当前文本,
        原后哈希: 期望后哈希,
        拒绝后哈希,
        重做时间: 0,
        基线目录: 基线.目录
      })
    }
    记审计({
      类型: '文件快照',
      主体: '任务',
      动作: '按块拒绝',
      目标: 相对,
      结果: 消息,
      摘要: {
        会话id: 键,
        审阅id,
        总块数: 块们.length,
        保留块数,
        保留块,
        拒绝块: 有效块,
        前哈希: 前项?.哈希 ?? '',
        原后哈希: 期望后哈希,
        拒绝后哈希,
        文件已删除,
        可重做: 可保留重做,
        持久化: 已持久化
      }
    })
    return { ok: true, 已拒绝块: 还原.拒绝块数, message: 消息 }
  } catch (错误) {
    return { ok: false, 已拒绝块: 0, message: `按块拒绝失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }
}

/**
 * 重做一次按块拒绝：只在文件仍等于「拒绝后」版本时，把原「修改后」内容重新写回。
 * 新增文件被整块拒绝后也能恢复；任何外部编辑、路径越界或符号链接都会拒绝。
 */
export function 重做工作区变更块(会话id: string, 记录id: string): 任务变更重做结果 {
  const 键 = String(会话id || '').trim()
  const 标识 = String(记录id || '').trim()
  if (!标识) return { ok: false, 已重做块: 0, message: '缺少审阅记录 id' }
  const 记录 = 取审阅记录(键).find((项) => 项.id === 标识)
  if (!记录) return { ok: false, 已重做块: 0, message: '找不到这次审阅记录，可能已过期' }
  if (记录.已重做) return { ok: false, 已重做块: 0, message: '这次审阅已经重做过了' }
  const 根 = String(记录.基线目录 || '').trim()
  if (!根) return { ok: false, 已重做块: 0, message: '审阅记录缺少工作区目录，不能重做' }
  try {
    if (!fs.existsSync(根) || !fs.statSync(根).isDirectory()) {
      return { ok: false, 已重做块: 0, message: '审阅记录对应的工作区已不存在，不能重做' }
    }
    if (记录.文件已删除) {
      const 目标 = 取可写删除目标(根, 记录.相对路径)
      if (!目标) return { ok: false, 已重做块: 0, message: '原路径已被重新创建或目录已变化，不能重做' }
      fs.mkdirSync(path.dirname(目标), { recursive: true })
      fs.writeFileSync(目标, 记录.后内容, 'utf8')
    } else {
      const 文件 = 取普通文件(根, 记录.相对路径)
      if (!文件) return { ok: false, 已重做块: 0, message: '文件已不存在、不是普通文件或内容过大，不能重做' }
      if (取文件哈希(文件.缓冲) !== 记录.拒绝后哈希) {
        return { ok: false, 已重做块: 0, message: '文件在拒绝后已被修改，不能重做这次审阅' }
      }
      fs.writeFileSync(文件.目标, 记录.后内容, 'utf8')
    }
    记录.已重做 = true
    记录.重做时间 = Date.now()
    let 已持久化 = false
    try {
      已持久化 = Boolean(审阅数据.标记变更审阅已重做(记录.id, 记录.重做时间))
    } catch {
      已持久化 = false
    }
    const 消息 = 记录.文件已删除
      ? `已重做 ${记录.已拒绝块.length} 个变更块，新增文件已恢复：${记录.相对路径}`
      : `已重做 ${记录.已拒绝块.length} 个变更块：${记录.相对路径}`
    记审计({
      类型: '文件快照',
      主体: '任务',
      动作: '重做按块拒绝',
      目标: 记录.相对路径,
      结果: 消息,
      摘要: {
        会话id: 键,
        审阅id: 记录.id,
        拒绝块: 记录.已拒绝块,
        拒绝后哈希: 记录.拒绝后哈希,
        后哈希: 记录.原后哈希,
        文件已删除: 记录.文件已删除,
        持久化: 已持久化
      }
    })
    return { ok: true, 已重做块: 记录.已拒绝块.length, message: 消息 }
  } catch (错误) {
    return { ok: false, 已重做块: 0, message: `重做失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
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
    审阅记录表.delete(键)
    try {
      审阅数据.删除会话变更审阅(键)
    } catch {
      // 回滚已成功；历史清理失败不应把回滚结果改成失败
    }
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
