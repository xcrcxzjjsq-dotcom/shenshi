/**
 * 命令总线：一条洋葱管道，所有通道调用都从这里过。
 *
 * 设计边界：
 *   - 总线不知道「来源可信」和「参数校验」怎么实现，它只负责按顺序编排中间件。
 *     具体实现由 ipc.ts 注入，内核保持对 electron 的零依赖。
 *   - 中间件不许重复调用 next（防「一个请求执行两次」这类事故）。
 *   - 统计内建，因为要看 shim 到底增加了多少开销。
 */

export interface 总线上下文 {
  通道: string
  事件: unknown
  参数: unknown[]
  /** 通道自带的额外来源判据，由注册方提供 */
  额外可信?: (事件: any) => boolean
}

export type 通道处理 = (事件: any, ...参数: any[]) => unknown
export type 中间件 = (上下文: 总线上下文, 下一个: () => unknown | Promise<unknown>) => unknown | Promise<unknown>

interface 通道登记 {
  处理: 通道处理
  额外可信?: (事件: any) => boolean
}

interface 通道统计 {
  调用: number
  失败: number
  总耗时: number
  最大耗时: number
}

/** 一次调用的现场记录，只留摘要，不存参数，避免把密钥带进内存 */
export interface 调用记录 {
  通道: string
  耗时毫秒: number
  成功: boolean
  错误?: string
  时间: number
}

/**
 * 通道前缀 → 已注册模块名。
 *
 * 这条映射是「内核能不能看见自己」的分界线：落在表里的通道，
 * 内核知道它属于哪个模块；落不进去的统一记作「未托管」，
 * 并在汇总里如实计数——不假装全都在管内。
 *
 * 只收录当前已注册进内核的模块对应的前缀。以后某域注册成模块，
 * 在这里加一行即可，不需要动 400 个注册点。
 */
const 模块前缀表: ReadonlyArray<readonly [string, string]> = [
  ['数据:', '数据层'],
  ['技能:', '技能'],
  ['记忆:', '记忆'],
  ['提醒:', '提醒'],
  ['进化:', '进化'],
  ['连接器:', '连接器'],
  ['炼神:', '炼神'],
  ['定时:', '定时']
]

/** 通道归属哪个模块；不属于任何已注册模块时返回「未托管」 */
export function 推断归属(通道: string): string {
  for (const [前缀, 模块] of 模块前缀表) {
    if (通道.startsWith(前缀)) return 模块
  }
  return '未托管'
}

/**
 * 取通道前缀。
 * 这是注册者自己写的分类，内核不解释它的含义，只如实分组——
 * 前缀是「浏览器」就记浏览器，是「系统」就记系统，不替它猜属于哪个目录。
 */
export function 取前缀(通道: string): string {
  const 位置 = 通道.indexOf(':')
  return 位置 > 0 ? 通道.slice(0, 位置) : '(无前缀)'
}

export class 命令总线 {
  private 中间件列表: Array<{ 名: string; 执行: 中间件 }> = []
  private 通道表 = new Map<string, 通道登记>()
  private 统计表 = new Map<string, 通道统计>()
  private 最近记录: 调用记录[] = []
  private 最近上限 = 200

  使用(名: string, 执行: 中间件): void {
    if (this.中间件列表.some((项) => 项.名 === 名)) {
      throw new Error(`中间件重名：${名}`)
    }
    this.中间件列表.push({ 名, 执行 })
  }

  注册(通道: string, 处理: 通道处理, 额外可信?: (事件: any) => boolean): void {
    if (typeof 处理 !== 'function') throw new Error(`通道 ${通道} 的处理不是函数`)
    this.通道表.set(通道, { 处理, 额外可信 })
  }

  调用(通道: string, 事件: unknown, ...参数: unknown[]): unknown {
    const 登记 = this.通道表.get(通道)
    if (!登记) throw new Error(`通道未注册：${通道}`)

    const 上下文: 总线上下文 = { 通道, 事件, 参数, 额外可信: 登记.额外可信 }
    const 开始 = performance.now()
    const 时间戳 = Date.now()
    let 索引 = -1

    const 派发 = (层: number): unknown => {
      if (层 <= 索引) {
        const 上一个 = this.中间件列表[层 - 1]?.名 ?? String(层)
        throw new Error(`中间件「${上一个}」重复调用了 next（通道 ${通道}）`)
      }
      索引 = 层
      if (层 >= this.中间件列表.length) {
        return 登记.处理(事件, ...参数)
      }
      return this.中间件列表[层].执行(上下文, () => 派发(层 + 1))
    }

    const 收尾 = (成功: boolean, 错误?: unknown): void => {
      // performance.now 是亚毫秒精度，Date.now 只能到 1ms，大量通道会全显示 0
      const 耗时 = Math.round((performance.now() - 开始) * 100) / 100
      const 旧 = this.统计表.get(通道) ?? { 调用: 0, 失败: 0, 总耗时: 0, 最大耗时: 0 }
      旧.调用 += 1
      旧.总耗时 += 耗时
      if (耗时 > 旧.最大耗时) 旧.最大耗时 = 耗时
      if (!成功) 旧.失败 += 1
      this.统计表.set(通道, 旧)

      this.最近记录.unshift({
        通道,
        耗时毫秒: 耗时,
        成功,
        错误: 成功 ? undefined : 错误 instanceof Error ? 错误.message : String(错误 ?? ''),
        时间: 时间戳
      })
      if (this.最近记录.length > this.最近上限) this.最近记录.length = this.最近上限
    }

    try {
      const 结果 = 派发(0)
      if (结果 instanceof Promise) {
        return 结果.then(
          (值) => {
            收尾(true)
            return 值
          },
          (错误) => {
            收尾(false, 错误)
            throw 错误
          }
        )
      }
      收尾(true)
      return 结果
    } catch (错误) {
      收尾(false, 错误)
      throw 错误
    }
  }

