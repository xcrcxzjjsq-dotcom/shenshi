import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { 数据子目录 } from '../基础/数据根'

/**
 * 超进化调度租约：替代三类心跳。
 *
 * 租约只负责互斥与 epoch 接管，不判断 L0-L2 是否免验证；
 * 验证门统一由 超进化.验证 在闭环内执行，避免两套判定分叉。
 *
 * - owner：谁在运行
 * - epoch：fencing token，旧进程复活后不能覆盖新 owner 的写入
 * - expiresAt：到期才允许接管
 *
 * 这是文件租约，前台进程与 `资源/定时常驻.js` 可以共享同一数据根。
 */
export interface 调度租约 {
  scope: string
  owner: string
  epoch: number
  acquiredAt: number
  expiresAt: number
}

function 租约目录(): string {
  return 数据子目录('数据', '超进化', '租约')
}

function 租约文件(scope: string): string {
  const hash = crypto.createHash('sha256').update(scope).digest('hex')
  return path.join(租约目录(), `${hash}.json`)
}

export function 读取租约(scope: string): 调度租约 | null {
  try {
    const 文本 = fs.readFileSync(租约文件(scope), 'utf-8')
    const 值 = JSON.parse(文本) as 调度租约
    if (!值 || 值.scope !== scope || !值.owner || !值.epoch) return null
    return 值
  } catch {
    return null
  }
}

function 写租约(lease: 调度租约): void {
  const 文件 = 租约文件(lease.scope)
  const 临时 = `${文件}.${process.pid}.${crypto.randomUUID()}.tmp`
  fs.writeFileSync(临时, JSON.stringify(lease, null, 2), 'utf-8')
  fs.renameSync(临时, 文件)
}

/** 抢租约：活跃租约拒绝；过期租约以 epoch+1 接管。 */
export function 获取租约(scope: string, owner: string, ttlMs: number): 调度租约 {
  const 当前 = 读取租约(scope)
  const 现在 = Date.now()
  if (当前 && 当前.expiresAt > 现在) {
    throw new Error(`租约 ${scope} 正由 ${当前.owner} 持有（epoch ${当前.epoch}）`)
  }
  const lease: 调度租约 = {
    scope,
    owner,
    epoch: (当前?.epoch || 0) + 1,
    acquiredAt: 现在,
    expiresAt: 现在 + Math.max(1000, ttlMs)
  }
  写租约(lease)
  return lease
}

export function 尝试获取租约(scope: string, owner: string, ttlMs: number): 调度租约 | null {
  try {
    return 获取租约(scope, owner, ttlMs)
  } catch {
    return null
  }
}

/** 只有当前 owner + epoch 才能续租；被接管后旧进程续租会失败。 */
export function 续租(lease: 调度租约, ttlMs: number): 调度租约 {
  const 当前 = 读取租约(lease.scope)
  if (!当前 || 当前.owner !== lease.owner || 当前.epoch !== lease.epoch) {
    throw new Error(`租约 ${lease.scope} 已被接管，旧 epoch ${lease.epoch} 不能续租`)
  }
  if (当前.expiresAt <= Date.now()) {
    throw new Error(`租约 ${lease.scope} 已过期，不能续租`)
  }
  const next = { ...当前, expiresAt: Date.now() + Math.max(1000, ttlMs) }
  写租约(next)
  return next
}

export function 释放租约(lease: 调度租约): void {
  const 当前 = 读取租约(lease.scope)
  if (!当前 || 当前.owner !== lease.owner || 当前.epoch !== lease.epoch) return
  try {
    fs.rmSync(租约文件(lease.scope), { force: true })
  } catch {
    // 释放失败最多等租约自然过期
  }
}

export function 租约有效(scope: string): boolean {
  const 当前 = 读取租约(scope)
  return Boolean(当前 && 当前.expiresAt > Date.now())
}
