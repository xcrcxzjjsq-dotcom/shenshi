/**
 * 编排 / 悬赏的持久化层。
 *
 * 三张表：编排定义（可编排水资产）、编排运行（每次执行的状态与产物）、悬赏单（待审批队列）。
 * 另有一张键值表存「自动派单」开关，避免为了一个布尔去改应用设置的整体结构。
 */
import { 取能力 } from '../内核/能力'
import type {
  编排定义,
  编排节点,
  编排运行,
  编排运行状态,
  编排节点结果,
  悬赏单,
  悬赏状态,
  编排版本,
  修为记录
} from '../../共享/编排'
import { 归整中断运行 } from './恢复'

// 数据库能力经内核派发，调用方 '编排'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '编排')

let 已建表 = false

function 解析<T>(文本: unknown, 兜底: T): T {
  if (typeof 文本 !== 'string' || !文本) return 兜底
  try {
    return JSON.parse(文本) as T
  } catch {
    return 兜底
  }
}

export function 建编排表(): void {
  if (已建表) return
  const 库 = 获取数据库()
  库.exec(`
    CREATE TABLE IF NOT EXISTS 编排定义 (
      id TEXT PRIMARY KEY,
      名称 TEXT NOT NULL,
      说明 TEXT NOT NULL DEFAULT '',
      节点 TEXT NOT NULL DEFAULT '[]',
      创建时间 INTEGER NOT NULL,
      更新时间 INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS 编排版本 (
      id TEXT PRIMARY KEY,
      定义id TEXT NOT NULL,
      名称 TEXT NOT NULL DEFAULT '',
      说明 TEXT NOT NULL DEFAULT '',
      节点 TEXT NOT NULL DEFAULT '[]',
      时间 INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS 编排运行 (
      id TEXT PRIMARY KEY,
      定义id TEXT NOT NULL,
      定义名 TEXT NOT NULL DEFAULT '',
      状态 TEXT NOT NULL DEFAULT '待运行',
      来源 TEXT NOT NULL DEFAULT '手动',
      节点结果 TEXT NOT NULL DEFAULT '{}',
      日志 TEXT NOT NULL DEFAULT '[]',
      开始时间 INTEGER NOT NULL,
      结束时间 INTEGER
    );
    CREATE TABLE IF NOT EXISTS 悬赏单 (
      id TEXT PRIMARY KEY,
      标题 TEXT NOT NULL,
      目标 TEXT NOT NULL,
      验收标准 TEXT NOT NULL DEFAULT '',
      赏格 INTEGER NOT NULL DEFAULT 1,
      赏格依据 TEXT NOT NULL DEFAULT '',
      状态 TEXT NOT NULL DEFAULT '待派单',
      来源 TEXT NOT NULL DEFAULT '自检派单',
      运行id TEXT NOT NULL DEFAULT '',
      产物 TEXT NOT NULL DEFAULT '',
      驳回理由 TEXT NOT NULL DEFAULT '',
      创建时间 INTEGER NOT NULL,
      更新时间 INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS 编排键值 (
      键 TEXT PRIMARY KEY,
      值 TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS 修为台账 (
      id TEXT PRIMARY KEY,
      悬赏id TEXT NOT NULL DEFAULT '',
      标题 TEXT NOT NULL DEFAULT '',
      赏格 INTEGER NOT NULL DEFAULT 0,
      依据 TEXT NOT NULL DEFAULT '',
      时间 INTEGER NOT NULL
    );
  `)
  // 老库没有这两列：加列失败说明已经有了，忽略即可
  for (const 列 of ['赏格依据']) {
    try {
      库.exec(`ALTER TABLE 悬赏单 ADD COLUMN ${列} TEXT NOT NULL DEFAULT ''`)
    } catch {
      // 已存在
    }
  }
  已建表 = true
  种子默认定义()
}

/* ------------------------------ 定义 ------------------------------ */

