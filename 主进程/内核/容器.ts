/**
 * 能力容器：能力索引 + 调用方校验。
 *
 * 这是内核最小的可运行单元：只做两件事——把清单里的能力建成索引，
 * 调用时校验「谁在调」。策略、审计、沙箱、遥测当前都不存在，
 * 这一层也不实现；将来要加，加在这一层之上。
 */

import type { 能力声明, 模块清单 } from './协议'

export interface 能力条目 {
  模块: string
  声明: 能力声明
}

export class 能力容器 {
  private 索引 = new Map<string, 能力条目>()
  private 模块表 = new Map<string, 模块清单>()

  /** 注册一份清单；能力重名直接拒绝，避免「谁覆盖了谁」的隐形事故 */
  注册(清单: 模块清单): void {
    if (this.模块表.has(清单.名称)) {
      throw new Error(`模块重名：${清单.名称}`)
    }
    for (const 声明 of 清单.提供) {
      const 已有 = this.索引.get(声明.名)
      if (已有) {
        throw new Error(`能力重名：${声明.名}（${已有.模块} 与 ${清单.名称}）`)
      }
      if (typeof 声明.实现 !== 'function') {
        throw new Error(`能力 ${声明.名} 没有实现函数`)
      }
      this.索引.set(声明.名, { 模块: 清单.名称, 声明 })
    }
    this.模块表.set(清单.名称, 清单)
  }

  解析(能力名: string): 能力条目 | undefined {
    return this.索引.get(能力名)
  }

  /**
   * 调用能力。调用方不在「允许调用方」里就直接拒绝——默认拒绝，不是默认放行。
   * 只做调用方名单校验；工具安全由行为规则沙箱与执行沙箱承担，审计在调用方落链。
   */
  调用(能力名: string, 调用方: string, ...参数: unknown[]): unknown {
    const 条目 = this.索引.get(能力名)
    if (!条目) throw new Error(`能力不存在：${能力名}`)
    const 允许 = 条目.声明.允许调用方
    if (允许 !== '*' && !允许.includes(调用方)) {
      throw new Error(`拒绝调用：${调用方} 无权使用 ${能力名}（允许：${允许.join('、') || '无'}）`)
    }
    return 条目.声明.实现(...参数)
  }

  列出能力(): 能力条目[] {
    return [...this.索引.values()]
  }

  列出模块(): 模块清单[] {
    return [...this.模块表.values()]
  }

  有模块(名称: string): boolean {
    return this.模块表.has(名称)
  }

  /**
   * 校验每个模块声明的「需要」是否都能在某个模块的「提供」里找到。
   * 返回找不到的项；空数组表示契约闭合。
   *
   * 只做静态比对，不负责运行时放行——放行由工具入口的行为规则沙箱统一判定。
   */
  校验需要(): Array<{ 模块: string; 需要: string; 用途: string }> {
    const 提供集 = new Set(this.索引.keys())
    const 缺口: Array<{ 模块: string; 需要: string; 用途: string }> = []
    for (const 清单 of this.模块表.values()) {
      for (const 项 of 清单.需要) {
        if (!提供集.has(项.名)) 缺口.push({ 模块: 清单.名称, 需要: 项.名, 用途: 项.用途 })
      }
    }
    return 缺口
  }
}
