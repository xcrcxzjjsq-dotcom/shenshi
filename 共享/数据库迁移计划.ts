/**
 * 数据库迁移只按版本分支执行：旧库只跑落后版本，新库从 0 开始逐级补齐，
 * 已经到当前版本的库不重复执行任何补列/复制动作。
 */
export function 待执行架构版本(旧版本: number, 全部版本: number[]): number[] {
  const 当前 = Number.isFinite(旧版本) ? Math.max(0, Math.floor(旧版本)) : 0
  return [...new Set(全部版本)]
    .filter((版本) => Number.isFinite(版本) && 版本 > 当前)
    .sort((甲, 乙) => 甲 - 乙)
}
