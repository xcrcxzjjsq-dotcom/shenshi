/**
 * 阶段 5：子任务调度器（拓扑推进 + 并发上限 + 停止 + 超时）。
 *
 * 只做「什么时候允许启动哪一个子任务」，不直接跑模型；
 * 执行器由调用方注入（工具层 / 测试里各自实现），这样调度逻辑可以脱离模型独立验证。
 * 并发上限硬性 clamp 到 1–3，超过 3 直接中文拒绝，避免父 run 被无限扇出。
 */
import type { 智能体子任务, 子任务状态 } from '../../共享/多智能体'
import { 校验任务图, 取就绪子任务 } from './任务图'

export const 子任务并发上限 = 3

export interface 子任务执行上下文 {
  runId: string
  /** 第几次尝试；调度器当前不重试，恒为 1，保留给后续重试策略 */
  尝试: number
  /** 停止信号：父 run 停止时触发，执行器应尽快返回 */
  信号: AbortSignal
}

export interface 子任务执行结果 {
  ok: boolean
  /** 一句话结果摘要，写进调度日志与账本 */
  摘要: string
}

export type 子任务执行器 = (节点: 智能体子任务, 上下文: 子任务执行上下文) => Promise<子任务执行结果>

export interface 调度器选项 {
  /** 父 runId；子 runId 为 `<父runId>:sub:<节点id>` */
  父runId: string
  任务图: 智能体子任务[]
  并行上限?: number
  执行器: 子任务执行器
  /** 单个子任务超时，默认 10 分钟 */
  超时毫秒?: number
  /** 状态变化观察者；用于把调度状态同步到 AgentRun 快照，不参与调度判断 */
  观察?: (快照: 调度快照, 节点id?: string) => void
}

export interface 调度快照 {
  父runId: string
  并行上限: number
  状态: Record<string, 子任务状态>
  运行中: string[]
  已完成: string[]
  失败: string[]
}

export interface 调度结果 {
  ok: boolean
  /** 校验失败或并发超限时的中文原因 */
  错误: string[]
  快照: 调度快照
  日志: string[]
}

