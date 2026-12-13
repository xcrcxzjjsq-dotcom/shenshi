/**
 * 认知运行时持久层。
 *
 * 任务合同和预演复用任务运行表的 JSON 列；技能与评估单独建表，
 * 避免把「可复用的能力」混进一次性任务记录里。
 */
import crypto from 'node:crypto'
import { 获取数据库, 读取架构版本 } from '../数据层/数据库'
import { 取任务 as 取基础任务 } from '../数据层/任务仓库'
import type { 任务运行记录 } from '../数据层/任务仓库'
import { 读取上下文收据, 读取认知阶段, 读取认知证据, 读取认知验证, 认知账本统计 } from './证据'
import { 读取任务记忆, 认知记忆总数 } from './记忆'
import type { 认知技能, 认知技能步骤, 认知技能状态, 认知评估结果, 认知概览, 认知教训 } from '../../共享/认知'

interface 技能行 {
  id: string
  名称: string
  说明: string
  版本: number
  状态: 认知技能状态
  来源任务id: string
  触发_json: string
  步骤_json: string
  工作目录: string
  可执行: number
  统计_json: string
  创建时间: number
  更新时间: number
}

function 连接() {
  return 获取数据库()
}

export function 建认知表(): void {
  const 库 = 连接()
  库.exec(`
    CREATE TABLE IF NOT EXISTS 认知技能表 (
      id TEXT PRIMARY KEY,
      名称 TEXT NOT NULL DEFAULT '',
      说明 TEXT NOT NULL DEFAULT '',
      版本 INTEGER NOT NULL DEFAULT 1,
      状态 TEXT NOT NULL DEFAULT '候选',
      来源任务id TEXT NOT NULL DEFAULT '',
      触发_json TEXT NOT NULL DEFAULT '[]',
      步骤_json TEXT NOT NULL DEFAULT '[]',
      工作目录 TEXT NOT NULL DEFAULT '',
      可执行 INTEGER NOT NULL DEFAULT 0,
      统计_json TEXT NOT NULL DEFAULT '{}',
      创建时间 INTEGER NOT NULL,
      更新时间 INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 认知技能状态索引 ON 认知技能表(状态, 更新时间);
    CREATE INDEX IF NOT EXISTS 认知技能来源索引 ON 认知技能表(来源任务id);

    CREATE TABLE IF NOT EXISTS 认知评估表 (
      id TEXT PRIMARY KEY,
      技能id TEXT NOT NULL,
      通过 INTEGER NOT NULL DEFAULT 0,
      分数 REAL NOT NULL DEFAULT 0,
      检查_json TEXT NOT NULL DEFAULT '[]',
      创建时间 INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 认知评估技能索引 ON 认知评估表(技能id, 创建时间);

    CREATE TABLE IF NOT EXISTS 认知教训表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '未知',
      error TEXT NOT NULL DEFAULT '',
      advice TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 认知教训任务索引 ON 认知教训表(run_id);
  `)
  // 兼容上一版已建出的技能表：新增列不靠手动迁移
  const 技能列 = 库.prepare('PRAGMA table_info(认知技能表)').all() as Array<{ name?: string }>
  if (!技能列.some((项) => 项.name === '工作目录')) {
    库.exec("ALTER TABLE 认知技能表 ADD COLUMN 工作目录 TEXT NOT NULL DEFAULT ''")
  }
}

function 解析数组<T>(文本: string): T[] {
  try {
    const 值 = JSON.parse(文本 || '[]') as unknown
    return Array.isArray(值) ? (值 as T[]) : []
  } catch {
    return []
  }
}

function 解析对象<T>(文本: string, 兜底: T): T {
  try {
    const 值 = JSON.parse(文本 || '{}') as T
    return 值 && typeof 值 === 'object' && !Array.isArray(值) ? 值 : 兜底
  } catch {
    return 兜底
  }
}

function 映射技能(行: 技能行, 最近评估?: 认知评估结果 | null): 认知技能 {
  return {
    id: String(行.id),
    名称: String(行.名称 || ''),
    说明: String(行.说明 || ''),
    版本: Number(行.版本) || 1,
    状态: String(行.状态 || '候选') as 认知技能状态,
    来源任务id: String(行.来源任务id || ''),
    触发: 解析数组<string>(String(行.触发_json || '[]')).slice(0, 20),
    步骤: 解析数组<认知技能步骤>(String(行.步骤_json || '[]')).slice(0, 20),
    工作目录: String(行.工作目录 || ''),
    可执行: Boolean(行.可执行),
    统计: 解析对象(String(行.统计_json || '{}'), { 样本数: 0, 成功数: 0, 失败数: 0, 最近运行: 0, 影子样本数: 0, 影子成功数: 0 }),
    创建时间: Number(行.创建时间) || 0,
    更新时间: Number(行.更新时间) || 0,
    最近评估: 最近评估 || null
  }
}

