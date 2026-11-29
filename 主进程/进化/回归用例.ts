import fs from 'node:fs'
import path from 'node:path'
import { 数据目录 } from '../数据层/数据库'

/** 固定失败用例：技能进化时作为回归基准，校验变体是否覆盖已知失败场景 */
export interface 回归用例 {
  id: number
  场景: string
  要点: string
  来源: string
  createdAt: number
}

type 用例表 = Record<string, 回归用例[]>

function 用例文件(): string {
  const dir = path.join(数据目录(), '进化日志')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, '回归用例.json')
}

function 载入(): 用例表 {
  const 文件 = 用例文件()
  if (!fs.existsSync(文件)) return {}
  try {
    return JSON.parse(fs.readFileSync(文件, 'utf-8')) as 用例表
  } catch {
    return {}
  }
}

function 保存(表: 用例表): void {
  fs.writeFileSync(用例文件(), JSON.stringify(表, null, 2), 'utf-8')
}

/** 取某技能的固定用例（按时间倒序） */
export function 取回归用例(文件: string): 回归用例[] {
  const 表 = 载入()
  return (表[文件] ?? []).slice().reverse()
}

/**
 * 追加一条失败用例；按场景文本去重，每个技能最多保留 10 条。
 * 自动进化/复盘沉淀的失败反馈在这里成为下次优化的回归基准。
 */
export function 追加回归用例(文件: string, 场景: string, 要点: string, 来源: string): void {
  const 场景文本 = 场景.trim().slice(0, 200)
  const 要点文本 = 要点.trim().slice(0, 300)
  if (!场景文本 && !要点文本) return
  const 表 = 载入()
  const 列表 = 表[文件] ?? []
  if (列表.some((项) => 项.场景 === 场景文本)) return
  const 下一Id = 列表.reduce((最大, 项) => Math.max(最大, 项.id), 0) + 1
  列表.push({ id: 下一Id, 场景: 场景文本, 要点: 要点文本, 来源: 来源.slice(0, 60), createdAt: Date.now() })
  表[文件] = 列表.slice(-10)
  保存(表)
}