export function 种子默认定义(): void {
  const 库 = 获取数据库()
  const 已有 = 库.prepare('SELECT COUNT(*) AS 数 FROM 编排定义').get() as { 数: number } | undefined
  if (已有 && Number(已有.数) > 0) return
  const 节点: 编排节点[] = [
    {
      id: '诊断',
      名称: '读现状',
      类型: '模型',
      依赖: [],
      提示词:
        '你是神识的自检模块。这次要处理的目标是：\n{{输入}}\n\n' +
        '请指出当前系统在这里最值得改进的一处短板，用一段话说明原因与影响，不要给方案。'
    },
    {
      id: '方案',
      名称: '出方案',
      类型: '模型',
      依赖: ['诊断'],
      提示词:
        '基于下面这段短板诊断，给出一份可落地的改动方案：\n{{诊断}}\n\n' +
        '要求：3 条以内，每条写清改哪个文件或哪个模块、改完怎么验证。不要空话。'
    }
  ]
  保存定义({
    id: '自检闭环',
    名称: '自检闭环',
    说明: '先诊断短板，再给可落地改动方案；悬赏派单默认跑这张图',
    节点
  })
}

function 读定义行(行: Record<string, unknown>): 编排定义 {
  return {
    id: String(行.id),
    名称: String(行.名称 ?? ''),
    说明: String(行.说明 ?? ''),
    节点: 解析<编排节点[]>(行.节点, []),
    创建时间: Number(行.创建时间 ?? 0),
    更新时间: Number(行.更新时间 ?? 0)
  }
}

export function 列出定义(): 编排定义[] {
  建编排表()
  const 库 = 获取数据库()
  const 行们 = 库.prepare('SELECT * FROM 编排定义 ORDER BY 更新时间 DESC').all() as Record<string, unknown>[]
  return 行们.map(读定义行)
}

