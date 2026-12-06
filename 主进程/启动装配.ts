/**
 * 启动装配：把「内核要接管的模块」集中在这里登记。
 *
 * main.ts 只调这一个函数，不再逐个 import 各域的初始化动作。
 * 数据根与数据库是内核的前置条件，由 main.ts 在装配前准备好——
 * 它们不进内核，否则内核反过来依赖被自己管理的模块，形成循环。
 *
 * 调度类模块（提醒/进化/连接器/炼神/定时/情报）都在「就绪」段启动，
 * 由 main.ts 在窗口建好后调用 内核就绪()，保证不在首屏之前跑重活。
 */

import { 内核 } from './内核/索引'
import { 内核宿主 } from './内核/实例'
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
  return 实例
}

/** 窗口建好之后调用：把已启动的模块推到「就绪」，调度从此刻开始 */
export async function 内核就绪(): Promise<void> {
  await 内核宿主.当前?.就绪()
}
