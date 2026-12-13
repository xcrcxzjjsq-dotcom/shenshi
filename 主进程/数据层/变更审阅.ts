import path from 'node:path'
import { 获取数据库 } from './数据库'

/**
 * 代码变更审阅的持久载荷。
 *
 * 只存重做真正需要的东西：文件相对路径、拒绝后哈希、原「修改后」全文和基线目录。
 * 这是本地单人应用，正文落在主库；仍然用单条/会话/全局三层上限控制增长。
 */
export interface 持久审阅记录 {
  id: string
  会话id: string
  相对路径: string
  保留块数: number
  已拒绝块: number[]
  应用时间: number
  已重做: boolean
  重做时间: number
  文件已删除: boolean
  后内容: string
  原后哈希: string
  拒绝后哈希: string
  /** 审阅发生时的工作区根，用于重启或下一轮后仍能定位文件 */
  基线目录: string
}

export const 审阅单会话上限 = 8
export const 审阅全局条数上限 = 160
export const 审阅全局内容字节上限 = 32 * 1024 * 1024
export const 审阅保留毫秒 = 7 * 24 * 60 * 60 * 1000
export const 审阅单条内容字节上限 = 2 * 1024 * 1024

interface 审阅行 {
  id: string
  conversation_id: string
  path: string
  retained_blocks: number
  rejected_blocks: string
  applied_at: number
  redone: number
  redone_at: number
  file_deleted: number
  after_content: string
  original_after_hash: string
  post_reject_hash: string
  baseline_dir: string
}

function 解析块(文本: string): number[] {
  try {
    const 值 = JSON.parse(文本 || '[]') as unknown
    if (!Array.isArray(值)) return []
    return [...new Set(值.map((项) => Number(项)))].filter(
      (项) => Number.isInteger(项) && 项 >= 1 && 项 <= 100_000
    )
  } catch {
    return []
  }
}

function 映射行(行: 审阅行): 持久审阅记录 {
  return {
    id: String(行.id || ''),
    会话id: String(行.conversation_id || ''),
    相对路径: String(行.path || ''),
    保留块数: Math.max(0, Number(行.retained_blocks) || 0),
    已拒绝块: 解析块(行.rejected_blocks),
    应用时间: Number(行.applied_at) || 0,
    已重做: Boolean(行.redone),
    重做时间: Number(行.redone_at) || 0,
    文件已删除: Boolean(行.file_deleted),
    后内容: String(行.after_content ?? ''),
    原后哈希: String(行.original_after_hash || ''),
    拒绝后哈希: String(行.post_reject_hash || ''),
    基线目录: String(行.baseline_dir || '')
  }
}

/**
 * 修剪顺序：先按时间清过期，再按会话留最近 8 条，最后按全局条数与正文总字节淘汰最旧记录。
 * 当前记录刚插入，按 applied_at 排序一定在保留区内，不会被本轮修剪误删。
 */
function 修剪(库: ReturnType<typeof 获取数据库>, 会话id: string, 现在: number): void {
  库.prepare('DELETE FROM 任务变更审阅表 WHERE applied_at < ?').run(现在 - 审阅保留毫秒)
  库
    .prepare(
      `DELETE FROM 任务变更审阅表
       WHERE conversation_id = ?
         AND id NOT IN (
           SELECT id FROM 任务变更审阅表
           WHERE conversation_id = ?
           ORDER BY applied_at DESC, rowid DESC
           LIMIT ?
         )`
    )
    .run(会话id, 会话id, 审阅单会话上限)

  const 行们 = 库
    .prepare(
      `SELECT id, length(CAST(after_content AS BLOB)) AS bytes
       FROM 任务变更审阅表
       ORDER BY applied_at DESC, rowid DESC`
    )
    .all() as Array<{ id: string; bytes: number }>
  let 总字节 = 0
  const 待删: string[] = []
  for (let 序 = 0; 序 < 行们.length; 序 += 1) {
    const 字节 = Math.max(0, Number(行们[序].bytes) || 0)
    if (序 >= 审阅全局条数上限 || 总字节 + 字节 > 审阅全局内容字节上限) {
      待删.push(行们[序].id)
      continue
    }
    总字节 += 字节
  }
  if (待删.length === 0) return
  const 删一条 = 库.prepare('DELETE FROM 任务变更审阅表 WHERE id = ?')
  for (const id of 待删) 删一条.run(id)
}

