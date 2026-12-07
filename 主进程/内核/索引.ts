/**
 * 内核门面：容器 + 注册表 + 生命周期 + 健康，四件拼成一个可用的整体。
 *
 * 现阶段只做到「能装配、能启停、能看健康」。命令总线、策略、遥测
 * 都还没接，它们会在这一层之上叠加，不改这里的四个件。
 */

import { 能力容器 } from './容器'
import { 生命周期管理器, type 模块结果 } from './生命周期'
import { 构建依赖图, type 依赖图 } from './注册表'
import { 生成健康快照, 生成声明审计, type 健康快照 } from './健康'
import type { 模块清单 } from './协议'

export class 内核 {
  readonly 容器 = new 能力容器()
  readonly 生命 = new 生命周期管理器()

  private 清单们: 模块清单[] = []
  private 图: 依赖图 | null = null
  private 设置读取器: ((路径: string) => unknown) | null = null

  /** 设置读取器：按点分路径返回设置值；装配后由宿主注入，缺失路径返回 undefined */
  设设置读取器(读取器: (路径: string) => unknown): void {
    this.设置读取器 = 读取器
  }

  /**
   * 装配：注册清单、建依赖图。
   * 严格模式下，环或缺失依赖会直接抛错；迁移期用非严格模式，
   * 让未接入的模块以「缺失」形式暴露出来，而不是拒绝启动。
   */
  装配(清单们: 模块清单[], 严格 = false): 依赖图 {
    this.清单们 = 清单们
    for (const 清单 of 清单们) this.容器.注册(清单)
    const 图 = 构建依赖图(清单们)
    if (严格) {
      if (图.环.length > 0) {
        throw new Error(`依赖成环：${图.环.map((组) => `[${组.join(' → ')}]`).join(' ')}`)
      }
      if (图.缺失.length > 0) {
        throw new Error(
          `依赖缺失：${图.缺失.map((项) => `${项.模块} → ${项.依赖}`).join('、')}`
        )
      }
      const 缺口 = this.容器.校验需要()
      if (缺口.length > 0) {
        throw new Error(
          `能力需要无人提供：${缺口.map((项) => `${项.模块} 需要 ${项.需要}`).join('、')}`
        )
      }
    }
    this.图 = 图
    return 图
  }

  /** 第一段：启动到「已启动」。窗口建好之前调用 */
  async 启动(单阶段超时毫秒 = 3000): Promise<模块结果[]> {
    if (!this.图) throw new Error('内核尚未装配，不能启动')
    return this.生命.启动(this.清单们, this.图, 单阶段超时毫秒)
  }

  /** 第二段：推到「就绪」。窗口建好之后调用 */
  async 就绪(单阶段超时毫秒 = 3000): Promise<模块结果[]> {
    if (!this.图) throw new Error('内核尚未装配，不能就绪')
    return this.生命.就绪(this.清单们, this.图, 单阶段超时毫秒)
  }

  /** 一次跑完两段，供自检和不关心时机的调用方使用 */
  async 启动并就绪(单阶段超时毫秒 = 3000): Promise<模块结果[]> {
    await this.启动(单阶段超时毫秒)
    return this.就绪(单阶段超时毫秒)
  }

  async 停止(): Promise<模块结果[]> {
    if (!this.图) throw new Error('内核尚未装配，不能停止')
    return this.生命.停止(this.清单们, this.图)
  }

  健康(): 健康快照 {
    if (!this.图) throw new Error('内核尚未装配，没有健康数据')
    // 每次取健康快照时重新核对声明：设置可能在运行期被改，环境变量也可能变化
    const 声明 = 生成声明审计(this.清单们, { 设置读取器: this.设置读取器 })
    return 生成健康快照(this.容器, this.生命, this.图, 声明)
  }

  /** 声明了「需要」但没有任何模块「提供」的能力；空数组表示契约闭合 */
  需要缺口(): Array<{ 模块: string; 需要: string; 用途: string }> {
    return this.容器.校验需要()
  }

  /** 关键模块失败清单；非空说明这次启动不可用，调用方应退出 */
  致命错误(): Array<{ 名称: string; 错误: string }> {
    return this.生命.致命错误()
  }

  依赖图(): 依赖图 | null {
    return this.图
  }
}

export { 能力容器 } from './容器'
export { 生命周期管理器 } from './生命周期'
export { 构建依赖图 } from './注册表'
export { 生成健康快照 } from './健康'
export type { 模块清单, 能力声明 } from './协议'
export type { 依赖图 } from './注册表'
export type { 健康快照 } from './健康'
export type { 模块结果, 模块状态 } from './生命周期'
