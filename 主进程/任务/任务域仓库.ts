import crypto from 'node:crypto'
import { 取能力 } from '../内核/能力'
import type { 任务域任务, 任务域任务状态 } from '../../共享/类型'
import { 任务域模板清单, type 任务域模板 } from '../任务/任务域模板'

// 数据库能力经内核派发，调用方 '任务'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '任务')

/** 每天固定两个发布时点，本地时间 */
const 发布小时 = [9, 21]
const 保持待发布数量 = 5

function 连接() {
  return 获取数据库()
}

function 转状态(值: string): 任务域任务状态 {
  return ['待发布', '已发布', '已领取', '已完成'].includes(值)
    ? (值 as 任务域任务状态)
    : '待发布'
}

function 映射(行: Record<string, unknown>): 任务域任务 {
  return {
    id: String(行.id || ''),
    标题: String(行.title || ''),
    说明: String(行.summary || ''),
    提示词: String(行.prompt || ''),
    标签: String(行.tags || '')
      .split(',')
      .map((项) => 项.trim())
      .filter(Boolean),
    难度: (['入门', '进阶', '高阶'].includes(String(行.difficulty)) ? String(行.difficulty) : '入门') as 任务域任务['难度'],
    方向: String(行.direction || ''),
    预计分钟: Number(行.minutes) || 10,
    状态: 转状态(String(行.status || '')),
    计划发布: Number(行.scheduled_at) || 0,
    发布时间: Number(行.published_at) || 0,
    领取时间: Number(行.claimed_at) || 0,
    会话id: String(行.conversation_id || ''),
    来源: String(行.intelligence_id || ''),
    创建时间: Number(行.created_at) || 0
  }
}

/** 下一个 09:00 或 21:00（本地时区），严格晚于参照时间 */
export function 下个任务域发布时刻(参照 = Date.now()): number {
  const 起点 = new Date(参照)
  for (let 天 = 0; 天 < 8; 天++) {
    for (const 小时 of 发布小时) {
      const 候选 = new Date(起点.getFullYear(), 起点.getMonth(), 起点.getDate() + 天, 小时, 0, 0, 0)
      if (候选.getTime() > 参照) return 候选.getTime()
    }
  }
  return 参照 + 12 * 60 * 60 * 1000
}

function 新任务(模板: 任务域模板, 计划发布: number, 已发布: boolean): 任务域任务 {
  const 现在 = Date.now()
  return {
    id: crypto.randomUUID(),
    标题: 模板.标题,
    说明: 模板.说明,
    提示词: 模板.提示词,
    标签: 模板.标签,
    难度: 模板.难度,
    方向: 模板.方向,
    预计分钟: 模板.预计分钟,
    状态: 已发布 ? '已发布' : '待发布',
    计划发布,
    发布时间: 已发布 ? 现在 : 0,
    领取时间: 0,
    会话id: '',
    创建时间: 现在
  }
}