export function 最近评估(技能id: string): 认知评估结果 | null {
  建认知表()
  const 行 = 连接()
    .prepare('SELECT 技能id, 通过, 分数, 检查_json, 创建时间 FROM 认知评估表 WHERE 技能id = ? ORDER BY 创建时间 DESC LIMIT 1')
    .get(技能id) as Record<string, unknown> | undefined
  if (!行) return null
  return {
    技能id: String(行.技能id || 技能id),
    通过: Boolean(行.通过),
    分数: Number(行.分数) || 0,
    检查: 解析数组(String(行.检查_json || '[]')),
    创建时间: Number(行.创建时间) || 0
  }
}

export function 列出技能(上限 = 80): 认知技能[] {
  建认知表()
  const 行们 = 连接()
    .prepare('SELECT * FROM 认知技能表 ORDER BY 更新时间 DESC LIMIT ?')
    .all(Math.max(1, Math.min(200, 上限))) as 技能行[]
  return 行们.map((行) => 映射技能(行, 最近评估(行.id)))
}

export function 取技能(id: string): 认知技能 | null {
  建认知表()
  const 行 = 连接().prepare('SELECT * FROM 认知技能表 WHERE id = ?').get(id) as 技能行 | undefined
  return 行 ? 映射技能(行, 最近评估(id)) : null
}

export function 按来源任务取技能(来源任务id: string): 认知技能 | null {
  建认知表()
  if (!来源任务id) return null
  const 行 = 连接()
    .prepare('SELECT * FROM 认知技能表 WHERE 来源任务id = ? ORDER BY 创建时间 DESC LIMIT 1')
    .get(来源任务id) as 技能行 | undefined
  return 行 ? 映射技能(行, 最近评估(行.id)) : null
}

export function 保存技能(技能: 认知技能): 认知技能 {
  建认知表()
  const 连接值 = 连接()
  连接值
    .prepare(
      `INSERT INTO 认知技能表
       (id, 名称, 说明, 版本, 状态, 来源任务id, 触发_json, 步骤_json, 工作目录, 可执行, 统计_json, 创建时间, 更新时间)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         名称 = excluded.名称,
         说明 = excluded.说明,
         版本 = excluded.版本,
         状态 = excluded.状态,
         来源任务id = excluded.来源任务id,
         触发_json = excluded.触发_json,
         步骤_json = excluded.步骤_json,
         工作目录 = excluded.工作目录,
         可执行 = excluded.可执行,
         统计_json = excluded.统计_json,
         更新时间 = excluded.更新时间`
    )
    .run(
      技能.id,
      技能.名称,
      技能.说明,
      技能.版本,
      技能.状态,
      技能.来源任务id,
      JSON.stringify(技能.触发),
      JSON.stringify(技能.步骤),
      技能.工作目录,
      技能.可执行 ? 1 : 0,
      JSON.stringify(技能.统计),
      技能.创建时间,
      技能.更新时间
    )
  return 取技能(技能.id)!
}

export function 更新技能状态(id: string, 状态: 认知技能状态): 认知技能 {
  const 技能 = 取技能(id)
  if (!技能) throw new Error('技能不存在')
  技能.状态 = 状态
  技能.更新时间 = Date.now()
  return 保存技能(技能)
}

export function 增加技能运行(技能id: string, 成功: boolean): void {
  const 技能 = 取技能(技能id)
  if (!技能) return
  const 统计 = 技能.统计
  技能.统计 = {
    样本数: (统计.样本数 || 0) + 1,
    成功数: (统计.成功数 || 0) + (成功 ? 1 : 0),
    失败数: (统计.失败数 || 0) + (成功 ? 0 : 1),
    最近运行: Date.now(),
    影子样本数: 统计.影子样本数 || 0,
    影子成功数: 统计.影子成功数 || 0
  }
  技能.更新时间 = Date.now()
  保存技能(技能)
}

export function 增加技能影子(技能id: string, 成功: boolean): void {
  const 技能 = 取技能(技能id)
  if (!技能) return
  const 统计 = 技能.统计
  技能.统计 = {
    样本数: 统计.样本数 || 0,
    成功数: 统计.成功数 || 0,
    失败数: 统计.失败数 || 0,
    最近运行: 统计.最近运行 || 0,
    影子样本数: (统计.影子样本数 || 0) + 1,
    影子成功数: (统计.影子成功数 || 0) + (成功 ? 1 : 0)
  }
  技能.更新时间 = Date.now()
  保存技能(技能)
}

