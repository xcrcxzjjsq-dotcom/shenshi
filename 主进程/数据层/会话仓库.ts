import crypto from 'node:crypto'
import { 获取数据库 } from './数据库'
import type { 会话, 项目, 会话分叉信息 } from '../../共享/类型'

interface 会话行 {
  id: string
  title: string
  created_at: number
  updated_at: number
  pinned: number
  archived?: number | null
  tags?: string | null
  project_id?: string | null
  branch_json?: string | null
  preview?: string | null
}

interface 项目行 {
  id: string
  name: string
  color?: string | null
  icon?: string | null
  index_on?: number | null
  folder?: string | null
  created_at: number
  updated_at: number
  count?: number | null
}

/** 把消息正文压成一行预览，去掉附件占位和多余空白 */
function 预览文本(原文: string | null | undefined): string {
  if (!原文) return ''
  const 一行 = 原文
    .replace(/〔本轮随消息附上文件[\s\S]*?〕/g, '')
    .replace(/```[\s\S]*?```/g, '（代码）')
    .replace(/\s+/g, ' ')
    .trim()
  return 一行.slice(0, 48)
}

/** 分叉信息只在分支会话上出现；坏 JSON 直接当普通会话，不能让侧栏整体报错 */
function 解析分叉信息(原值: string | null | undefined): 会话分叉信息 | null {
  if (!原值) return null
  try {
    const 值 = JSON.parse(原值) as Record<string, unknown>
    const 源会话id = String(值.源会话id || '').trim()
    if (!源会话id) return null
    return {
      源会话id,
      源标题: String(值.源标题 || '原会话'),
      步骤序号: Math.max(0, Number(值.步骤序号) || 0),
      消息id: String(值.消息id || ''),
      运行id: String(值.运行id || '') || undefined,
      时间: Number(值.时间) || 0
    }
  } catch {
    return null
  }
}

function 映射(行: 会话行): 会话 {
  return {
    id: 行.id,
    title: 行.title,
    createdAt: 行.created_at,
    updatedAt: 行.updated_at,
    pinned: 行.pinned,
    preview: 预览文本(行.preview),
    archived: Boolean(行.archived),
    tags: String(行.tags ?? ''),
    项目id: String(行.project_id ?? ''),
    分叉信息: 解析分叉信息(行.branch_json)
  }
}

/** 项目列表；count 统计该项目下未归档的对话数 */
export function 列出项目(): 项目[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT p.*, (
         SELECT COUNT(*) FROM 会话表 c WHERE c.project_id = p.id AND c.archived = 0
       ) AS count
       FROM 项目表 p ORDER BY p.created_at ASC`
    )
    .all() as 项目行[]
  return 行.map((项) => ({
    id: 项.id,
    name: 项.name,
    color: String(项.color ?? ''),
    icon: String(项.icon ?? ''),
    indexOn: Boolean(项.index_on),
    folder: String(项.folder ?? ''),
    createdAt: 项.created_at,
    updatedAt: 项.updated_at,
    count: Number(项.count ?? 0)
  }))
}

export function 新建项目(
  名称?: string,
  文件夹?: string,
  选项?: { color?: string; icon?: string; index?: boolean }
): 项目 {
  const 库 = 获取数据库()
  const 现有 = 库.prepare('SELECT COUNT(*) AS n FROM 项目表').get() as { n: number }
  const 名 = (名称 && 名称.trim()) || `新项目 ${现有.n + 1}`
  const 目录 = (文件夹 ?? '').trim().slice(0, 260)
  const 色 = String(选项?.color ?? '').slice(0, 24)
  const 图标 = String(选项?.icon ?? '').slice(0, 24)
  const 索引 = 选项?.index ? 1 : 0
  const 时间 = Date.now()
  const id = crypto.randomUUID()
  库
    .prepare(
      'INSERT INTO 项目表 (id, name, color, icon, index_on, folder, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(id, 名.slice(0, 40), 色, 图标, 索引, 目录, 时间, 时间)
  return {
    id,
    name: 名.slice(0, 40),
    color: 色,
    icon: 图标,
    indexOn: Boolean(索引),
    folder: 目录,
    createdAt: 时间,
    updatedAt: 时间,
    count: 0
  }
}

export function 重命名项目(id: string, 名称: string): void {
  const 名 = 名称.trim()
  if (!名) return
  获取数据库()
    .prepare('UPDATE 项目表 SET name = ?, updated_at = ? WHERE id = ?')
    .run(名.slice(0, 40), Date.now(), id)
}

/** 删项目不删对话：该项目的对话退回未分组 */
export function 删除项目(id: string): void {
  const 库 = 获取数据库()
  const 事务 = 库.transaction(() => {
    库.prepare("UPDATE 会话表 SET project_id = '' WHERE project_id = ?").run(id)
    库.prepare('DELETE FROM 项目表 WHERE id = ?').run(id)
  })
  事务()
}

/** 把会话移入项目；项目 id 为空表示移出到未分组 */
export function 设置会话项目(id: string, 项目id: string): void {
  获取数据库()
    .prepare('UPDATE 会话表 SET project_id = ?, updated_at = ? WHERE id = ?')
    .run(项目id || '', Date.now(), id)
}

export function 列出会话(): 会话[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT 会话表.*, (
         SELECT content FROM 消息表
         WHERE conversation_id = 会话表.id AND role IN ('user', 'assistant')
         ORDER BY created_at DESC, rowid DESC LIMIT 1
       ) AS preview
       FROM 会话表 ORDER BY archived ASC, pinned DESC, updated_at DESC`
    )
    .all() as 会话行[]
  return 行.map(映射)
}