export function 取定义(id: string): 编排定义 | null {
  建编排表()
  const 库 = 获取数据库()
  const 行 = 库.prepare('SELECT * FROM 编排定义 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return 行 ? 读定义行(行) : null
}

export function 保存定义(输入: Partial<编排定义>): 编排定义[] {
  建编排表()
  const 名称 = String(输入.名称 ?? '').trim()
  if (!名称) throw new Error('编排名称不能为空')
  const 节点 = Array.isArray(输入.节点) ? 输入.节点 : []
  if (节点.length === 0) throw new Error('编排至少要有一个节点')
  const id = String(输入.id ?? '').trim() || 名称
  const 现在 = Date.now()
  const 库 = 获取数据库()
  const 旧行 = 库.prepare('SELECT * FROM 编排定义 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  const 旧 = 旧行 ? 读定义行(旧行) : null
  // 内容真变了才留快照：否则每点一次保存都堆一条没有信息量的历史
  if (
    旧 &&
    (旧.名称 !== 名称 ||
      旧.说明 !== String(输入.说明 ?? '') ||
      JSON.stringify(旧.节点) !== JSON.stringify(节点))
  ) {
    存版本(旧)
  }
  库
    .prepare(
      `INSERT INTO 编排定义 (id, 名称, 说明, 节点, 创建时间, 更新时间)
       VALUES (@id, @名称, @说明, @节点, @创建时间, @更新时间)
       ON CONFLICT(id) DO UPDATE SET 名称 = @名称, 说明 = @说明, 节点 = @节点, 更新时间 = @更新时间`
    )
    .run({
      id,
      名称,
      说明: String(输入.说明 ?? ''),
      节点: JSON.stringify(节点),
      创建时间: 旧?.创建时间 ?? 现在,
      更新时间: 现在
    })
  return 列出定义()
}

/** 每个定义最多留 20 份历史，超了删最旧的 */
function 存版本(定义: 编排定义): void {
  const 库 = 获取数据库()
  const id = `ver_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  库
    .prepare(
      `INSERT INTO 编排版本 (id, 定义id, 名称, 说明, 节点, 时间) VALUES (@id, @定义id, @名称, @说明, @节点, @时间)`
    )
    .run({
      id,
      定义id: 定义.id,
      名称: 定义.名称,
      说明: 定义.说明,
      节点: JSON.stringify(定义.节点),
      时间: Date.now()
    })
  const 行们 = 库
    .prepare('SELECT id FROM 编排版本 WHERE 定义id = ? ORDER BY 时间 DESC')
    .all(定义.id) as { id: string }[]
  for (const 旧 of 行们.slice(20)) 库.prepare('DELETE FROM 编排版本 WHERE id = ?').run(旧.id)
}

export function 列出定义版本(定义id: string): 编排版本[] {
  建编排表()
  const 行们 = 获取数据库()
    .prepare('SELECT * FROM 编排版本 WHERE 定义id = ? ORDER BY 时间 DESC LIMIT 20')
    .all(定义id) as Record<string, unknown>[]
  return 行们.map((行) => ({
    id: String(行.id),
    定义id: String(行.定义id ?? ''),
    名称: String(行.名称 ?? ''),
    说明: String(行.说明 ?? ''),
    节点: 解析<编排节点[]>(行.节点, []),
    时间: Number(行.时间 ?? 0)
  }))
}

/** 回滚 = 拿旧快照再保存一次；当前内容会先被存成新版本，所以回滚本身也能再撤回 */
export function 回滚版本(版本id: string): 编排定义[] {
  建编排表()
  const 行 = 获取数据库().prepare('SELECT * FROM 编排版本 WHERE id = ?').get(版本id) as
    | Record<string, unknown>
    | undefined
  if (!行) throw new Error('这个版本已经不存在了')
  const 版本: 编排版本 = {
    id: String(行.id),
    定义id: String(行.定义id ?? ''),
    名称: String(行.名称 ?? ''),
    说明: String(行.说明 ?? ''),
    节点: 解析<编排节点[]>(行.节点, []),
    时间: Number(行.时间 ?? 0)
  }
  return 保存定义({ id: 版本.定义id, 名称: 版本.名称, 说明: 版本.说明, 节点: 版本.节点 })
}

export function 删除定义(id: string): 编排定义[] {
  建编排表()
  获取数据库().prepare('DELETE FROM 编排定义 WHERE id = ?').run(id)
  return 列出定义()
}

/* ------------------------------ 运行 ------------------------------ */

function 读运行行(行: Record<string, unknown>): 编排运行 {
  return {
    id: String(行.id),
    定义id: String(行.定义id ?? ''),
    定义名: String(行.定义名 ?? ''),
    状态: String(行.状态 ?? '待运行') as 编排运行状态,
    来源: String(行.来源 ?? '手动'),
    节点结果: 解析<Record<string, 编排节点结果>>(行.节点结果, {}),
    日志: 解析<string[]>(行.日志, []),
    开始时间: Number(行.开始时间 ?? 0),
    结束时间: 行.结束时间 === null || 行.结束时间 === undefined ? null : Number(行.结束时间)
  }
}

export function 新建运行(input: { id: string; 定义id: string; 定义名: string; 来源: string }): 编排运行 {
  建编排表()
  const 现在 = Date.now()
  获取数据库()
    .prepare(
      `INSERT INTO 编排运行 (id, 定义id, 定义名, 状态, 来源, 节点结果, 日志, 开始时间, 结束时间)
       VALUES (@id, @定义id, @定义名, '运行中', @来源, '{}', '[]', @开始时间, NULL)`
    )
    .run({ id: input.id, 定义id: input.定义id, 定义名: input.定义名, 来源: input.来源, 开始时间: 现在 })
  return {
    id: input.id,
    定义id: input.定义id,
    定义名: input.定义名,
    状态: '运行中',
    来源: input.来源,
    节点结果: {},
    日志: [],
    开始时间: 现在,
    结束时间: null
  }
}

export function 更新运行(
  id: string,
  补丁: Partial<Pick<编排运行, '状态' | '节点结果' | '日志' | '结束时间'>>
): void {
  建编排表()
  const 库 = 获取数据库()
  const 当前 = 库.prepare('SELECT * FROM 编排运行 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (!当前) return
  const 行 = 读运行行(当前)
  const 状态 = 补丁.状态 ?? 行.状态
  const 节点结果 = 补丁.节点结果 ?? 行.节点结果
  const 日志 = 补丁.日志 ?? 行.日志
  const 结束时间 = 补丁.结束时间 === undefined ? 行.结束时间 : 补丁.结束时间
  库
    .prepare('UPDATE 编排运行 SET 状态 = @状态, 节点结果 = @节点结果, 日志 = @日志, 结束时间 = @结束时间 WHERE id = @id')
    .run({ id, 状态, 节点结果: JSON.stringify(节点结果), 日志: JSON.stringify(日志), 结束时间 })
}

export function 列出运行(上限 = 30): 编排运行[] {
  建编排表()
  const 库 = 获取数据库()
  const 行们 = 库
    .prepare('SELECT * FROM 编排运行 ORDER BY 开始时间 DESC LIMIT ?')
    .all(Math.max(1, Math.min(200, Math.floor(上限)))) as Record<string, unknown>[]
  return 行们.map(读运行行)
}

export function 取运行(id: string): 编排运行 | null {
  建编排表()
  const 行 = 获取数据库().prepare('SELECT * FROM 编排运行 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return 行 ? 读运行行(行) : null
}

/**
 * 启动时清掉上个进程留下的悬挂运行。
 *
 * 审批等待只在主进程内存里，应用重启后原来的 Promise 已经不存在；
 * 不清理的话运行记录会永久停在「运行中」，自动派单还会被「执行中」的悬赏卡住。
 * 这里只改「运行中」的运行，已结束的历史记录不动。
 */
export function 清理中断运行(原因 = '应用重启'): { 运行数: number; 悬赏数: number } {
  建编排表()
  const 库 = 获取数据库()
  const 现在 = Date.now()
  const 行们 = 库.prepare("SELECT id, 节点结果, 日志 FROM 编排运行 WHERE 状态 = '运行中'").all() as Array<{
    id: string
    节点结果: string
    日志: string
  }>
  let 运行数 = 0
  for (const 行 of 行们) {
    const 归整 = 归整中断运行(解析<Record<string, 编排节点结果>>(行.节点结果, {}), 解析<string[]>(行.日志, []), 现在, 原因)
    const 结果 = 库
      .prepare(
        "UPDATE 编排运行 SET 状态 = '已停止', 节点结果 = ?, 日志 = ?, 结束时间 = ? WHERE id = ? AND 状态 = '运行中'"
      )
      .run(JSON.stringify(归整.节点结果), JSON.stringify(归整.日志), 现在, 行.id)
    运行数 += Number(结果.changes || 0)
  }
  // 派单先写「执行中」再跑图，运行 id 要等图结束才回填；重启时这些单没有收尾机会。
  const 悬赏 = 库
    .prepare("UPDATE 悬赏单 SET 状态 = '失败', 驳回理由 = ?, 更新时间 = ? WHERE 状态 = '执行中'")
    .run('应用重启，派单执行被中断，可重新派单', 现在)
  return { 运行数, 悬赏数: Number(悬赏.changes || 0) }
}

/* ------------------------------ 悬赏 ------------------------------ */

function 读悬赏行(行: Record<string, unknown>): 悬赏单 {
  return {
    id: String(行.id),
    标题: String(行.标题 ?? ''),
    目标: String(行.目标 ?? ''),
    验收标准: String(行.验收标准 ?? ''),
    赏格: Number(行.赏格 ?? 1),
    赏格依据: String(行.赏格依据 ?? ''),
    状态: String(行.状态 ?? '待派单') as 悬赏状态,
    来源: String(行.来源 ?? '自检派单'),
    运行id: String(行.运行id ?? ''),
    产物: String(行.产物 ?? ''),
    驳回理由: String(行.驳回理由 ?? ''),
    创建时间: Number(行.创建时间 ?? 0),
    更新时间: Number(行.更新时间 ?? 0)
  }
}

export function 插入悬赏(input: {
  id: string
  标题: string
  目标: string
  验收标准: string
  赏格?: number
  赏格依据?: string
  来源?: string
}): 悬赏单 {
  建编排表()
  const 现在 = Date.now()
  获取数据库()
    .prepare(
      `INSERT INTO 悬赏单 (id, 标题, 目标, 验收标准, 赏格, 赏格依据, 状态, 来源, 运行id, 产物, 驳回理由, 创建时间, 更新时间)
       VALUES (@id, @标题, @目标, @验收标准, @赏格, @赏格依据, '待派单', @来源, '', '', '', @现在, @现在)`
    )
    .run({
      id: input.id,
      标题: input.标题,
      目标: input.目标,
      验收标准: input.验收标准,
      赏格: Math.max(1, Math.floor(input.赏格 ?? 1)),
      赏格依据: input.赏格依据 ?? '',
      来源: input.来源 ?? '自检派单',
      现在
    })
  return 取悬赏(input.id)!
}

export function 更新悬赏(
  id: string,
  补丁: Partial<Pick<悬赏单, '状态' | '运行id' | '产物' | '驳回理由' | '验收标准' | '赏格' | '赏格依据'>>
): 悬赏单 | null {
  建编排表()
  const 当前 = 取悬赏(id)
  if (!当前) return null
  const 库 = 获取数据库()
  库
    .prepare(
      `UPDATE 悬赏单 SET 状态 = @状态, 运行id = @运行id, 产物 = @产物, 驳回理由 = @驳回理由,
       验收标准 = @验收标准, 赏格 = @赏格, 赏格依据 = @赏格依据, 更新时间 = @更新时间 WHERE id = @id`
    )
    .run({
      id,
      状态: 补丁.状态 ?? 当前.状态,
      运行id: 补丁.运行id ?? 当前.运行id,
      产物: 补丁.产物 ?? 当前.产物,
      驳回理由: 补丁.驳回理由 ?? 当前.驳回理由,
      验收标准: 补丁.验收标准 ?? 当前.验收标准,
      赏格: 补丁.赏格 ?? 当前.赏格,
      赏格依据: 补丁.赏格依据 ?? 当前.赏格依据 ?? '',
      更新时间: Date.now()
    })
  return 取悬赏(id)
}

export function 取悬赏(id: string): 悬赏单 | null {
  建编排表()
  const 行 = 获取数据库().prepare('SELECT * FROM 悬赏单 WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return 行 ? 读悬赏行(行) : null
}

export function 列出悬赏(上限 = 40): 悬赏单[] {
  建编排表()
  const 行们 = 获取数据库()
    .prepare('SELECT * FROM 悬赏单 ORDER BY 创建时间 DESC LIMIT ?')
    .all(Math.max(1, Math.min(200, Math.floor(上限)))) as Record<string, unknown>[]
  return 行们.map(读悬赏行)
}

export function 删除悬赏(id: string): 悬赏单[] {
  建编排表()
  获取数据库().prepare('DELETE FROM 悬赏单 WHERE id = ?').run(id)
  return 列出悬赏()
}

export function 统计悬赏(): { 待验收: number; 执行中: number; 待派单: number } {
  const 列表 = 列出悬赏(200)
  return {
    待验收: 列表.filter((项) => 项.状态 === '待验收').length,
    执行中: 列表.filter((项) => 项.状态 === '执行中').length,
    待派单: 列表.filter((项) => 项.状态 === '待派单').length
  }
}

/* ------------------------------ 修为台账 ------------------------------ */

export function 记修为(输入: {
  悬赏id: string
  标题: string
  赏格: number
  依据: string
}): void {
  建编排表()
  获取数据库()
    .prepare(
      `INSERT INTO 修为台账 (id, 悬赏id, 标题, 赏格, 依据, 时间)
       VALUES (@id, @悬赏id, @标题, @赏格, @依据, @时间)`
    )
    .run({
      id: `xw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      悬赏id: 输入.悬赏id,
      标题: 输入.标题,
      赏格: Math.max(0, Math.floor(输入.赏格)),
      依据: 输入.依据,
      时间: Date.now()
    })
}

