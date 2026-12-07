/** 外部知识库连接器的持久化与状态维护 */
import { randomUUID } from 'node:crypto'
import { 获取数据库 } from './数据库'
import type {
  知识连接器,
  知识连接器配置,
  知识连接器类型
} from '../../共享/类型'

interface 连接器行 {
  id: string
  name: string
  type: string
  config: string
  enabled: number
  last_sync: number
  last_count: number
  last_status: string
  last_error: string
  created_at: number
  updated_at: number
}

const 合法类型: 知识连接器类型[] = ['obsidian', 'notion', 'folder', 'rss']

function 解析配置(文本: string): 知识连接器配置 {
  try {
    const 值 = JSON.parse(文本 || '{}') as 知识连接器配置
    return 值 && typeof 值 === 'object' ? 值 : {}
  } catch {
    return {}
  }
}

function 规范配置(配置: 知识连接器配置 | undefined): 知识连接器配置 {
  const 输入 = 配置 && typeof 配置 === 'object' ? 配置 : {}
  const 输出: 知识连接器配置 = {}
  if (输入.vaultPath) 输出.vaultPath = String(输入.vaultPath).trim().slice(0, 1024)
  if (输入.watchPath) 输出.watchPath = String(输入.watchPath).trim().slice(0, 1024)
  if (Array.isArray(输入.feeds)) {
    输出.feeds = 输入.feeds.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 50)
  }
  if (输入.integrationToken) 输出.integrationToken = String(输入.integrationToken).trim().slice(0, 500)
  if (Array.isArray(输入.databaseIds)) {
    输出.databaseIds = 输入.databaseIds.map((项) => String(项 || '').trim()).filter(Boolean).slice(0, 50)
  }
  const 间隔 = Number(输入.interval)
  输出.interval = Number.isFinite(间隔) && 间隔 > 0 ? Math.max(60, Math.min(86_400, Math.round(间隔))) : 300
  return 输出
}

function 转连接器(行: 连接器行): 知识连接器 {
  return {
    id: 行.id,
    名称: 行.name,
    类型: 合法类型.includes(行.type as 知识连接器类型) ? (行.type as 知识连接器类型) : 'folder',
    说明: '',
    启用: Boolean(行.enabled),
    配置: 解析配置(行.config),
    上次同步: Number(行.last_sync || 0),
    新增数: Number(行.last_count || 0),
    状态: (['等待', '同步中', '完成', '错误'].includes(行.last_status) ? 行.last_status : '等待') as 知识连接器['状态'],
    错误: 行.last_error || ''
  }
}

export function 列连接器(): 知识连接器[] {
  const 行们 = 获取数据库()
    .prepare('SELECT * FROM 知识连接器表 ORDER BY created_at, id')
    .all() as 连接器行[]
  return 行们.map(转连接器)
}

export function 取连接器(id: string): 知识连接器 | null {
  const 行 = 获取数据库().prepare('SELECT * FROM 知识连接器表 WHERE id = ?').get(String(id || '')) as
    | 连接器行
    | undefined
  return 行 ? 转连接器(行) : null
}

export function 保存连接器(输入: {
  id?: string
  名称: string
  类型: 知识连接器类型
  启用: boolean
  配置: 知识连接器配置
}): 知识连接器 {
  const 类型 = 合法类型.includes(输入.类型) ? 输入.类型 : 'folder'
  const 名称 = String(输入.名称 || '').trim().slice(0, 80) || 类型名(类型)
  const 配置 = 规范配置(输入.配置)
  const 库 = 获取数据库()
  const 时间 = Date.now()
  if (输入.id) {
    const 旧 = 取连接器(输入.id)
    if (!旧) throw new Error('连接器不存在')
    库
      .prepare('UPDATE 知识连接器表 SET name = ?, type = ?, config = ?, enabled = ?, updated_at = ? WHERE id = ?')
      .run(名称, 类型, JSON.stringify(配置), 输入.启用 ? 1 : 0, 时间, 输入.id)
    return 取连接器(输入.id) as 知识连接器
  }
  const id = randomUUID()
  库
    .prepare(
      `INSERT INTO 知识连接器表
       (id, name, type, config, enabled, last_sync, last_count, last_status, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, '等待', '', ?, ?)`
    )
    .run(id, 名称, 类型, JSON.stringify(配置), 输入.启用 ? 1 : 0, 时间, 时间)
  return 取连接器(id) as 知识连接器
}

export function 删除连接器(id: string): void {
  获取数据库().prepare('DELETE FROM 知识连接器表 WHERE id = ?').run(String(id || ''))
}

export function 记连接器状态(
  id: string,
  状态: 知识连接器['状态'],
  新增数: number,
  错误: string,
  上次同步 = Date.now()
): void {
  获取数据库()
    .prepare('UPDATE 知识连接器表 SET last_status = ?, last_count = ?, last_error = ?, last_sync = ?, updated_at = ? WHERE id = ?')
    .run(状态, Math.max(0, Math.round(新增数)), String(错误 || '').slice(0, 500), 上次同步, Date.now(), id)
}

export function 类型名(类型: 知识连接器类型): string {
  if (类型 === 'obsidian') return 'Obsidian 仓库'
  if (类型 === 'notion') return 'Notion 数据库'
  if (类型 === 'rss') return 'RSS / Atom'
  return '本地文件夹'
}
