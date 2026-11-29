import crypto from 'node:crypto'
import { 获取数据库 } from '../数据层/数据库'
import { 读取设置 } from '../数据层/设置仓库'
import type { 炼神情报, 炼神情报概览, 炼神情报状态 } from '../../共享/类型'

function 连接() {
  return 获取数据库()
}

function 转状态(值: string): 炼神情报状态 {
  return ['新', '已用', '忽略'].includes(值) ? (值 as 炼神情报状态) : '新'
}

function 映射(行: Record<string, unknown>): 炼神情报 {
  return {
    id: String(行.id || ''),
    标题: String(行.title || ''),
    摘要: String(行.summary || ''),
    来源: String(行.source || ''),
    链接: String(行.url || ''),
    标签: String(行.tags || '')
      .split(',')
      .map((项) => 项.trim())
      .filter(Boolean),
    分数: Number(行.score) || 0,
    状态: 转状态(String(行.status || '')),
    采集时间: Number(行.fetched_at) || 0,
    引用任务数: Number(行.task_count) || 0
  }
}

export function 保存情报(输入: {
  标题: string
  摘要: string
  来源: string
  链接: string
  标签: string[]
  分数: number
}): 炼神情报 | null {
  const 链接 = String(输入.链接 || '').trim()
  if (!/^https?:\/\//i.test(链接)) return null
  const 现在 = Date.now()
  const id = crypto.randomUUID()
  连接()
    .prepare(
      `INSERT OR IGNORE INTO 炼神情报表
       (id, title, summary, source, url, tags, score, status, fetched_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '新', ?, ?)`
    )
    .run(
      id,
      String(输入.标题 || '（无标题）').trim().slice(0, 200),
      String(输入.摘要 || '').trim().slice(0, 800),
      String(输入.来源 || '').trim().slice(0, 120),
      链接.slice(0, 1200),
      (输入.标签 || []).join(',').slice(0, 200),
      Math.max(0, Math.min(100, Math.round(Number(输入.分数) || 0))),
      现在,
      现在
    )
  const 行 = 连接().prepare('SELECT * FROM 炼神情报表 WHERE url = ?').get(链接) as
    | Record<string, unknown>
    | undefined
  return 行 ? 映射(行) : null
}

export function 列出情报(上限 = 24): 炼神情报[] {
  const 行 = 连接()
    .prepare(
      `SELECT i.*, (
         SELECT COUNT(*) FROM 炼神任务表 t WHERE t.intelligence_id = i.id
       ) AS task_count
       FROM 炼神情报表 i
       WHERE i.status != '忽略'
       ORDER BY i.fetched_at DESC, i.score DESC
       LIMIT ?`
    )
    .all(Math.max(1, Math.min(80, 上限))) as Array<Record<string, unknown>>
  return 行.map(映射)
}

export function 取情报(id: string): 炼神情报 | null {
  const 行 = 连接().prepare('SELECT * FROM 炼神情报表 WHERE id = ?').get(String(id || '')) as
    | Record<string, unknown>
    | undefined
  return 行 ? 映射(行) : null
}

export function 标记情报已用(id: string): void {
  连接().prepare("UPDATE 炼神情报表 SET status = '已用' WHERE id = ?").run(id)
}

export function 忽略情报(id: string): void {
  连接().prepare("UPDATE 炼神情报表 SET status = '忽略' WHERE id = ?").run(id)
}

function 读合计(键: string): string {
  const 行 = 连接().prepare('SELECT value FROM 炼神采集合计表 WHERE key = ?').get(键) as
    | { value?: string }
    | undefined
  return String(行?.value || '')
}

function 写合计(键: string, 值: string): void {
  连接()
    .prepare('INSERT INTO 炼神采集合计表 (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(键, 值)
}

export function 情报概览(): 炼神情报概览 {
  const 设置 = 读取设置()
  const 最后采集 = Number(读合计('最后采集')) || 0
  const 最后状态 = 读合计('最后状态')
  const 最后说明 = 读合计('最后说明')
  const 采集次数 = Number(读合计('采集次数')) || 0
  const 生成任务数 = Number(读合计('生成任务数')) || 0
  return {
    列表: 列出情报(),
    最后采集,
    最后状态: (['成功', '失败', '进行中'].includes(最后状态) ? 最后状态 : '') as 炼神情报概览['最后状态'],
    最后说明,
    采集次数,
    生成任务数,
    自动采集: 读合计('自动采集') !== '0',
    需要联网: 设置.searchProvider !== 'off'
  }
}

export function 设置自动采集(开启: boolean): void {
  写合计('自动采集', 开启 ? '1' : '0')
}

/** 记录一次采集的最终状态；失败也留下原因，界面不需要猜 */
export function 记录情报采集(状态: '成功' | '失败' | '进行中', 说明: string, 新增任务 = 0): void {
  const 现在 = Date.now()
  写合计('最后采集', String(现在))
  写合计('最后状态', 状态)
  写合计('最后说明', 说明.slice(0, 400))
  if (状态 !== '进行中') 写合计('采集次数', String((Number(读合计('采集次数')) || 0) + 1))
  if (新增任务 > 0) 写合计('生成任务数', String((Number(读合计('生成任务数')) || 0) + 新增任务))
}
