/**
 * 通道域驱动。
 *
 * 只做三件事：按清单顺序执行「初始化」、把失败收集起来、保证重复调用无副作用。
 *
 * 不做能力容器、不做监督重启、不做健康快照——那些是内核的职责，
 * 而通道域不需要它们。这里刻意保持极薄：一旦本文件开始长业务逻辑，
 * 就等于在注册层又造了一个内核。
 */

import type { 模块清单 } from '../内核/协议'
import { 通道模块清单 } from './清单'

export interface 通道注册失败 {
  名称: string
  错误: string
}

let 已执行 = false
let 失败记录: 通道注册失败[] = []

function 归一错误(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

/**
 * 注册全部通道域，返回失败清单（空数组表示全部成功）。
 *
 * 顺序即 `清单.ts` 的数组顺序，与拆分前 `ipc.ts` 的调用顺序一致。
 * 单个域失败不会中断其余域：通道域之间是并列关系，一个域挂了不该让
 * 其他功能一起不可用。失败的域由调用方决定是抛错还是只记日志。
 */
export function 注册全部通道域(): 通道注册失败[] {
  if (已执行) return [...失败记录]
  已执行 = true
  失败记录 = []

  for (const 模块 of 通道模块清单) {
    const 初始化 = 模块.生命周期?.初始化
    if (!初始化) continue
    try {
      const 结果 = 初始化()
      // 初始化声明为 async，同步抛出的错误会变成 rejected Promise，
      // 必须挂 catch 才能收得到；注册动作本身是同步完成的，不会拖慢启动。
      if (结果 && typeof (结果 as Promise<void>).catch === 'function') {
        void (结果 as Promise<void>).catch((错误: unknown) => {
          失败记录.push({ 名称: 模块.名称, 错误: 归一错误(错误) })
        })
      }
    } catch (错误) {
      失败记录.push({ 名称: 模块.名称, 错误: 归一错误(错误) })
    }
  }

  return [...失败记录]
}

/** 清单里声明的通道域数量，供健康页与自检比对 */
export function 通道域总数(): number {
  return 通道模块清单.length
}

/** 已发生的注册失败快照 */
export function 通道域失败(): 通道注册失败[] {
  return [...失败记录]
}
