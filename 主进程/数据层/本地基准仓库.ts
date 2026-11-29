import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { 本地基准记录 } from '../../共享/类型'

const 文件名 = '本地推理基准.json'
const 上限 = 120

function 文件路径(): string {
  return path.join(app.getPath('userData'), 文件名)
}

function 规范化(项: unknown): 本地基准记录 | null {
  if (!项 || typeof 项 !== 'object') return null
  const 值 = 项 as Partial<本地基准记录>
  if (!值.id || !值.时间 || !值.级别) return null
  return {
    id: String(值.id),
    模型id: String(值.模型id || ''),
    模型名称: String(值.模型名称 || ''),
    模型文件: String(值.模型文件 || ''),
    时间: Number(值.时间) || 0,
    级别: 值.级别 === '长上下文' ? '长上下文' : '短上下文',
    上下文长度: Number(值.上下文长度) || 0,
    提示tokens: Number(值.提示tokens) || 0,
    首字ms: Number(值.首字ms) || 0,
    耗时ms: Number(值.耗时ms) || 0,
    输出tokens: Number(值.输出tokens) || 0,
    吞吐: Number(值.吞吐) || 0,
    成功: Boolean(值.成功),
    错误: String(值.错误 || '')
  }
}

/** 读取本机基准记录；文件损坏时返回空，不影响对话与模型加载 */
export function 读取本地基准记录(): 本地基准记录[] {
  try {
    const 文件 = 文件路径()
    if (!fs.existsSync(文件)) return []
    const 原始 = JSON.parse(fs.readFileSync(文件, 'utf8'))
    if (!Array.isArray(原始)) return []
    return 原始
      .map(规范化)
      .filter((项): 项 is 本地基准记录 => Boolean(项))
      .sort((甲, 乙) => 乙.时间 - 甲.时间)
      .slice(0, 上限)
  } catch {
    return []
  }
}

/** 追加一轮记录；只保留最近 120 条，便于反复跑同一模型对比 */
export function 追加本地基准记录(记录: 本地基准记录[]): 本地基准记录[] {
  const 合并 = [...记录, ...读取本地基准记录()]
    .map(规范化)
    .filter((项): 项 is 本地基准记录 => Boolean(项))
    .sort((甲, 乙) => 乙.时间 - 甲.时间)
    .slice(0, 上限)
  try {
    const 文件 = 文件路径()
    fs.mkdirSync(path.dirname(文件), { recursive: true })
    fs.writeFileSync(文件, JSON.stringify(合并, null, 2), 'utf8')
  } catch {
    // 写盘失败只影响记录展示，不影响已经测出的结果
  }
  return 合并
}