  /** 最近的调用现场，最新在前 */
  最近调用(条数 = 50): 调用记录[] {
    const 上限 = Math.max(1, Math.min(200, Math.floor(条数) || 50))
    return this.最近记录.slice(0, 上限)
  }

  中间件数(): number {
    return this.中间件列表.length
  }

  中间件名(): string[] {
    return this.中间件列表.map((项) => 项.名)
  }

  通道数(): number {
    return this.通道表.size
  }

  统计快照(): Array<{ 通道: string; 归属: string; 调用: number; 失败: number; 平均毫秒: number; 最大毫秒: number }> {
    return [...this.统计表.entries()]
      .map(([通道, 项]) => ({
        通道,
        归属: 推断归属(通道),
        调用: 项.调用,
        失败: 项.失败,
        平均毫秒: 项.调用 > 0 ? Number((项.总耗时 / 项.调用).toFixed(3)) : 0,
        最大毫秒: 项.最大耗时
      }))
      .sort((甲, 乙) => 乙.最大毫秒 - 甲.最大毫秒)
  }

  /**
   * 按模块聚合。
   * 通道数取「已注册」而非「已调用」——注册了但启动期没人调，也是模块的暴露面。
   */
  模块汇总(): Array<{
    模块: string
    通道数: number
    已调用: number
    调用: number
    失败: number
    最大毫秒: number
  }> {
    const 表 = new Map<string, { 通道数: number; 已调用: number; 调用: number; 失败: number; 最大毫秒: number }>()
    const 取 = (模块: string) => {
      let 项 = 表.get(模块)
      if (!项) {
        项 = { 通道数: 0, 已调用: 0, 调用: 0, 失败: 0, 最大毫秒: 0 }
        表.set(模块, 项)
      }
      return 项
    }
    for (const 通道 of this.通道表.keys()) 取(推断归属(通道)).通道数 += 1
    for (const [通道, 项] of this.统计表) {
      const 汇总 = 取(推断归属(通道))
      汇总.已调用 += 1
      汇总.调用 += 项.调用
      汇总.失败 += 项.失败
      if (项.最大耗时 > 汇总.最大毫秒) 汇总.最大毫秒 = 项.最大耗时
    }
    return [...表.entries()]
      .map(([模块, 项]) => ({ 模块, ...项 }))
      .sort((甲, 乙) => 乙.通道数 - 甲.通道数)
  }

  /**
   * 按通道前缀聚合——IPC 面的真实分布。
   *
   * 和 模块汇总 的区别：模块汇总只认已注册进内核的 8 个前缀，其余全进「未托管」；
   * 这里按注册者写的原始前缀分组，53 种前缀各自计数，不并成一个大桶。
   * 用途是看清「应用把多少面暴露给了渲染层，哪个面最大」。
   */
  前缀汇总(): Array<{
    前缀: string
    通道数: number
    已调用: number
    调用: number
    失败: number
    最大毫秒: number
  }> {
    const 表 = new Map<string, { 通道数: number; 已调用: number; 调用: number; 失败: number; 最大毫秒: number }>()
    const 取 = (前缀: string) => {
      let 项 = 表.get(前缀)
      if (!项) {
        项 = { 通道数: 0, 已调用: 0, 调用: 0, 失败: 0, 最大毫秒: 0 }
        表.set(前缀, 项)
      }
      return 项
    }
    for (const 通道 of this.通道表.keys()) 取(取前缀(通道)).通道数 += 1
    for (const [通道, 项] of this.统计表) {
      const 汇总 = 取(取前缀(通道))
      汇总.已调用 += 1
      汇总.调用 += 项.调用
      汇总.失败 += 项.失败
      if (项.最大耗时 > 汇总.最大毫秒) 汇总.最大毫秒 = 项.最大耗时
    }
    return [...表.entries()]
      .map(([前缀, 项]) => ({ 前缀, ...项 }))
      .sort((甲, 乙) => 乙.通道数 - 甲.通道数 || 甲.前缀.localeCompare(乙.前缀))
  }
}
