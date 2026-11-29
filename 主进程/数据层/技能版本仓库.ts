import { 获取数据库 } from './数据库'
import type { 技能版本 } from '../../共享/类型'

interface 版本行 {
  id: number
  file: string
  name: string
  content: string
  总分: number
  完整: number
  避坑: number
  简洁: number
  保留: number
  reason: string
  source: string
  created_at: number
}

function 映射(行: 版本行): 技能版本 {
  return {
    id: 行.id,
    file: 行.file,
    name: 行.name,
    content: 行.content,
    总分: 行.总分,
    完整: 行.完整,
    避坑: 行.避坑,
    简洁: 行.简洁,
    保留: 行.保留,
    reason: 行.reason,
    source: 行.source,
    createdAt: 行.created_at
  }
}

/** 留存一个技能版本；总分/维度用于对比，手动改写可传 0 */
export function 记录技能版本(输入: {
  file: string
  name: string
  content: string
  总分?: number
  完整?: number
  避坑?: number
  简洁?: number
  保留?: number
  reason?: string
  source?: string
}): number {
  const 库 = 获取数据库()
  const 结果 = 库
    .prepare(
      `INSERT INTO 技能版本表
       (file, name, content, 总分, 完整, 避坑, 简洁, 保留, reason, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      输入.file,
      输入.name,
      输入.content,
      输入.总分 ?? 0,
      输入.完整 ?? 0,
      输入.避坑 ?? 0,
      输入.简洁 ?? 0,
      输入.保留 ?? 0,
      输入.reason ?? '',
      输入.source ?? '手动',
      Date.now()
    )
  return Number(结果.lastInsertRowid)
}

/** 列出某技能的历史版本，按时间倒序（最新在前），限 30 条 */
export function 列出技能版本(文件: string, 限制 = 30): 技能版本[] {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 技能版本表 WHERE file = ? ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(文件, 限制) as 版本行[]
  return 行.map(映射)
}

/** 按 id 取一个历史版本 */
export function 取技能版本(id: number): 技能版本 | null {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 技能版本表 WHERE id = ?')
    .get(id) as 版本行 | undefined
  return 行 ? 映射(行) : null
}