export function 记录评估(结果: 认知评估结果): 认知评估结果 {
  建认知表()
  连接()
    .prepare('INSERT INTO 认知评估表 (id, 技能id, 通过, 分数, 检查_json, 创建时间) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), 结果.技能id, 结果.通过 ? 1 : 0, 结果.分数, JSON.stringify(结果.检查), 结果.创建时间)
  return 结果
}

export function 删除技能(id: string): void {
  建认知表()
  const 库 = 连接()
  库.transaction(() => {
    库.prepare('DELETE FROM 认知评估表 WHERE 技能id = ?').run(id)
    库.prepare('DELETE FROM 认知技能表 WHERE id = ?').run(id)
  })()
}

export function 记录教训(教训: Omit<认知教训, 'id'>): 认知教训 {
  建认知表()
  const 库 = 连接()
  const 已有 = 库.prepare('SELECT id FROM 认知教训表 WHERE run_id = ?').get(教训.runId) as { id?: string } | undefined
  if (已有?.id) {
    return 取教训(String(已有.id))!
  }
  const 记录: 认知教训 = { ...教训, id: crypto.randomUUID() }
  库
    .prepare(
      'INSERT INTO 认知教训表 (id, run_id, goal, category, error, advice, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(记录.id, 记录.runId, 记录.目标, 记录.分类, 记录.错误.slice(0, 1600), 记录.建议.slice(0, 800), 记录.创建时间)
  return 记录
}

export function 取教训(id: string): 认知教训 | null {
  建认知表()
  const 行 = 连接()
    .prepare('SELECT id, run_id, goal, category, error, advice, created_at FROM 认知教训表 WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined
  return 行 ? 映射教训(行) : null
}

export function 列出教训(上限 = 30): 认知教训[] {
  建认知表()
  const 行们 = 连接()
    .prepare('SELECT id, run_id, goal, category, error, advice, created_at FROM 认知教训表 ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, 上限))) as Array<Record<string, unknown>>
  return 行们.map(映射教训)
}

function 映射教训(行: Record<string, unknown>): 认知教训 {
  return {
    id: String(行.id),
    runId: String(行.run_id || ''),
    目标: String(行.goal || ''),
    分类: String(行.category || '未知') as 认知教训['分类'],
    错误: String(行.error || ''),
    建议: String(行.advice || ''),
    创建时间: Number(行.created_at) || 0
  }
}

export function 认知架构版本(): number {
  try {
    return 读取架构版本().find((项) => 项.库 === 'main')?.版本 || 0
  } catch {
    return 0
  }
}

/** 任务详情由认知域组装：数据层只负责任务本体，账本读取不回灌数据层。 */
export function 取认知任务详情(id: string): 任务运行记录 | null {
  const 任务 = 取基础任务(id)
  if (!任务) return null
  try {
    任务.verification = 读取认知验证(id)
    任务.evidence = 读取认知证据(id, 120)
    任务.contextReceipts = 读取上下文收据(id, 60)
    任务.memories = 读取任务记忆(id, 12)
    任务.phases = 读取认知阶段(id)
  } catch {
    任务.verification = null
    任务.evidence = []
    任务.contextReceipts = []
    任务.memories = []
    任务.phases = []
  }
  return 任务
}

export function 认知概览(): 认知概览 {
  建认知表()
  const 库 = 连接()
  const 任务行 = 库
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN contract_json <> '{}' THEN 1 ELSE 0 END) AS contracts
       FROM 任务运行表`
    )
    .get() as { total?: number; contracts?: number } | undefined
  const 技能行 = 库
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN 状态 = '候选' THEN 1 ELSE 0 END) AS 候选,
              SUM(CASE WHEN 状态 = '影子' THEN 1 ELSE 0 END) AS 影子,
              SUM(CASE WHEN 状态 = '生效' THEN 1 ELSE 0 END) AS 生效,
              SUM(CASE WHEN 状态 = '停用' THEN 1 ELSE 0 END) AS 停用
       FROM 认知技能表`
    )
    .get() as Record<string, unknown> | undefined
  const 教训行 = 库.prepare('SELECT COUNT(*) AS total FROM 认知教训表').get() as { total?: number } | undefined
  const 风险 = 库
    .prepare(
      `SELECT AVG(CASE
                WHEN contract_json LIKE '%"风险":"高"%' THEN 80
                WHEN contract_json LIKE '%"风险":"中"%' THEN 50
                WHEN contract_json LIKE '%"风险":"低"%' THEN 20
                ELSE NULL END) AS avg_risk
       FROM 任务运行表 WHERE contract_json <> '{}'`
    )
    .get() as { avg_risk?: number } | undefined
  const 风险值 = Number(风险?.avg_risk)
  const 账本 = 认知账本统计()
  return {
    任务数: Number(任务行?.total) || 0,
    合同数: Number(任务行?.contracts) || 0,
    技能数: Number(技能行?.total) || 0,
    候选数: Number(技能行?.候选) || 0,
    影子数: Number(技能行?.影子) || 0,
    生效数: Number(技能行?.生效) || 0,
    停用数: Number(技能行?.停用) || 0,
    教训数: Number(教训行?.total) || 0,
    平均合同风险分: Number.isFinite(风险值) ? Math.round(风险值) : 0,
    验证总数: 账本.验证总数,
    验证通过数: 账本.验证通过数,
    验证通过率: 账本.验证总数 > 0 ? Math.round((账本.验证通过数 / 账本.验证总数) * 100) : 0,
    证据数: 账本.证据数,
    上下文收据数: 账本.收据数,
    记忆数: 认知记忆总数()
  }
}
