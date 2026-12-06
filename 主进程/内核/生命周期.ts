/**
 * 生命周期管理器：按拓扑序启动，逆序停止。
 *
 * 三条设计取舍：
 *   1. 单模块失败**不中断**后续——这是「一个功能坏了全崩」的解药。
 *   2. 依赖失败的模块标记「跳过」，不尝试启动（否则会拿到半个依赖）。
 *   3. 每阶段独立超时，超时算失败，不拖死整个启动。
 */

import type { 模块清单 } from './协议'
import type { 依赖图 } from './注册表'

export type 模块状态 =
  | '未初始化'
  | '已初始化'
  | '已启动'
  | '就绪'
  | '已停止'
  | '跳过'
  | '失败'

export interface 模块结果 {
  名称: string
  状态: 模块状态
  用时毫秒: number
  错误?: string
}

export class 生命周期管理器 {
  private 状态表 = new Map<string, 模块状态>()
  private 错误表 = new Map<string, string>()
  private 用时表 = new Map<string, number>()
  /** 关键模块的失败信息；非空表示这次启动是「不可用」的，调用方应退出 */
  private 致命错误表 = new Map<string, string>()

  /**
   * 按依赖图启动到「已启动」；默认单阶段 3 秒超时。
   *
   * 启动分两段是真实需求：调度类模块（提醒、定时、进化）要在窗口建好之后
   * 才能开始工作，否则可能在首屏之前弹通知或跑重活。先把所有模块推到
   * 「已启动」，窗口就绪后再由 就绪() 推到「就绪」。
   */
  async 启动(清单们: 模块清单[], 图: 依赖图, 单阶段超时毫秒 = 3000): Promise<模块结果[]> {
    const 表 = new Map(清单们.map((项) => [项.名称, 项]))
    for (const 名称 of 图.顺序) this.状态表.set(名称, '未初始化')

    const 失败集 = new Set<string>()
    const 结果: 模块结果[] = []

    for (const 名称 of 图.顺序) {
      const 清单 = 表.get(名称)
      if (!清单) continue

      const 断掉的依赖 = 清单.依赖.filter((依赖) => 失败集.has(依赖) || this.状态表.get(依赖) === '跳过')
      if (断掉的依赖.length > 0) {
        this.状态表.set(名称, '跳过')
        this.错误表.set(名称, `依赖未就绪：${断掉的依赖.join('、')}`)
        this.用时表.set(名称, 0)
        结果.push({ 名称, 状态: '跳过', 用时毫秒: 0, 错误: this.错误表.get(名称) })
        continue
      }

      const 开始 = Date.now()
      try {
        await this.阶段(清单, '初始化', 单阶段超时毫秒)
        this.状态表.set(名称, '已初始化')
        await this.阶段(清单, '启动', 单阶段超时毫秒)
        this.状态表.set(名称, '已启动')
      } catch (错误) {
        失败集.add(名称)
        this.状态表.set(名称, '失败')
        this.错误表.set(名称, 错误 instanceof Error ? 错误.message : String(错误))
        if (清单.关键) this.致命错误表.set(名称, this.错误表.get(名称) || '未知错误')
      }
      const 用时 = Date.now() - 开始
      this.用时表.set(名称, 用时)
      结果.push({ 名称, 状态: this.状态表.get(名称)!, 用时毫秒: 用时, 错误: this.错误表.get(名称) })
    }

    结果.sort((甲, 乙) => 图.顺序.indexOf(甲.名称) - 图.顺序.indexOf(乙.名称))
    return 结果
  }

  /**
   * 第二段：把「已启动」的模块推到「就绪」。
   * 窗口建好之后调用。没有就绪钩子的模块直接跳到「就绪」。
   */
  async 就绪(清单们: 模块清单[], 图: 依赖图, 单阶段超时毫秒 = 3000): Promise<模块结果[]> {
    const 表 = new Map(清单们.map((项) => [项.名称, 项]))
    const 结果: 模块结果[] = []

    for (const 名称 of 图.顺序) {
      if (this.状态表.get(名称) !== '已启动') continue
      const 清单 = 表.get(名称)
      if (!清单) continue
      const 开始 = Date.now()
      try {
        await this.阶段(清单, '就绪', 单阶段超时毫秒)
        this.状态表.set(名称, '就绪')
      } catch (错误) {
        this.状态表.set(名称, '失败')
        this.错误表.set(名称, 错误 instanceof Error ? 错误.message : String(错误))
      }
      const 用时 = Date.now() - 开始
      this.用时表.set(名称, (this.用时表.get(名称) ?? 0) + 用时)
      结果.push({ 名称, 状态: this.状态表.get(名称)!, 用时毫秒: 用时, 错误: this.错误表.get(名称) })
    }
    return 结果
  }

  /** 逆序停止：先停止、再释放；单个模块失败不影响其余 */
  async 停止(清单们: 模块清单[], 图: 依赖图): Promise<模块结果[]> {
    const 表 = new Map(清单们.map((项) => [项.名称, 项]))
    const 结果: 模块结果[] = []
    const 逆序 = [...图.顺序].reverse()

    for (const 名称 of 逆序) {
      const 当前 = this.状态表.get(名称)
      if (当前 !== '就绪' && 当前 !== '已启动' && 当前 !== '已初始化') continue
      const 清单 = 表.get(名称)
      if (!清单) continue
      const 开始 = Date.now()
      try {
        await this.阶段(清单, '停止', 3000)
        await this.阶段(清单, '释放', 3000)
        this.状态表.set(名称, '已停止')
      } catch (错误) {
        this.错误表.set(名称, 错误 instanceof Error ? 错误.message : String(错误))
      }
      const 用时 = Date.now() - 开始
      this.用时表.set(名称, 用时)
      结果.push({ 名称, 状态: this.状态表.get(名称)!, 用时毫秒: 用时, 错误: this.错误表.get(名称) })
    }
    return 结果
  }

  状态(名称: string): 模块状态 {
    return this.状态表.get(名称) ?? '未初始化'
  }

  致命错误(): Array<{ 名称: string; 错误: string }> {
    return [...this.致命错误表.entries()].map(([名称, 错误]) => ({ 名称, 错误 }))
  }

  错误(名称: string): string | undefined {
    return this.错误表.get(名称)
  }

  用时(名称: string): number {
    return this.用时表.get(名称) ?? 0
  }

  全部状态(): Array<{ 名称: string; 状态: 模块状态; 用时毫秒: number; 错误?: string }> {
    return [...this.状态表.entries()].map(([名称, 状态]) => ({
      名称,
      状态,
      用时毫秒: this.用时表.get(名称) ?? 0,
      错误: this.错误表.get(名称)
    }))
  }

  private async 阶段(
    清单: 模块清单,
    名: '初始化' | '启动' | '就绪' | '停止' | '释放',
    超时毫秒: number
  ): Promise<void> {
    const 钩子 = 清单.生命周期?.[名]
    if (!钩子) return
    let 计时: NodeJS.Timeout | null = null
    const 超时承诺 = new Promise<void>((_, 拒绝) => {
      计时 = setTimeout(() => 拒绝(new Error(`${清单.名称} 的「${名}」超时（${超时毫秒}ms）`)), 超时毫秒)
    })
    try {
      await Promise.race([Promise.resolve(钩子()), 超时承诺])
    } finally {
      if (计时) clearTimeout(计时)
    }
  }
}