export function 创建子任务调度器(选项: 调度器选项): {
  启动: () => Promise<调度结果>
  停止: () => void
  停止一: (id: string) => boolean
  快照: () => 调度快照
} {
  const 图 = 选项.任务图 ?? []
  const 上限原值 = 选项.并行上限 ?? 子任务并发上限
  const 上限 = Math.max(1, Math.min(子任务并发上限, Math.floor(上限原值 || 1)))
  const 超时毫秒 = Math.max(1000, Math.floor(选项.超时毫秒 ?? 10 * 60 * 1000))

  const 状态表: Record<string, 子任务状态> = {}
  for (const 节点 of 图) 状态表[String(节点.id || '')] = '待办'

  const 控制器 = new AbortController()
  const 节点控制器 = new Map<string, AbortController>()
  const 节点停止 = new Set<string>()
  const 日志: string[] = []
  const 错误: string[] = []
  let 已停止 = false

  const 通知 = (id?: string): void => {
    try {
      选项.观察?.(快照(), id)
    } catch {
      // 观察者只做展示同步，失败不能改变调度结果
    }
  }

  const 快照 = (): 调度快照 => {
    const 运行中: string[] = []
    const 已完成: string[] = []
    const 失败: string[] = []
    for (const [id, 状态] of Object.entries(状态表)) {
      if (状态 === '运行中' || 状态 === '就绪') 运行中.push(id)
      else if (状态 === '已完成') 已完成.push(id)
      else if (状态 === '失败' || 状态 === '已中断') 失败.push(id)
    }
    return { 父runId: 选项.父runId, 并行上限: 上限, 状态: { ...状态表 }, 运行中, 已完成, 失败 }
  }

  const 停止 = (): void => {
    已停止 = true
    for (const [id, 状态] of Object.entries(状态表)) {
      if (状态 === '待办' || 状态 === '就绪') 状态表[id] = '已取消'
    }
    控制器.abort()
    通知()
  }

  /** 只停一个子任务；待办直接取消，运行中中断它自己的控制器 */
  const 停止一 = (id: string): boolean => {
    const 键 = String(id || '')
    const 状态 = 状态表[键]
    if (!状态) return false
    if (状态 === '待办' || 状态 === '就绪') {
      状态表[键] = '已取消'
      通知(键)
      return true
    }
    if (状态 !== '运行中') return false
    节点停止.add(键)
    节点控制器.get(键)?.abort()
    状态表[键] = '已取消'
    日志.push(`${键}：收到单节点停止请求`)
    通知(键)
    return true
  }

  const 启动 = async (): Promise<调度结果> => {
    const 校验 = 校验任务图(图)
    if (!校验.ok) {
      日志.push('任务图校验失败：' + 校验.错误.join('；'))
      return { ok: false, 错误: 校验.错误, 快照: 快照(), 日志 }
    }
    if (Number(选项.并行上限 ?? 子任务并发上限) > 子任务并发上限) {
      const 错误 = [`并行上限最多 ${子任务并发上限} 个，当前要求 ${选项.并行上限} 个`]
      日志.push(错误[0])
      return { ok: false, 错误, 快照: 快照(), 日志 }
    }

    const 节点表 = new Map(图.map((节点) => [String(节点.id), 节点]))
    let 轮次 = 0
    // 防死循环：合法图最多「每个节点一次」再多几轮收尾
    const 轮次上限 = 图.length * 3 + 5

    while (!已停止) {
      轮次 += 1
      if (轮次 > 轮次上限) {
        日志.push(`调度轮次超过上限 ${轮次上限}，已强制停止，避免重复派发`)
        break
      }
      const 已完成 = Object.entries(状态表).filter(([, 状态]) => 状态 === '已完成').map(([id]) => id)
      const 运行中 = Object.entries(状态表).filter(([, 状态]) => 状态 === '运行中').map(([id]) => id)
      // 失败 / 中断 / 取消 的节点也不能再被当成就绪重新派发（否则会无限重试）
      const 已终结 = Object.entries(状态表)
        .filter(([, 状态]) => 状态 === '失败' || 状态 === '已中断' || 状态 === '已取消')
        .map(([id]) => id)

      // 依赖失败则下游不再启动
      for (const [id, 状态] of Object.entries(状态表)) {
        if (状态 !== '待办' && 状态 !== '就绪') continue
        const 节点 = 节点表.get(id)
        if (!节点) continue
        const 依赖失败 = 节点.依赖.some((项) => 状态表[String(项)] === '失败' || 状态表[String(项)] === '已中断' || 状态表[String(项)] === '已取消')
        if (依赖失败) {
          状态表[id] = '已中断'
          日志.push(`第 ${轮次} 轮：${id} 因上游失败不再启动`)
          错误.push(`${id}：因上游失败未启动`)
          通知(id)
        }
      }

      const 可启动 = 取就绪子任务(图, 已完成, [...运行中, ...已终结]).slice(
        0,
        Math.max(0, 上限 - 运行中.length)
      )
      if (可启动.length === 0 && 运行中.length === 0) break
      if (可启动.length === 0) break

      const 本轮 = 可启动.map(async (id) => {
        const 节点 = 节点表.get(id)!
        状态表[id] = '运行中'
        日志.push(`第 ${轮次} 轮：启动 ${id}`)
        const 节点控制 = new AbortController()
        节点控制器.set(id, 节点控制)
        const 跟随父停止 = (): void => 节点控制.abort()
        if (控制器.signal.aborted) 节点控制.abort()
        else 控制器.signal.addEventListener('abort', 跟随父停止, { once: true })
        通知(id)
        let 计时器: NodeJS.Timeout | null = null
        const 超时 = new Promise<子任务执行结果>((解决) => {
          计时器 = setTimeout(() => 解决({ ok: false, 摘要: `超时：超过 ${Math.round(超时毫秒 / 1000)} 秒未完成` }), 超时毫秒)
        })
        try {
          // 执行器先挂一个 catch：超时赢了之后它才 reject 的话，不会变成未处理的 rejection 把主进程带崩
          const 执行 = 选项
            .执行器(节点, { runId: `${选项.父runId}:sub:${id}`, 尝试: 1, 信号: 节点控制.signal })
            .catch((异常) => ({ ok: false, 摘要: `执行异常：${异常 instanceof Error ? 异常.message : String(异常)}` }))
          const 结果 = await Promise.race([执行, 超时])
          if (计时器) clearTimeout(计时器)
          if (节点停止.has(id)) {
            状态表[id] = '已取消'
            日志.push(`${id}：已按单节点请求停止`)
          } else {
            状态表[id] = 结果.ok ? '已完成' : '失败'
            日志.push(`${id}：${结果.ok ? '完成' : '失败'}（${结果.摘要}）`)
            if (!结果.ok) 错误.push(`${id}：${结果.摘要}`)
          }
        } catch (异常) {
          if (计时器) clearTimeout(计时器)
          状态表[id] = 已停止 || 节点停止.has(id) ? '已取消' : '失败'
          日志.push(`${id}：异常 ${异常 instanceof Error ? 异常.message : String(异常)}`)
          if (!已停止 && !节点停止.has(id)) 错误.push(`${id}：${异常 instanceof Error ? 异常.message : String(异常)}`)
        } finally {
          节点控制器.delete(id)
          控制器.signal.removeEventListener?.('abort', 跟随父停止)
          通知(id)
        }
      })

      await Promise.all(本轮)
    }

    const 终态 = 快照()
    const 全部完成 = Object.values(终态.状态).every((状态) => 状态 === '已完成')
    if (已停止) 日志.push('调度已停止：未启动的子任务标记为已取消')
    return { ok: 全部完成, 错误, 快照: 终态, 日志 }
  }

  return { 启动, 停止, 停止一, 快照 }
}
