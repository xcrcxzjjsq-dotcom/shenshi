import { 获取数据库 } from './数据库'
import type { 进化记录 } from '../../共享/类型'

interface 进化行 {
  id: number
  created_at: number
  type: string
  title: string
  content: string
  applied: number
}

function 映射(行: 进化行): 进化记录 {
  return {
    id: 行.id,
    createdAt: 行.created_at,
    type: 行.type,
    title: 行.title,
    content: 行.content,
    applied: 行.applied
  }
}

export function 新增进化记录(输入: {
  type: string
  title: string
  content: string
  applied?: boolean
  createdAt?: number
}): 进化记录 {
  const 库 = 获取数据库()
  const 时间 = 输入.createdAt ?? Date.now()
  const 结果 = 库
    .prepare('INSERT INTO 进化日志表 (created_at, type, title, content, applied) VALUES (?, ?, ?, ?, ?)')
    .run(时间, 输入.type, 输入.title, 输入.content, 输入.applied ? 1 : 0)
  return {
    id: Number(结果.lastInsertRowid),
    createdAt: 时间,
    type: 输入.type,
    title: 输入.title,
    content: 输入.content,
    applied: 输入.applied ? 1 : 0
  }
}

export function 列出进化记录(限制 = 80): 进化记录[] {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 进化日志表 ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(限制) as 进化行[]
  return 行.map(映射)
}

export function 最近进化时间(): number {
  const 行 = 获取数据库()
    .prepare('SELECT created_at FROM 进化日志表 ORDER BY created_at DESC LIMIT 1')
    .get() as { created_at: number } | undefined
  return 行 ? 行.created_at : 0
}
