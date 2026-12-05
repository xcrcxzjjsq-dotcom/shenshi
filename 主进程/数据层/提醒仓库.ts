import { 获取数据库, type 数据库连接 } from './数据库'

export interface 提醒条目 {
  id: number
  title: string
  note: string
  dueAt: number
  done: number
  createdAt: number
  notified: number
}

function 连接(): 数据库连接 {
  return 获取数据库()
}

/** 全部待办：未完成在前，按到期时间升序，已完成沉底 */
export function 列表提醒(): 提醒条目[] {
  const 行 = 连接()
    .prepare(
      'SELECT id, title, note, due_at, done, created_at, notified FROM 提醒表 ORDER BY done ASC, due_at ASC'
    )
    .all() as Array<Record<string, unknown>>
  return 行.map(映射行)
}

export function 新增提醒(标题: string, 备注: string, 到期毫秒: number): 提醒条目 {
  const now = Date.now()
  const 结果 = 连接()
    .prepare('INSERT INTO 提醒表 (title, note, due_at, done, created_at, notified) VALUES (?, ?, ?, 0, ?, 0)')
    .run(标题, 备注, 到期毫秒, now)
  const id = Number(结果.lastInsertRowid)
  return 取提醒(id) as 提醒条目
}

/**
 * 幂等新增：未完成且标题相同的待办直接复用，避免每次复盘都堆一条重复待办。
 * 已完成或已删除的旧条目不会挡住新待办。
 */
export function 确保提醒(标题: string, 备注: string, 到期毫秒: number): 提醒条目 {
  const 标题规范 = 标题.trim()
  if (!标题规范) return 新增提醒(标题, 备注, 到期毫秒)
  const 现有 = 连接()
    .prepare(
      'SELECT id, title, note, due_at, done, created_at, notified FROM 提醒表 WHERE done = 0 AND title = ? ORDER BY id DESC LIMIT 1'
    )
    .get(标题规范) as Record<string, unknown> | undefined
  if (现有) return 映射行(现有)
  return 新增提醒(标题规范, 备注, 到期毫秒)
}

export function 完成提醒(id: number): void {
  连接().prepare('UPDATE 提醒表 SET done = 1 WHERE id = ?').run(id)
}

export function 删除提醒(id: number): void {
  连接().prepare('DELETE FROM 提醒表 WHERE id = ?').run(id)
}

/** 取已到期、未完成、尚未通知的条目 */
export function 取到期未通知(now: number): 提醒条目[] {
  const 行 = 连接()
    .prepare('SELECT id, title, note, due_at, done, created_at, notified FROM 提醒表 WHERE done = 0 AND notified = 0 AND due_at <= ? ORDER BY due_at ASC')
    .all(now) as Array<Record<string, unknown>>
  return 行.map(映射行)
}

/**
 * 取已到期、未完成、尚未通知的条目，并把它们原子地标记为已通知。
 * 查询与标记在同一事务内完成：进程在推送前崩溃重启后，同一条提醒不会重复推送。
 */
export function 取到期未通知并标记(now: number): 提醒条目[] {
  const 连接值 = 连接()
  const 行 = 连接值
    .transaction(() => {
      const 已到期 = 连接值
        .prepare('SELECT id, title, note, due_at, done, created_at, notified FROM 提醒表 WHERE done = 0 AND notified = 0 AND due_at <= ? ORDER BY due_at ASC')
        .all(now) as Array<Record<string, unknown>>
      连接值.prepare('UPDATE 提醒表 SET notified = 1 WHERE done = 0 AND notified = 0 AND due_at <= ?').run(now)
      return 已到期
    })()
  return 行.map(映射行)
}

export function 标记已通知(id: number): void {
  // SET notified = 1 本身按 id 幂等：重复调用不会把已通知的条目再推一遍
  连接().prepare('UPDATE 提醒表 SET notified = 1 WHERE id = ?').run(id)
}

function 取提醒(id: number): 提醒条目 | undefined {
  const 行 = 连接()
    .prepare('SELECT id, title, note, due_at, done, created_at, notified FROM 提醒表 WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined
  return 行 ? 映射行(行) : undefined
}

function 映射行(行: Record<string, unknown>): 提醒条目 {
  return {
    id: Number(行.id),
    title: String(行.title ?? ''),
    note: String(行.note ?? ''),
    dueAt: Number(行.due_at),
    done: Number(行.done),
    createdAt: Number(行.created_at),
    notified: Number(行.notified)
  }
}
