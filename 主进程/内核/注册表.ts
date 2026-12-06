/**
 * 注册表：依赖图、拓扑排序、环检测、缺失依赖。
 *
 * 只做静态分析，不执行任何模块代码。缺失依赖不当作错误——
 * 迁移期必然「只接了三个模块，其余还没接」，这时候报错就没法渐进。
 * 由调用方按「严格模式」决定要不要拒绝。
 */

import type { 模块清单 } from './协议'

export interface 缺失依赖 {
  模块: string
  依赖: string
}

export interface 依赖图 {
  /** 拓扑序：依赖在前，被依赖在后 */
  顺序: string[]
  /** 环，每个环是一组模块名 */
  环: string[][]
  /** 清单里声明了、但没有对应模块的依赖 */
  缺失: 缺失依赖[]
}

export function 构建依赖图(清单们: 模块清单[]): 依赖图 {
  const 名称集 = new Set(清单们.map((项) => 项.名称))
  const 依赖表 = new Map<string, string[]>()
  const 缺失: 缺失依赖[] = []

  for (const 清单 of 清单们) {
    const 有效: string[] = []
    for (const 依赖 of 清单.依赖) {
      if (名称集.has(依赖)) 有效.push(依赖)
      else 缺失.push({ 模块: 清单.名称, 依赖 })
    }
    依赖表.set(清单.名称, 有效)
  }

  // Kahn 拓扑排序
  const 入度 = new Map<string, number>()
  const 出边 = new Map<string, string[]>()
  for (const 名称 of 名称集) {
    入度.set(名称, 0)
    出边.set(名称, [])
  }
  for (const [模块, 依赖们] of 依赖表) {
    入度.set(模块, 依赖们.length)
    for (const 依赖 of 依赖们) {
      出边.get(依赖)!.push(模块)
    }
  }

  const 队列: string[] = []
  for (const [名称, 度] of 入度) {
    if (度 === 0) 队列.push(名称)
  }
  队列.sort() // 同层按名称排序，保证每次运行的顺序一致

  const 顺序: string[] = []
  while (队列.length > 0) {
    const 当前 = 队列.shift()!
    顺序.push(当前)
    const 后继们 = [...出边.get(当前)!].sort()
    for (const 后继 of 后继们) {
      const 新度 = 入度.get(后继)! - 1
      入度.set(后继, 新度)
      if (新度 === 0) 队列.push(后继)
    }
  }

  // 剩下的就是环
  const 环: string[][] = []
  const 未排 = [...名称集].filter((名称) => !顺序.includes(名称))
  if (未排.length > 0) {
    const 已归组 = new Set<string>()
    for (const 起点 of 未排) {
      if (已归组.has(起点)) continue
      const 组: string[] = []
      let 当前: string | undefined = 起点
      const 走过 = new Set<string>()
      while (当前 && !走过.has(当前)) {
        走过.add(当前)
        组.push(当前)
        const 依赖们: string[] = 依赖表.get(当前) ?? []
        当前 = 依赖们.find((依赖) => 未排.includes(依赖) && !走过.has(依赖))
      }
      if (组.length > 0) {
        for (const 名 of 组) 已归组.add(名)
        环.push(组)
      }
    }
  }

  return { 顺序, 环, 缺失 }
}
