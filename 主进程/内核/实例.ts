/**
 * 内核宿主：让启动路径与 IPC 共用同一个内核实例。
 *
 * 用对象持有而不是 export let —— 通过 setter 之外的写法改可变导出，
 * 消费方拿到的是旧值；挂在一个对象上就没有这个坑。
 */

import type { 内核 } from './索引'

export const 内核宿主: { 当前: 内核 | null } = { 当前: null }
