import crypto from 'node:crypto'
import type { 工具评测结果, 工具评测批次 } from '../../共享/类型'
import { 工具评测用例 } from '../../共享/工具评测用例'
import { 取能力, 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '工具')
const { 流式对话, 解析运行设置 } = 模型客户端
import { 工具定义 } from './注册'

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

// 数据库能力经内核派发，调用方 '工具'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '工具')

export async function 运行工具评测(来源 = '手动', 用例名?: string[]): Promise<工具评测结果[]> {
  const 设置 = 读取设置()
  const 结果: 工具评测结果[] = []
  const 批次 = `评测-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`
  // 旧设置的 model 字段可能落后于模型中枢当前选择；评测记录与实际请求都以中枢解析结果为准
  let 实际设置 = 设置
  let 模型 = String(设置.model || 设置.当前模型配置id || '当前模型').trim()
  try {
    const 解析 = await 解析运行设置(设置)
    实际设置 = 解析.设置
    模型 = String(解析.设置.model || 模型).trim()
  } catch {
    // 解析失败时保留旧字段；真正的请求错误会记录在每条用例里
  }
  const 目标 = 用例名?.length ? 工具评测用例.filter((项) => 用例名.includes(项.名称)) : 工具评测用例
  for (const 项 of 目标) {
    const 开始 = Date.now()
    const 控制器 = new AbortController()
    const 定时 = setTimeout(() => 控制器.abort(), 60_000)
    let 实际 = ''
    let 错误 = ''
    try {
      const 调用名: string[] = []
      for await (const 事件 of 流式对话(
        实际设置,
        [
          {
            role: 'system',
            content: '你是工具选择器。根据用户请求只选择一个最合适的工具调用；不要解释，也不要编造工具。'
          },
          { role: 'user', content: 项.提示 }
        ],
        工具定义,
        控制器.signal,
        undefined,
        { 记录用量: true }
      )) {
        if (事件.type === 'tool_call') 调用名.push(...事件.calls.map((调用) => 调用.name))
      }
      实际 = 调用名.length ? 调用名.join(',') : '未调用工具'
    } catch (异常) {
      错误 = 异常 instanceof Error ? 异常.message : String(异常)
      实际 = '请求失败'
    } finally {
      clearTimeout(定时)
    }
    const 正确 = 实际 === 项.期望 || 实际.split(',').includes(项.期望)
    const 记录: 工具评测结果 = {
      id: crypto.randomUUID(),
      用例: 项.名称,
      提示词: 项.提示,
      期望: 项.期望,
      实际,
      正确,
      耗时: Date.now() - 开始,
      错误,
      时间: 开始,
      批次,
      模型,
      来源
    }
    结果.push(记录)
    保存评测(记录)
  }
  return 结果
}

export function 最近评测(上限 = 20): 工具评测结果[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, case_name, prompt, expected, actual, ok, duration_ms, error, created_at, batch_id, model, source
       FROM 工具评测表 ORDER BY created_at DESC LIMIT ?`
    )
    .all(Math.max(1, Math.min(80, 上限))) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    用例: String(项.case_name || ''),
    提示词: String(项.prompt || ''),
    期望: String(项.expected || ''),
    实际: String(项.actual || ''),
    正确: Number(项.ok) === 1,
    耗时: Number(项.duration_ms) || 0,
    错误: String(项.error || ''),
    时间: Number(项.created_at) || 0,
    批次: String(项.batch_id || ''),
    模型: String(项.model || ''),
    来源: String(项.source || '')
  }))
}

/** 按批次汇总历史评测；只统计当前评测集，旧用例和未分批次的记录不混入趋势。 */
export function 评测批次(上限 = 8): 工具评测批次[] {
  const 名称 = 工具评测用例.map((项) => 项.名称)
  if (!名称.length) return []
  const 占位 = 名称.map(() => '?').join(', ')
  const 行 = 获取数据库()
    .prepare(
      `SELECT batch_id,
              MAX(model) AS model,
              MAX(source) AS source,
              MIN(created_at) AS started_at,
              MAX(created_at + duration_ms) AS ended_at,
              SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS passed,
              COUNT(*) AS total
       FROM 工具评测表
       WHERE batch_id <> '' AND case_name IN (${占位})
       GROUP BY batch_id
       HAVING COUNT(*) >= ?
       ORDER BY started_at DESC
       LIMIT ?`
    )
    .all(...名称, 工具评测用例.length, Math.max(1, Math.min(30, 上限))) as Array<Record<string, unknown>>
  return 行.map((项) => {
    const 开始 = Number(项.started_at) || 0
    const 结束 = Number(项.ended_at) || 开始
    const 总数 = Number(项.total) || 0
    return {
      批次: String(项.batch_id || ''),
      模型: String(项.model || ''),
      来源: String(项.source || ''),
      开始时间: 开始,
      结束时间: 结束,
      耗时: Math.max(0, 结束 - 开始),
      通过: Number(项.passed) || 0,
      总数,
      完成: 总数 >= 工具评测用例.length
    }
  })
}

function 保存评测(记录: 工具评测结果): void {
  获取数据库()
    .prepare(
      `INSERT INTO 工具评测表 (id, case_name, prompt, expected, actual, ok, duration_ms, error, batch_id, model, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      记录.id,
      记录.用例,
      记录.提示词,
      记录.期望,
      记录.实际,
      记录.正确 ? 1 : 0,
      记录.耗时,
      记录.错误.slice(0, 800),
      记录.批次 || '',
      记录.模型 || '',
      记录.来源 || '手动',
      记录.时间
    )
}
