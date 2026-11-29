import type { 并发统计 } from '../../共享/推理'

/**
 * 推理服务并发控制：槽位 + 有限排队 + 取消 + 首 token 延迟统计。
 * 不做「无限排队」——排队超上限直接给 429，避免神识 自己把内存吃满。
 */

export interface 队列配置 {
  并发上限: number
  排队上限: number
  超时毫秒: number
}

interface 任务<T> {
  执行: (信号: AbortSignal) => Promise<T>
  解决: (值: T) => void
  拒绝: (错误: Error) => void
  控制器: AbortController
  定时: ReturnType<typeof setTimeout>
  入队时间: number
}

let 配置: 队列配置 = { 并发上限: 2, 排队上限: 16, 超时毫秒: 300_000 }
let 进行中 = 0
const 排队: Array<任务<unknown>> = []
const 统计 = {
  完成: 0,
  失败: 0,
  取消: 0,
  首token样本: [] as Array<{ 毫秒: number; 速率: number }>
}

export function 设置队列配置(新配置: Partial<队列配置>): void {
  配置 = { ...配置, ...新配置 }
}

function 记录首token(毫秒: number, 速率: number): void {
  统计.首token样本.push({ 毫秒, 速率 })
  if (统计.首token样本.length > 200) 统计.首token样本.shift()
}

export function 记录首token样本(毫秒: number, 速率: number): void {
  记录首token(毫秒, 速率)
}

function 分位(值: number[], p: number): number {
  if (值.length === 0) return 0
  const 排序 = [...值].sort((甲, 乙) => 甲 - 乙)
  const 位置 = Math.min(排序.length - 1, Math.max(0, Math.ceil((p / 100) * 排序.length) - 1))
  return Math.round(排序[位置])
}

export function 读取并发统计(): 并发统计 {
  const 样本 = 统计.首token样本
  const 平均速率 = 样本.length ? 样本.reduce((和, 项) => 和 + 项.速率, 0) / 样本.length : 0
  return {
    并发上限: 配置.并发上限,
    进行中,
    排队中: 排队.length,
    累计完成: 统计.完成,
    累计失败: 统计.失败,
    累计取消: 统计.取消,
    首token毫秒P50: 分位(样本.map((项) => 项.毫秒), 50),
    首token毫秒P95: 分位(样本.map((项) => 项.毫秒), 95),
    平均输出速率: Math.round(平均速率 * 100) / 100
  }
}

export class 队列已满错误 extends Error {
  constructor() {
    super(`推理服务排队已满（上限 ${配置.排队上限}），请稍后重试`)
    this.name = '队列已满错误'
  }
}

/** 提交一个推理任务；超出并发会排队，超出排队上限直接抛 队列已满错误 */
export function 提交<T>(执行: (信号: AbortSignal) => Promise<T>, 外部信号?: AbortSignal): Promise<T> {
  return new Promise<T>((解决, 拒绝) => {
    if (排队.length >= 配置.排队上限) {
      拒绝(new 队列已满错误())
      return
    }
    const 控制器 = new AbortController()
    const 任务项: 任务<T> = {
      执行,
      解决,
      拒绝,
      控制器,
      定时: setTimeout(() => 控制器.abort(), 配置.超时毫秒),
      入队时间: Date.now()
    }
    if (外部信号) {
      if (外部信号.aborted) {
        clearTimeout(任务项.定时)
        统计.取消 += 1
        拒绝(new Error('客户端已断开'))
        return
      }
      外部信号.addEventListener('abort', () => 控制器.abort(), { once: true })
    }
    排队.push(任务项 as 任务<unknown>)
    调度()
  })
}

function 调度(): void {
  while (进行中 < 配置.并发上限 && 排队.length > 0) {
    const 下一个 = 排队.shift()!
    进行中 += 1
    void (async () => {
      try {
        const 值 = await 下一个.执行(下一个.控制器.signal)
        统计.完成 += 1
        下一个.解决(值)
      } catch (错误) {
        if (下一个.控制器.signal.aborted) 统计.取消 += 1
        else 统计.失败 += 1
        下一个.拒绝(错误 instanceof Error ? 错误 : new Error(String(错误)))
      } finally {
        clearTimeout(下一个.定时)
        进行中 = Math.max(0, 进行中 - 1)
        调度()
      }
    })()
  }
}

/** 停止服务时清空排队并取消执行中的任务 */
export function 清空队列(): void {
  while (排队.length > 0) {
    const 项 = 排队.shift()!
    clearTimeout(项.定时)
    项.控制器.abort()
    项.拒绝(new Error('推理服务已停止'))
    统计.取消 += 1
  }
}
