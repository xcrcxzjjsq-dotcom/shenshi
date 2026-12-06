/**
 * 启动装配：把「内核要接管的模块」集中在这里登记。
 *
 * main.ts 只调这一个函数，不再逐个 import 各域的初始化动作。
 *
 * 依赖顺序由模块清单里的 依赖 决定，不靠数组顺序：
 *   数据层 → 事件总线 / 系统通知 → 其余全部
 *
 * 数据层是「关键模块」：它失败时内核不会放过，组装时直接抛错，
 * 由 main.ts 原有的 catch 接住弹框退出——和改造前的行为一致。
 */

import { 内核 } from './内核/索引'
import { 内核宿主 } from './内核/实例'
import { 数据层模块 } from './数据层/模块'
import { 事件总线模块 } from './事件总线模块'
import { 系统通知模块 } from './通知/模块'
import { 维护模块 } from './维护/模块'
import { 技能模块 } from './技能/模块'
import { 诊断模块 } from './诊断/模块'
import { 记忆模块 } from './记忆/模块'
import { 提醒模块 } from './提醒/模块'
import { 进化模块 } from './进化/模块'
import { 连接器模块 } from './连接器/模块'
import { 炼神模块 } from './任务/炼神模块'
import { 定时模块 } from './定时/模块'
import { 情报模块 } from './任务/情报模块'

export async function 组装内核(): Promise<内核> {
  const 实例 = new 内核()
  实例.装配([
    数据层模块,
    事件总线模块,
    系统通知模块,
    维护模块,
    技能模块,
    诊断模块,
    记忆模块,
    提醒模块,
    进化模块,
    连接器模块,
    炼神模块,
    定时模块,
    情报模块
  ])
  await 实例.启动()
  内核宿主.当前 = 实例

  const 致命 = 实例.致命错误()
  if (致命.length > 0) {
    throw new Error(`基础模块启动失败：${致命.map((项) => `${项.名称}（${项.错误}）`).join('；')}`)
  }
  return 实例
}

/** 窗口建好之后调用：把已启动的模块推到「就绪」，调度从此刻开始 */
export async function 内核就绪(): Promise<void> {
  await 内核宿主.当前?.就绪()
}
