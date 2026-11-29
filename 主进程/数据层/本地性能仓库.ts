import { 获取数据库 } from './数据库'
import type { 本地性能画像, 本地性能样本 } from '../../共享/类型'

/**
 * 本地 GGUF 生成速度/耗时画像。
 *
 * 不另建表：直接从模型用量表里 provider='本地GGUF'、duration_ms>0 的成功记录聚合，
 * 给出样本量、平均/P50/P95 耗时与平均吞吐，以及最近若干次明细，供模型仓库面板展示。
 */

function 分位(排序后: number[], 比例: number): number {
  if (排序后.length === 0) return 0
  const 索引 = Math.min(排序后.length - 1, Math.max(0, Math.round((排序后.length - 1) * 比例)))
  return Math.round(排序后[索引])
}

/** 读取本地生成耗时画像；无样本时返回零值结构 */
export function 读取本地性能画像(样本上限 = 20): 本地性能画像 {
  const 空: 本地性能画像 = {
    样本数: 0,
    成功数: 0,
    失败数: 0,
    平均耗时ms: 0,
    P50耗时ms: 0,
    P95耗时ms: 0,
    平均吞吐: 0,
    最近: []
  }
  try {
    const 库 = 获取数据库()
    const 行 = 库
      .prepare(
        `SELECT created_at, duration_ms, completion_tokens, status
         FROM 模型用量表
         WHERE provider = '本地GGUF' AND duration_ms > 0
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(样本上限 * 3) as Array<{
      created_at: number
      duration_ms: number
      completion_tokens: number
      status: string
    }>
    if (!行 || 行.length === 0) return 空

    let 成功数 = 0
    let 失败数 = 0
    const 耗时: number[] = []
    const 吞吐: number[] = []
    const 最近: 本地性能样本[] = []

    for (const 项 of 行) {
      const 耗时Ms = Number(项.duration_ms) || 0
      const 输出 = Number(项.completion_tokens) || 0
      const 速度 = 耗时Ms > 0 ? 输出 / (耗时Ms / 1000) : 0
      if (项.status === '失败') {
        失败数 += 1
        continue
      }
      成功数 += 1
      if (耗时Ms > 0) {
        耗时.push(耗时Ms)
        if (速度 > 0) 吞吐.push(速度)
      }
      if (最近.length < 样本上限) {
        最近.push({ 时间: Number(项.created_at) || 0, 耗时ms: 耗时Ms, 输出tokens: 输出, 吞吐: 速度 })
      }
    }

    耗时.sort((a, b) => a - b)
    const 平均耗时ms = 耗时.length ? Math.round(耗时.reduce((a, b) => a + b, 0) / 耗时.length) : 0
    const 平均吞吐 = 吞吐.length ? 吞吐.reduce((a, b) => a + b, 0) / 吞吐.length : 0

    return {
      样本数: 成功数 + 失败数,
      成功数,
      失败数,
      平均耗时ms,
      P50耗时ms: 分位(耗时, 0.5),
      P95耗时ms: 分位(耗时, 0.95),
      平均吞吐,
      最近
    }
  } catch {
    return 空
  }
}