function 写入任务(任务: 任务域任务, source = '', 情报id = ''): void {
  连接()
    .prepare(
      `INSERT INTO 任务域任务表
       (id, title, summary, prompt, tags, difficulty, direction, minutes, status, scheduled_at, published_at, claimed_at, conversation_id, source, intelligence_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      任务.id,
      任务.标题.slice(0, 200),
      任务.说明.slice(0, 500),
      任务.提示词.slice(0, 4000),
      任务.标签.join(',').slice(0, 200),
      任务.难度,
      任务.方向.slice(0, 60),
      Math.max(1, Math.min(120, 任务.预计分钟)),
      任务.状态,
      任务.计划发布,
      任务.发布时间,
      任务.领取时间,
      任务.会话id,
      source.slice(0, 80),
      情报id.slice(0, 60),
      任务.创建时间
    )
}

function 已有任务数(): number {
  const 行 = 连接().prepare('SELECT COUNT(*) AS n FROM 任务域任务表').get() as { n?: number } | undefined
  return Number(行?.n) || 0
}

function 待发布数(): number {
  const 行 = 连接()
    .prepare("SELECT COUNT(*) AS n FROM 任务域任务表 WHERE status = '待发布'")
    .get() as { n?: number } | undefined
  return Number(行?.n) || 0
}

function 最大排期(): number {
  const 行 = 连接()
    .prepare("SELECT MAX(scheduled_at) AS t FROM 任务域任务表 WHERE status = '待发布'")
    .get() as { t?: number } | undefined
  return Number(行?.t) || 0
}

function 追加任务(个数: number): number {
  // 模板清单为空时没有可铺的排期，直接跳过，避免 (起点+i) % 0 得到 NaN 索引崩溃
  if (任务域模板清单.length === 0) return 0
  let 参照 = 最大排期() || Date.now()
  const 总模板 = 任务域模板清单.length
  const 起点 = 已有任务数()
  let 新增 = 0
  for (let i = 0; i < 个数; i++) {
    const 模板 = 任务域模板清单[(起点 + i) % 总模板]
    参照 = 下个任务域发布时刻(参照)
    写入任务(新任务(模板, 参照, false), 模板.id)
    新增++
  }
  return 新增
}

/** 首次启动铺 1 个已发布 + 7 个排期，之后只补足待发布队列 */
export function 初始化任务域任务(): void {
  if (已有任务数() > 0) {
    补足任务域排期()
    return
  }
  const 现在 = Date.now()
  let 参照 = 现在
  for (let i = 0; i < 任务域模板清单.length; i++) {
    const 模板 = 任务域模板清单[i]
    const 已发布 = i === 0
    if (!已发布) 参照 = 下个任务域发布时刻(参照)
    const 计划 = 已发布 ? 现在 : 参照
    写入任务(新任务(模板, 计划, 已发布), 模板.id)
  }
  补足任务域排期()
}

 export function 补足任务域排期(): number {
  let 新增 = 0
  while (待发布数() < 保持待发布数量) {
    const 一步 = Math.min(保持待发布数量 - 待发布数(), 3)
    if (一步 <= 0) break
    新增 += 追加任务(一步)
  }
  return 新增
}

/** 发布已到点的任务；返回本次新发布数量 */
export function 刷新任务域发布(): number {
  if (已有任务数() === 0) 初始化任务域任务()
  const 现在 = Date.now()
  const 结果 = 连接()
    .prepare("UPDATE 任务域任务表 SET status = '已发布', published_at = ? WHERE status = '待发布' AND scheduled_at <= ?")
    .run(现在, 现在)
  补足任务域排期()
  return Number(结果.changes) || 0
}

export function 任务域列表(): 任务域任务[] {
  const 行 = 连接()
    .prepare(
      `SELECT * FROM 任务域任务表
       ORDER BY CASE status
         WHEN '已发布' THEN 0
         WHEN '已领取' THEN 1
         WHEN '待发布' THEN 2
         ELSE 3
       END,
       CASE WHEN status = '待发布' THEN scheduled_at ELSE -published_at END ASC
       LIMIT 40`
    )
    .all() as Array<Record<string, unknown>>
  return 行.map(映射)
}

export function 领取任务域(id: string, 会话id: string): 任务域任务 | null {
  const 目标 = String(id || '').trim()
  if (!目标) return null
  const 当前 = 连接().prepare('SELECT * FROM 任务域任务表 WHERE id = ?').get(目标) as Record<string, unknown> | undefined
  if (!当前) return null
  const 状态 = 转状态(String(当前.status || ''))
  if (状态 !== '已发布') return null
  连接()
    .prepare("UPDATE 任务域任务表 SET status = '已领取', claimed_at = ?, conversation_id = ? WHERE id = ?")
    .run(Date.now(), String(会话id || ''), 目标)
  return 取任务域(目标)
}

export function 完成任务域(id: string): 任务域任务 | null {
  const 目标 = String(id || '').trim()
  if (!目标) return null
  const 当前 = 连接().prepare('SELECT * FROM 任务域任务表 WHERE id = ?').get(目标) as Record<string, unknown> | undefined
  if (!当前) return null
  const 状态 = 转状态(String(当前.status || ''))
  if (状态 === '已完成') return 映射(当前)
  if (状态 !== '已领取') return null
  连接().prepare("UPDATE 任务域任务表 SET status = '已完成' WHERE id = ?").run(目标)
  return 取任务域(目标)
}

export function 取任务域(id: string): 任务域任务 | null {
  const 行 = 连接().prepare('SELECT * FROM 任务域任务表 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return 行 ? 映射(行) : null
}

/** 情报流水线生成的任务直接进入已发布，用户回到任务域列表就能领取 */
export function 创建情报任务(
  输入: {
    标题: string
    说明: string
    提示词: string
    标签: string[]
    难度: 任务域任务['难度']
    方向: string
    预计分钟: number
  },
  情报id: string
): 任务域任务 {
  const 现在 = Date.now()
  const 任务: 任务域任务 = {
    id: crypto.randomUUID(),
    标题: String(输入.标题 || '情报训练').trim().slice(0, 120),
    说明: String(输入.说明 || '').trim(),
    提示词: String(输入.提示词 || '').trim(),
    标签: Array.isArray(输入.标签) ? 输入.标签.map((项) => String(项).trim()).filter(Boolean).slice(0, 8) : [],
    难度: ['入门', '进阶', '高阶'].includes(输入.难度) ? 输入.难度 : '进阶',
    方向: String(输入.方向 || '情报').trim(),
    预计分钟: Math.max(1, Math.min(120, Number(输入.预计分钟) || 15)),
    状态: '已发布',
    计划发布: 现在,
    发布时间: 现在,
    领取时间: 0,
    会话id: '',
    来源: 情报id,
    创建时间: 现在
  }
  if (!任务.提示词) throw new Error('情报任务缺少提示词')
  写入任务(任务, '情报', 情报id)
  return 取任务域(任务.id) as 任务域任务
}
