import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 超进化目录, 写超进化JSON } from './数据'

/** 超进化自己的只追加审计链；不依赖已关闭的门槛审计能力 */
export interface 超进化审计条目 {
  序号: number
  时间: number
  动作: string
  目标: string
  结果: string
  摘要: string
  前哈希: string
  本哈希: string
}

function 链文件(): string {
  return path.join(超进化目录('审计'), '链.ndjson')
}

function 计算哈希(字段: Omit<超进化审计条目, '本哈希'>): string {
  return crypto.createHash('sha256').update(JSON.stringify(字段)).digest('hex')
}

function 读全部(): 超进化审计条目[] {
  try {
    return fs
      .readFileSync(链文件(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((行) => JSON.parse(行) as 超进化审计条目)
  } catch {
    return []
  }
}

/** 追加一条审计；失败不打断业务，但把失败原因返回给调用方 */
export function 追加超进化审计(
  动作: string,
  目标: string,
  结果: string,
  摘要: unknown = ''
): { ok: boolean; 条目?: 超进化审计条目; 错误?: string } {
  try {
    const 全部 = 读全部()
    const 前哈希 = 全部[全部.length - 1]?.本哈希 || '0'.repeat(64)
    const 字段 = {
      序号: 全部.length + 1,
      时间: Date.now(),
      动作: String(动作 || '未命名动作').slice(0, 200),
      目标: String(目标 || '').slice(0, 600),
      结果: String(结果 || '完成').slice(0, 80),
      摘要: typeof 摘要 === 'string' ? 摘要.slice(0, 4000) : JSON.stringify(摘要).slice(0, 4000),
      前哈希
    }
    const 条目: 超进化审计条目 = { ...字段, 本哈希: 计算哈希(字段) }
    fs.mkdirSync(path.dirname(链文件()), { recursive: true })
    const 句柄 = fs.openSync(链文件(), 'a')
    try {
      fs.writeSync(句柄, `${JSON.stringify(条目)}\n`, undefined, 'utf8')
      fs.fsyncSync(句柄)
    } finally {
      fs.closeSync(句柄)
    }
    return { ok: true, 条目 }
  } catch (错误) {
    return { ok: false, 错误: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

/** 校验整条链；任何一行被改、被删或前后断裂都会指出断点 */
export function 校验超进化审计链(): { 通过: boolean; 条数: number; 断点: string } {
  const 全部 = 读全部()
  let 前哈希 = '0'.repeat(64)
  for (let 序 = 0; 序 < 全部.length; 序 += 1) {
    const 条目 = 全部[序]
    if (条目.序号 !== 序 + 1) return { 通过: false, 条数: 全部.length, 断点: `序号 ${序 + 1} 不连续` }
    if (条目.前哈希 !== 前哈希) return { 通过: false, 条数: 全部.length, 断点: `第 ${条目.序号} 条前哈希不匹配` }
    const { 本哈希, ...字段 } = 条目
    if (计算哈希(字段) !== 本哈希) return { 通过: false, 条数: 全部.length, 断点: `第 ${条目.序号} 条内容被改动` }
    前哈希 = 本哈希
  }
  return { 通过: true, 条数: 全部.length, 断点: '' }
}

/** 把审计链摘要写入独立 JSON，便于设置页/页面不读大文件也能看到状态 */
export function 写超进化审计快照(): void {
  const 校验 = 校验超进化审计链()
  写超进化JSON(path.join(超进化目录('审计'), '状态.json'), 校验)
}
