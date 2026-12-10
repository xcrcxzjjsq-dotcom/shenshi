import type { 工具评测结果 } from './类型'

/** 工具选择评测的只取最新一次视图 */
export interface 工具评测汇总 {
  /** 每个用例的最新结果，按时间从新到旧 */
  最新: 工具评测结果[]
  通过: number
  总数: number
  /** 无评测记录时为 null，避免把“没测过”显示成 0% */
  通过率: number | null
  最近时间: number
}

/** 同一用例反复评测时只保留最新一条，旧记录仍留在历史里。 */
export function 最新工具评测(结果: 工具评测结果[]): 工具评测结果[] {
  const 映射 = new Map<string, 工具评测结果>()
  for (const 项 of 结果) {
    const 现有 = 映射.get(项.用例)
    if (!现有 || 项.时间 >= 现有.时间) 映射.set(项.用例, 项)
  }
  return Array.from(映射.values()).sort((甲, 乙) => 乙.时间 - 甲.时间)
}

export function 汇总工具评测(结果: 工具评测结果[]): 工具评测汇总 {
  const 最新 = 最新工具评测(结果)
  const 通过 = 最新.filter((项) => 项.正确).length
  const 最近时间 = 最新.reduce((最大, 项) => Math.max(最大, 项.时间), 0)
  return {
    最新,
    通过,
    总数: 最新.length,
    通过率: 最新.length > 0 ? Math.round((通过 / 最新.length) * 1000) / 10 : null,
    最近时间
  }
}
