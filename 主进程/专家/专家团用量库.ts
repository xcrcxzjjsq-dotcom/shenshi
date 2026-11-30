import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../数据层/数据根'
import type { 专家团累计用量 } from '../../共享/类型'

interface 文件结构 {
  版本: 1
  团队: Record<string, 专家团累计用量>
}

function 文件(): string {
  return path.join(数据子目录('专家团'), '累计用量.json')
}

function 读(): 文件结构 {
  try {
    if (!fs.existsSync(文件())) return { 版本: 1, 团队: {} }
    const 解析 = JSON.parse(fs.readFileSync(文件(), 'utf-8')) as 文件结构
    if (!解析 || typeof 解析.团队 !== 'object' || !解析.团队) return { 版本: 1, 团队: {} }
    return { 版本: 1, 团队: 解析.团队 }
  } catch {
    return { 版本: 1, 团队: {} }
  }
}

function 写(值: 文件结构): void {
  const 目标 = 文件()
  fs.mkdirSync(path.dirname(目标), { recursive: true })
  const 临时 = `${目标}.tmp`
  fs.writeFileSync(临时, JSON.stringify(值, null, 2), 'utf-8')
  fs.renameSync(临时, 目标)
}

function 规范(团队id: string, 值?: 专家团累计用量): 专家团累计用量 {
  return {
    团队id,
    token用量: Math.max(0, Math.round(Number(值?.token用量) || 0)),
    成员: Object.fromEntries(
      Object.entries(值?.成员 ?? {}).map(([id, 数]) => [id, Math.max(0, Math.round(Number(数) || 0))])
    ),
    更新: Math.max(0, Number(值?.更新) || 0)
  }
}

/** 未传团队 id 时返回全部；没有历史用量时返回 0 */
export function 读取累计用量(团队id?: string): 专家团累计用量[] {
  const 库 = 读()
  if (团队id) return [规范(团队id, 库.团队[团队id])]
  return Object.keys(库.团队)
    .map((id) => 规范(id, 库.团队[id]))
    .sort((甲, 乙) => 乙.更新 - 甲.更新)
}

export function 读取团队累计(团队id: string): 专家团累计用量 {
  return 读取累计用量(团队id)[0]
}

/** 只累加正向增量；同一轮内多位专家分别记，团队总量等于各位之和 */
export function 追加累计用量(团队id: string, 成员增量: Record<string, number>): 专家团累计用量 {
  const 库 = 读()
  const 旧 = 规范(团队id, 库.团队[团队id])
  let 团队增量 = 0
  for (const [id, 数] of Object.entries(成员增量)) {
    const 增量 = Math.max(0, Math.round(Number(数) || 0))
    if (增量 <= 0) continue
    旧.成员[id] = (旧.成员[id] ?? 0) + 增量
    团队增量 += 增量
  }
  if (团队增量 > 0) 旧.token用量 += 团队增量
  旧.更新 = Date.now()
  库.团队[团队id] = 旧
  写(库)
  return 旧
}

export function 重置累计用量(团队id: string): 专家团累计用量[] {
  const 库 = 读()
  delete 库.团队[团队id]
  写(库)
  return 读取累计用量()
}

export function 删除累计用量(团队id: string): void {
  const 库 = 读()
  delete 库.团队[团队id]
  写(库)
}