export function 新建会话(标题?: string, 项目id = ''): 会话 {
  const 库 = 获取数据库()
  const 现有 = 库.prepare('SELECT COUNT(*) AS n FROM 会话表').get() as { n: number }
  const 名称 = (标题 && 标题.trim()) || `新对话 ${现有.n + 1}`
  const 时间 = Date.now()
  const id = crypto.randomUUID()
  库
    .prepare('INSERT INTO 会话表 (id, title, created_at, updated_at, pinned, project_id) VALUES (?, ?, ?, ?, 0, ?)')
    .run(id, 名称, 时间, 时间, 项目id || '')
  return { id, title: 名称, createdAt: 时间, updatedAt: 时间, pinned: 0, 项目id: 项目id || '' }
}

/** 给分支会话写入来源提示；只影响展示，不参与消息上下文 */
export function 设置会话分叉信息(id: string, 信息: 会话分叉信息 | null): void {
  if (!id) return
  获取数据库()
    .prepare('UPDATE 会话表 SET branch_json = ? WHERE id = ?')
    .run(信息 ? JSON.stringify(信息) : '', id)
}

export function 重命名会话(id: string, 标题: string): void {
  const 名称 = 标题.trim()
  if (!名称) return
  获取数据库()
    .prepare('UPDATE 会话表 SET title = ?, updated_at = ? WHERE id = ?')
    .run(名称.slice(0, 120), Date.now(), id)
}

export function 删除会话(id: string): void {
  const 库 = 获取数据库()
  const 事务 = 库.transaction(() => {
    库.prepare('DELETE FROM 消息表 WHERE conversation_id = ?').run(id)
    库.prepare('DELETE FROM 会话表 WHERE id = ?').run(id)
    // 跨库引用清理：定时任务表/任务运行表/模型用量表的 conversation_id 均为
    // NOT NULL DEFAULT ''，删除会话时一并置空，避免悬挂引用
    库.prepare("UPDATE 定时任务表 SET conversation_id = '' WHERE conversation_id = ?").run(id)
    库.prepare("UPDATE 任务运行表 SET conversation_id = '' WHERE conversation_id = ?").run(id)
    库.prepare("UPDATE 模型用量表 SET conversation_id = '' WHERE conversation_id = ?").run(id)
  })
  事务()
}

/** 批量删除会话（多选删除用；单事务保证消息与会话一起删） */
export function 删除多个会话(ids: string[]): void {
  const 库 = 获取数据库()
  const 事务 = 库.transaction(() => {
    for (const id of ids) {
      if (!id) continue
      库.prepare('DELETE FROM 消息表 WHERE conversation_id = ?').run(id)
      库.prepare('DELETE FROM 会话表 WHERE id = ?').run(id)
    }
  })
  事务()
}