export function 列出修为(上限 = 20): 修为记录[] {
  建编排表()
  const 行们 = 获取数据库()
    .prepare('SELECT * FROM 修为台账 ORDER BY 时间 DESC LIMIT ?')
    .all(Math.max(1, Math.min(200, Math.floor(上限)))) as Record<string, unknown>[]
  return 行们.map((行) => ({
    id: String(行.id),
    悬赏id: String(行.悬赏id ?? ''),
    标题: String(行.标题 ?? ''),
    赏格: Number(行.赏格 ?? 0),
    依据: String(行.依据 ?? ''),
    时间: Number(行.时间 ?? 0)
  }))
}

/** 总修为与本周获得单独查询，不依赖只取前 N 条的列表 */
export function 修为汇总(): { 总: number; 本周: number; 条数: number } {
  建编排表()
  const 库 = 获取数据库()
  const 总行 = 库.prepare('SELECT COALESCE(SUM(赏格), 0) AS 总, COUNT(*) AS 条数 FROM 修为台账').get() as
    | { 总: number; 条数: number }
    | undefined
  const 周行 = 库
    .prepare('SELECT COALESCE(SUM(赏格), 0) AS 总 FROM 修为台账 WHERE 时间 >= ?')
    .get(Date.now() - 7 * 24 * 3600 * 1000) as { 总: number } | undefined
  return { 总: Number(总行?.总 ?? 0), 本周: Number(周行?.总 ?? 0), 条数: Number(总行?.条数 ?? 0) }
}

/* ------------------------------ 键值（自动派单开关） ------------------------------ */

export function 读键值(键: string, 兜底: string): string {
  建编排表()
  const 行 = 获取数据库().prepare('SELECT 值 FROM 编排键值 WHERE 键 = ?').get(键) as { 值: string } | undefined
  return 行 ? String(行.值) : 兜底
}

export function 写键值(键: string, 值: string): void {
  建编排表()
  获取数据库()
    .prepare('INSERT INTO 编排键值 (键, 值) VALUES (?, ?) ON CONFLICT(键) DO UPDATE SET 值 = excluded.值')
    .run(键, 值)
}

