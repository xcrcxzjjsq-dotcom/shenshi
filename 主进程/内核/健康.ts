/**
 * 健康快照：把「模块状态」和「能力清单」拼成一张可以给界面看的表。
 *
 * 这一层不做判断，只做汇总。标红/标黄由界面按状态和错误决定。
 */

import type { 能力容器 } from './容器'
import type { 生命周期管理器 } from './生命周期'
import type { 依赖图 } from './注册表'

export interface 健康模块 {
  名称: string
  状态: string
  用时毫秒: number
  错误?: string
  能力数: number
}

export interface 健康能力 {
  名: string
  模块: string
  风险: string
  允许调用方: string[] | '*'
  幂等: boolean
}

export interface 健康快照 {
  模块: 健康模块[]
  能力: 健康能力[]
  统计: {
    模块数: number
    就绪数: number
    失败数: number
    跳过数: number
    能力数: number
    缺失依赖数: number
    环数: number
    /** 声明了「需要」但无人「提供」的能力条数 */
    需要缺口数: number
  }
}

export function 生成健康快照(容器: 能力容器, 生命: 生命周期管理器, 图: 依赖图): 健康快照 {
  const 能力按模块 = new Map<string, number>()
  for (const 条目 of 容器.列出能力()) {
    能力按模块.set(条目.模块, (能力按模块.get(条目.模块) ?? 0) + 1)
  }

  const 模块: 健康模块[] = 生命.全部状态().map((项) => ({
    名称: 项.名称,
    状态: 项.状态,
    用时毫秒: 项.用时毫秒,
    错误: 项.错误,
    能力数: 能力按模块.get(项.名称) ?? 0
  }))

  const 能力: 健康能力[] = 容器.列出能力().map((条目) => ({
    名: 条目.声明.名,
    模块: 条目.模块,
    风险: 条目.声明.风险,
    允许调用方: 条目.声明.允许调用方,
    幂等: 条目.声明.幂等 ?? false
  }))

  return {
    模块,
    能力,
    统计: {
      模块数: 模块.length,
      就绪数: 模块.filter((项) => 项.状态 === '就绪').length,
      失败数: 模块.filter((项) => 项.状态 === '失败').length,
      跳过数: 模块.filter((项) => 项.状态 === '跳过').length,
      能力数: 能力.length,
      缺失依赖数: 图.缺失.length,
      环数: 图.环.length,
      需要缺口数: 容器.校验需要().length
    }
  }
}
