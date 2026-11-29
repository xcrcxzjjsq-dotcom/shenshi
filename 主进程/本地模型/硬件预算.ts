import os from 'node:os'

/**
 * 本机硬件预算推荐（纯 os 探测，不读显存、不依赖第三方）。
 *
 * 思路：物理内存减去系统预留后，按 Q4_K_M 约 0.55GB/1B 参数估算可容纳规模，
 * 再按可用内存给出量化档位与线程数建议。显存不做探测（跨平台读取不可靠），
 * 避免给出误导性的 GPU 结论。
 */

export interface 硬件预算建议 {
  核心数: number
  内存GB: number
  可用内存GB: number
  建议线程数: number
  建议参数量B: number
  建议量化: string
  说明: string[]
}

const GB = 1024 ** 3
/** Q4_K_M 每 1B 参数约占用 GB（含上下文余量的保守值） */
const 每B内存GB = 0.55
/** 为系统与上下文预留的内存 GB */
const 系统预留GB = 4

function 取整档位(估算B: number): number {
  if (估算B <= 3) return 3
  if (估算B <= 7) return 7
  if (估算B <= 14) return 14
  if (估算B <= 32) return 32
  return 70
}

/** 读取本机硬件并给出模型选型建议 */
export function 读取硬件预算(): 硬件预算建议 {
  const 核心数 = Math.max(1, os.cpus().length || 4)
  const 内存GB = Math.round((os.totalmem() / GB) * 10) / 10
  const 可用内存GB = Math.max(0, Math.round((内存GB - 系统预留GB) * 10) / 10)
  const 估算B = 可用内存GB > 0 ? 可用内存GB / 每B内存GB : 0
  const 建议参数量B = 取整档位(估算B)

  let 建议量化 = 'Q4_K_M'
  if (可用内存GB >= 24) 建议量化 = 'Q5_K_M / Q6_K'
  else if (可用内存GB >= 12) 建议量化 = 'Q4_K_M'
  else if (可用内存GB >= 6) 建议量化 = 'Q4_K_S / IQ4_XS'
  else 建议量化 = 'IQ3 / Q3_K（勉强可跑，速度慢）'

  const 建议线程数 = Math.max(1, Math.min(核心数, 8))

  const 说明: string[] = []
  说明.push(`本机 ${核心数} 核、物理内存 ${内存GB}GB；按 Q4_K_M 估算可容纳约 ${建议参数量B}B 参数模型。`)
  说明.push(`建议线程数 ${建议线程数}（不必拉满核心数，超线程收益有限）。`)
  if (可用内存GB < 6) 说明.push('内存偏紧：优先选 3B 以内小模型与 IQ4/Q3 量化，关闭其他大程序。')
  else if (可用内存GB >= 24) 说明.push('内存充裕：可尝试 14B–32B 的 Q5/Q6 量化；有独立显卡时可在参数弹窗开 GPU 层。')
  else 说明.push('以上为内存口径估算，实际还受上下文长度与磁盘读取速度影响。')

  return {
    核心数,
    内存GB,
    可用内存GB,
    建议线程数,
    建议参数量B,
    建议量化,
    说明
  }
}