/** 保存一条审阅记录；失败时返回 false，调用方仍可在本次运行内使用内存兜底。 */
export function 保存变更审阅(记录: 持久审阅记录): boolean {
  if (!记录 || !记录.id || !记录.会话id || !记录.相对路径) return false
  if (!path.isAbsolute(记录.基线目录)) return false
  if (Buffer.byteLength(记录.后内容, 'utf8') > 审阅单条内容字节上限) return false
  try {
    const 库 = 获取数据库()
    const 执行 = 库.transaction(() => {
      库
        .prepare(
          `INSERT OR REPLACE INTO 任务变更审阅表 (
             id, conversation_id, path, retained_blocks, rejected_blocks, applied_at,
             redone, redone_at, file_deleted, after_content, original_after_hash,
             post_reject_hash, baseline_dir
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          记录.id,
          记录.会话id,
          记录.相对路径,
          Math.max(0, Math.trunc(记录.保留块数) || 0),
          JSON.stringify(记录.已拒绝块.map((项) => Number(项)).filter((项) => Number.isInteger(项) && 项 >= 1)),
          记录.应用时间,
          记录.已重做 ? 1 : 0,
          记录.重做时间,
          记录.文件已删除 ? 1 : 0,
          记录.后内容,
          记录.原后哈希,
          记录.拒绝后哈希,
          记录.基线目录
        )
      修剪(库, 记录.会话id, Date.now())
    })
    执行()
    return true
  } catch {
    return false
  }
}

/** 读会话最近记录；数据库异常会抛出，调用方用本次运行内存兜底。 */
export function 读取变更审阅(会话id: string, 上限 = 审阅单会话上限): 持久审阅记录[] {
  const 键 = String(会话id || '').trim()
  if (!键) return []
  const 条数 = Math.min(Math.max(1, Math.trunc(Number(上限)) || 审阅单会话上限), 审阅单会话上限)
  try {
    const 行们 = 获取数据库()
      .prepare(
        `SELECT id, conversation_id, path, retained_blocks, rejected_blocks, applied_at,
                redone, redone_at, file_deleted, after_content, original_after_hash,
                post_reject_hash, baseline_dir
         FROM 任务变更审阅表
         WHERE conversation_id = ? AND applied_at >= ?
         ORDER BY applied_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(键, Date.now() - 审阅保留毫秒, 条数) as 审阅行[]
    return 行们.map(映射行).filter((项) => 项.id && 项.相对路径 && 项.基线目录)
  } catch (错误) {
    throw 错误
  }
}

/** 把重做标记持久化；文件已写入但标记失败时，下次读取仍会按哈希判为已失效，不会重复覆盖。 */
export function 标记变更审阅已重做(id: string, 重做时间: number): boolean {
  const 标识 = String(id || '').trim()
  if (!标识) return false
  try {
    const 结果 = 获取数据库()
      .prepare('UPDATE 任务变更审阅表 SET redone = 1, redone_at = ? WHERE id = ?')
      .run(Number(重做时间) || Date.now(), 标识)
    return Number(结果.changes) > 0
  } catch {
    return false
  }
}

/** 会话删除或整轮回滚时清掉它的审阅快照；返回删除条数。 */
export function 删除会话变更审阅(会话id: string): number {
  const 键 = String(会话id || '').trim()
  if (!键) return 0
  try {
    const 结果 = 获取数据库().prepare('DELETE FROM 任务变更审阅表 WHERE conversation_id = ?').run(键)
    return Number(结果.changes) || 0
  } catch {
    return 0
  }
}
