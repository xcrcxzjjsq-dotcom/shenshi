import { 获取数据库 } from './数据库'

/** 单个模型 Key 当天的网关用量 */
export interface 网关键用量 {
  tokens: number
  requests: number
  failed: number
  lastAt: number
}

interface 行结构 {
  tokens?: number
  requests?: number
  failed?: number
  last_at?: number
}

/** 读取某个 Key 指定日期的累计用量；没有记录时返回全 0 */
export function 读取键用量(keyId: string, day: string): 网关键用量 {
  const 行 = 获取数据库()
    .prepare('SELECT tokens, requests, failed, last_at FROM 网关用量表 WHERE key_id = ? AND day = ?')
    .get(keyId, day) as 行结构 | undefined
  return {
    tokens: Math.max(0, Number(行?.tokens) || 0),
    requests: Math.max(0, Number(行?.requests) || 0),
    failed: Math.max(0, Number(行?.failed) || 0),
    lastAt: Math.max(0, Number(行?.last_at) || 0)
  }
}

/**
 * 预留一次请求的 token 与请求数。
 * 预留发生在真正调用上游之前，用来防止同一 Key 的并发请求同时穿透每日上限；
 * 请求失败时不退还 token 预留，宁可少用一点，也不让并发把余额跑空。
 */
export function 预留键用量(keyId: string, day: string, 预留tokens: number): 网关键用量 {
  const 当前 = 读取键用量(keyId, day)
  const 结果: 网关键用量 = {
    tokens: 当前.tokens + Math.max(0, Math.round(预留tokens)),
    requests: 当前.requests + 1,
    failed: 当前.failed,
    lastAt: Date.now()
  }
  获取数据库()
    .prepare(
      `INSERT INTO 网关用量表 (key_id, day, tokens, requests, failed, last_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(key_id, day) DO UPDATE SET
         tokens = excluded.tokens,
         requests = excluded.requests,
         failed = excluded.failed,
         last_at = excluded.last_at`
    )
    .run(keyId, day, 结果.tokens, 结果.requests, 结果.failed, 结果.lastAt)
  return 结果
}

/** 请求结束后用真实用量替换预留；失败时也不退还预留，避免并发再次穿透上限 */
export function 结算键用量(
  keyId: string,
  day: string,
  预留tokens: number,
  实际tokens: number,
  失败: boolean
): void {
  const 当前 = 读取键用量(keyId, day)
  const 最终 = Math.max(0, 当前.tokens - Math.max(0, Math.round(预留tokens)) + Math.max(0, Math.round(实际tokens)))
  获取数据库()
    .prepare(
      `UPDATE 网关用量表
       SET tokens = ?, failed = ?, last_at = ?
       WHERE key_id = ? AND day = ?`
    )
    .run(最终, 当前.failed + (失败 ? 1 : 0), Date.now(), keyId, day)
}

/** 仅增加失败次数，用于上游拒绝但未产生 token 的场景 */
export function 记录键失败(keyId: string, day: string): void {
  const 当前 = 读取键用量(keyId, day)
  获取数据库()
    .prepare('UPDATE 网关用量表 SET failed = ?, last_at = ? WHERE key_id = ? AND day = ?')
    .run(当前.failed + 1, Date.now(), keyId, day)
}
