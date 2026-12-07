/**
 * 健康快照：把「模块状态」和「能力清单」拼成一张可以给界面看的表。
 *
 * 这一层不做判断，只做汇总。标红/标黄由界面按状态和错误决定。
 */

import type { 能力容器 } from './容器'
import type { 生命周期管理器 } from './生命周期'
import type { 依赖图 } from './注册表'
import type { 模块清单 } from './协议'

/** 模块声明的资源、环境、数据与设置项的实际核对结果 */
export interface 声明审计 {
  环境缺失: Array<{ 模块: string; 变量: string }>
  设置缺失: Array<{ 模块: string; 路径: string }>
  资源: {
    定时器: number
    短命子进程: number
    常驻子进程: number
    窗口: number
    数据库连接: number
    文件句柄: number
  }
  数据目录: Array<{ 模块: string; 名: string; 可清理: boolean }>
  数据表: Array<{ 模块: string; 表: string }>
  状态数: number
}

/** 按点分路径取值；路径不存在返回 undefined，不抛错 */
export function 按路径取值(源: unknown, 路径: string): unknown {
  let 当前: unknown = 源
  for (const 段 of String(路径 || '').split('.')) {
    if (!段) continue
    if (当前 === null || typeof 当前 !== 'object') return undefined
    当前 = (当前 as Record<string, unknown>)[段]
  }
  return 当前
}

/**
 * 把模块清单里「资源 / 环境依赖 / 状态 / 数据目录 / 数据表 / 设置项」六类声明
 * 变成可核对的审计结果：环境变量与设置项查缺失，其余按模块汇总。
 */
export function 生成声明审计(
  模块们: 模块清单[],
  选项: {
    设置读取器?: ((路径: string) => unknown) | null
    环境?: Record<string, string | undefined>
  } = {}
): 声明审计 {
  const 环境 = 选项.环境 ?? process.env
  const 审计: 声明审计 = {
    环境缺失: [],
    设置缺失: [],
    资源: { 定时器: 0, 短命子进程: 0, 常驻子进程: 0, 窗口: 0, 数据库连接: 0, 文件句柄: 0 },
    数据目录: [],
    数据表: [],
    状态数: 0
  }

  for (const 清单 of 模块们) {
    for (const 变量 of 清单.环境依赖 || []) {
      if (!String(环境[变量] || '').trim()) 审计.环境缺失.push({ 模块: 清单.名称, 变量 })
    }
    if (选项.设置读取器) {
      for (const 路径 of 清单.设置项 || []) {
        if (选项.设置读取器(路径) === undefined) 审计.设置缺失.push({ 模块: 清单.名称, 路径 })
      }
    }
    for (const [键, 有] of Object.entries(清单.资源 || {})) {
      if (有 && 键 in 审计.资源) 审计.资源[键 as keyof 声明审计['资源']] += 1
    }
    for (const 目录 of 清单.数据目录 || []) {
      审计.数据目录.push({ 模块: 清单.名称, 名: 目录.名, 可清理: 目录.可清理 })
    }
    for (const 表 of 清单.数据表 || []) 审计.数据表.push({ 模块: 清单.名称, 表 })
    审计.状态数 += (清单.状态 || []).length
  }

  return 审计
}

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
  /** 六类模块声明的核对结果 */
  声明: 声明审计
}

export function 空声明审计(): 声明审计 {
  return {
    环境缺失: [],
    设置缺失: [],
    资源: { 定时器: 0, 短命子进程: 0, 常驻子进程: 0, 窗口: 0, 数据库连接: 0, 文件句柄: 0 },
    数据目录: [],
    数据表: [],
    状态数: 0
  }
}

export function 生成健康快照(
  容器: 能力容器,
  生命: 生命周期管理器,
  图: 依赖图,
  声明: 声明审计 = 空声明审计()
): 健康快照 {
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
    },
    声明
  }
}