/** 归档 / 取消归档 */
export function 归档会话(id: string, 归档: boolean): void {
  获取数据库()
    .prepare('UPDATE 会话表 SET archived = ? WHERE id = ?')
    .run(归档 ? 1 : 0, id)
}

/** 设置标签（逗号分隔，去重、去空、限长） */
export function 设置会话标签(id: string, 标签: string): void {
  const 规整 = 标签
    .split(/[,，]/)
    .map((项) => 项.trim().slice(0, 16))
    .filter(Boolean)
    .filter((项, 序, 全部) => 全部.indexOf(项) === 序)
    .slice(0, 6)
    .join(',')
  获取数据库().prepare('UPDATE 会话表 SET tags = ? WHERE id = ?').run(规整, id)
}

/** 置顶 / 取消置顶 */
export function 设置置顶(id: string, 置顶: boolean): void {
  获取数据库()
    .prepare('UPDATE 会话表 SET pinned = ? WHERE id = ?')
    .run(置顶 ? 1 : 0, id)
}

/** 刷新会话更新时间并顺带按首条用户消息自动命名 */
export function 触碰会话(id: string, 自动命名?: string): void {
  const 库 = 获取数据库()
  const 会话行 = 库.prepare('SELECT * FROM 会话表 WHERE id = ?').get(id) as 会话行 | undefined
  if (!会话行) return
  let 标题 = 会话行.title
  if (自动命名) {
    // 侧栏新建用「新会话」，数据层兜底用「新对话 N」；两种默认名都允许被首条问题改写
    const 仍为默认名 = /^(新对话|新会话)\s*\d*$/.test(标题)
    if (仍为默认名) {
      标题 = 自动命名.replace(/\s+/g, ' ').trim().slice(0, 28) || 标题
    }
  }
  库.prepare('UPDATE 会话表 SET title = ?, updated_at = ? WHERE id = ?').run(标题, Date.now(), id)
}

/** 检索会话：标题 LIKE + 消息内容全文检索（FTS5，短词退回 LIKE） */
export function 搜索会话(关键词: string): 会话[] {
  const 词 = 关键词.trim()
  if (!词) return 列出会话()
  const 库 = 获取数据库()
  // LIKE 里 % 和 _ 是通配符；用户输入必须当字面量，否则搜 "%" 会把全部会话都匹配出来
  const LIKE词 = 词.replace(/[\\%_]/g, (字符) => `\\${字符}`)
  const 标题行 = 库
    .prepare(`SELECT * FROM 会话表 WHERE title LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 50`)
    .all(`%${LIKE词}%`) as 会话行[]
  const 内容行: 会话行[] = []
  if (词.length >= 3) {
    try {
      const 转义 = '"' + 词.replace(/"/g, '""') + '"'
      内容行.push(
        ...(库
          .prepare(
            `SELECT DISTINCT c.* FROM 会话表 c
             JOIN 消息表 m ON m.conversation_id = c.id
             WHERE m.rowid IN (SELECT rowid FROM 消息检索 WHERE 消息检索 MATCH ?)
             ORDER BY c.updated_at DESC LIMIT 50`
          )
          .all(转义) as 会话行[])
      )
    } catch {
      // 忽略检索语法错误，走 LIKE 兜底
    }
  }
  if (内容行.length === 0) {
    内容行.push(
      ...(库
        .prepare(
          `SELECT DISTINCT c.* FROM 会话表 c
           JOIN 消息表 m ON m.conversation_id = c.id
           WHERE m.content LIKE ? ESCAPE '\\'
           ORDER BY c.updated_at DESC LIMIT 50`
        )
        .all(`%${LIKE词}%`) as 会话行[])
    )
  }
  const 合并 = new Map<string, 会话行>()
  for (const 行 of [...标题行, ...内容行]) 合并.set(行.id, 行)
  return [...合并.values()]
    .sort((甲, 乙) => Number(乙.updated_at) - Number(甲.updated_at))
    .slice(0, 50)
    .map(映射)
}

