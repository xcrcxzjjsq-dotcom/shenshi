import { 读取设置, 读取元数据 } from '../数据层/设置仓库'
import { 执行每日复盘, 今日是否已复盘, 执行心跳 } from './进化引擎'
import { 尝试自动优化技能 } from './技能进化'
import { 检查更新 } from './自更新'

let 定时器: NodeJS.Timeout | null = null
let 本轮运行中 = false
let 启动时刻 = 0

function 当前分钟数(): number {
  const 当前 = new Date()
  return 当前.getHours() * 60 + 当前.getMinutes()
}

function 解析时间(文本: string): number {
  const 匹配 = /^(\d{1,2}):(\d{2})$/.exec(文本.trim())
  if (!匹配) return 3 * 60 + 30
  const 小时 = Math.min(23, Math.max(0, Number(匹配[1])))
  const 分钟 = Math.min(59, Math.max(0, Number(匹配[2])))
  return 小时 * 60 + 分钟
}

async function 检查一次(): Promise<void> {
  if (本轮运行中) return
  const 设置 = 读取设置()
  if (!设置.evolutionEnabled) return
  if (!设置.apiKey.trim() && !/127\.0\.0\.1|localhost/i.test(设置.baseUrl)) return
  if (今日是否已复盘()) return
  if (当前分钟数() < 解析时间(设置.evolutionTime)) return

  本轮运行中 = true
  try {
    await 执行每日复盘('定时')
  } catch {
    // 复盘内部已记录日志
  } finally {
    本轮运行中 = false
  }
}

async function 检查心跳一次(): Promise<void> {
  if (本轮运行中) return
  const 设置 = 读取设置()
  if (!设置.heartbeatEnabled) return
  const 上次 = Number(读取元数据('最后心跳时间') || 0)
  const 间隔 = Math.max(10, Math.min(120, 设置.heartbeatIntervalMinutes || 30)) * 60 * 1000
  if (上次 > 0 && Date.now() - 上次 < 间隔) return
  if (上次 === 0 && Date.now() - 启动时刻 < 20000) return

  本轮运行中 = true
  try {
    await 执行心跳('定时')
    try {
      await 尝试自动优化技能()
    } catch {
      // 自动技能进化内部已记录日志，失败不影响心跳
    }
  } catch {
    // 心跳内部已记录日志
  } finally {
    本轮运行中 = false
  }
}

/** 启动每日复盘与 30 分钟心跳：每 60 秒检查一次，避免多个定时器互相争抢 */
export function 启动进化调度(): void {
  if (定时器) return
  启动时刻 = Date.now()
  // 启动即检查一次，补上应用关闭期间错过的复盘与心跳
  setTimeout(() => {
    void 检查一次()
    void 检查心跳一次()
  }, 15000)

  定时器 = setInterval(() => {
    void 检查一次()
    void 检查心跳一次()
  }, 60000)
}

export function 停止进化调度(): void {
  if (定时器) {
    clearInterval(定时器)
    定时器 = null
  }
}

/** 启动时检查更新（未配置清单地址时静默跳过） */
export async function 启动检查更新(): Promise<void> {
  const 设置 = 读取设置()
  if (!设置.manifestUrl.trim()) return
  try {
    await 检查更新()
  } catch {
    // 静默失败，不打扰启动
  }
}
