/**
 * 启动装配：把「内核要接管的模块」集中在这里登记。
 *
 * main.ts 只调这一个函数，不再逐个 import 各域的初始化动作。
 * 目前只有维护域真的迁进来——迁移是逐个进行的，不追求一次到位。
 */

import { 内核 } from './内核/索引'
import { 内核宿主 } from './内核/实例'
import { 维护模块 } from './维护/模块'

export async function 组装内核(): Promise<内核> {
  const 实例 = new 内核()
  实例.装配([维护模块])
  await 实例.启动()
  内核宿主.当前 = 实例
  return 实例
}
