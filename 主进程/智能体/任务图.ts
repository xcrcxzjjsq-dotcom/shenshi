/**
 * 阶段 5：任务图校验与调度基础。
 *
 * 纯函数，不碰数据库、不碰文件：给定一组子任务，回答「这张图能不能执行、按什么顺序执行、现在哪些能起来」。
 * 校验失败一律中文报错，调用方据此让模型重排，不允许静默丢弃坏节点。
 */
import type { 智能体子任务, 任务图校验结果 } from '../../共享/多智能体'
import { 任务图节点上限 } from '../../共享/多智能体'

function 规范(值: string): string {
  return String(值 || '').trim()
}

/** 校验任务图：唯一根、无环、依赖存在、验收标准非空、节点数与 id 合法 */
export function 校验任务图(节点们: 智能体子任务[]): 任务图校验结果 {
  const 错误: string[] = []
  const 合法 = (序: string[]): 任务图校验结果 => ({ ok: 错误.length === 0, 错误, 拓扑序: 错误.length === 0 ? 序 : [] })

  if (!Array.isArray(节点们) || 节点们.length === 0) {
    return { ok: false, 错误: ['任务图里没有任何子任务'], 拓扑序: [] }
  }
  if (节点们.length > 任务图节点上限) {
    错误.push(`一次最多拆 ${任务图节点上限} 个子任务，当前 ${节点们.length} 个`)
  }

  const 表 = new Map<string, 智能体子任务>()
  for (const 节点 of 节点们) {
    const id = 规范(节点.id)
    if (!id) {
      错误.push('存在没有 id 的子任务')
      continue
    }
    if (表.has(id)) {
      错误.push(`子任务 id 重复：${id}`)
      continue
    }
    if (!规范(节点.目标)) 错误.push(`子任务 ${id} 缺少目标`)
    if (!规范(节点.验收标准)) 错误.push(`子任务 ${id} 缺少验收标准；必须写一条可验证的完成判据`)
    const 依赖 = Array.isArray(节点.依赖) ? 节点.依赖.map(规范).filter(Boolean) : []
    if (依赖.includes(id)) 错误.push(`子任务 ${id} 依赖了自己`)
    表.set(id, { ...节点, id, 依赖 })
  }

  // 依赖必须存在于同一张图
  for (const [id, 节点] of 表) {
    for (const 依赖 of 节点.依赖) {
      if (!表.has(依赖)) 错误.push(`子任务 ${id} 依赖的 ${依赖} 不在任务图里`)
    }
  }

  if (错误.length > 0) return 合法([])

  // 唯一根：没有依赖的节点必须恰好一个
  const 根 = [...表.values()].filter((节点) => 节点.依赖.length === 0)
  if (根.length === 0) 错误.push('任务图没有起点：每个子任务都依赖别的任务，形成环')
  if (根.length > 1) 错误.push(`任务图有 ${根.length} 个起点（${根.map((项) => 项.id).join('、')}），需要合并成一个入口任务`)

  if (错误.length > 0) return 合法([])

  // Kahn 拓扑排序；排序后仍有剩余说明有环
  const 入度 = new Map<string, number>()
  const 出边 = new Map<string, string[]>()
  for (const [id, 节点] of 表) {
    入度.set(id, 节点.依赖.length)
    出边.set(id, [])
  }
  for (const [id, 节点] of 表) {
    for (const 依赖 of 节点.依赖) 出边.get(依赖)!.push(id)
  }
  const 队列: string[] = []
  for (const [id, 度] of 入度) if (度 === 0) 队列.push(id)
  const 序: string[] = []
  while (队列.length > 0) {
    const 当前 = 队列.shift()!
    序.push(当前)
    for (const 后继 of 出边.get(当前) ?? []) {
      const 剩余 = (入度.get(后继) ?? 0) - 1
      入度.set(后继, 剩余)
      if (剩余 === 0) 队列.push(后继)
    }
  }
  if (序.length !== 表.size) {
    const 成环 = [...入度.entries()].filter(([, 度]) => 度 > 0).map(([id]) => id)
    错误.push(`任务图有环：${成环.join(' → ')} 无法排出执行顺序`)
    return 合法([])
  }

  return 合法(序)
}

/**
 * 取当前可以启动的子任务。
 * 规则：自身未完成/未运行，且所有依赖都已完成。
 */
export function 取就绪子任务(
  节点们: 智能体子任务[],
  已完成: string[],
  运行中: string[] = []
): string[] {
  const 完成集 = new Set(已完成)
  const 运行集 = new Set(运行中)
  const 表 = new Map(节点们.map((节点) => [规范(节点.id), 节点]))
  const 结果: string[] = []
  for (const [id, 节点] of 表) {
    if (完成集.has(id) || 运行集.has(id)) continue
    const 依赖 = Array.isArray(节点.依赖) ? 节点.依赖.map(规范).filter(Boolean) : []
    if (依赖.every((项) => 完成集.has(项))) 结果.push(id)
  }
  return 结果
}

/** 按拓扑序给出全部子任务；非法图返回空数组，调用方必须先校验 */
export function 排好序的子任务(节点们: 智能体子任务[]): 智能体子任务[] {
  const 校验 = 校验任务图(节点们)
  if (!校验.ok) return []
  const 表 = new Map(节点们.map((节点) => [规范(节点.id), 节点]))
  return 校验.拓扑序.map((id) => 表.get(id)!).filter(Boolean)
}

/**
 * 只做拓扑排序：不要求唯一根、不要求验收标准。
 * 合并阶段的分支天然可能有多个起点（两条互不依赖的改动），用这个而不是排好序的子任务。
 */
export function 拓扑排序(节点们: 智能体子任务[]): { 序: string[]; 有环: boolean } {
  const 表 = new Map<string, 智能体子任务>()
  for (const 节点 of 节点们) {
    const id = 规范(节点.id)
    if (!id) continue
    表.set(id, { ...节点, id, 依赖: Array.isArray(节点.依赖) ? 节点.依赖.map(规范).filter(Boolean) : [] })
  }
  const 入度 = new Map<string, number>()
  const 出边 = new Map<string, string[]>()
  for (const [id, 节点] of 表) {
    入度.set(id, 节点.依赖.filter((项) => 表.has(项)).length)
    出边.set(id, [])
  }
  for (const [id, 节点] of 表) for (const 依赖 of 节点.依赖) if (表.has(依赖)) 出边.get(依赖)!.push(id)
  const 队列: string[] = [...入度.entries()].filter(([, 度]) => 度 === 0).map(([id]) => id)
  const 序: string[] = []
  while (队列.length > 0) {
    const 当前 = 队列.shift()!
    序.push(当前)
    for (const 后继 of 出边.get(当前) ?? []) {
      const 剩余 = (入度.get(后继) ?? 0) - 1
      入度.set(后继, 剩余)
      if (剩余 === 0) 队列.push(后继)
    }
  }
  return { 序, 有环: 序.length !== 表.size }
}
