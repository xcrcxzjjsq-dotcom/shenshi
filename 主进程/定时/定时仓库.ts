import crypto from 'node:crypto'
import { 取能力, 取能力模块 } from '../内核/能力'
import type { 定时任务, 定时能力, 定时重复, 定时运行状态, 定时运行记录 } from '../../共享/类型'
const 超进化租约 = 取能力模块<typeof import('../超进化/租约')>('超进化.租约', '定时')
const { 获取租约, 续租, 释放租约, 租约有效 } = 超进化租约
type 调度租约 = import('../超进化/租约').调度租约

// 数据库能力经内核派发，调用方 '定时'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '定时')

function 连接() {
  return 获取数据库()
}

/** 当前进程的运行归属；每个前后台进程各不相同，防止旧进程改写新一轮结果 */
const 本进程运行者 = `pid-${process.pid}-${crypto.randomUUID()}`
export const 定时租约续期间隔 = 15_000
export const 定时运行失效毫秒 = 2 * 60_000
const 本进程定时租约 = new Map<string, 调度租约>()

function 定时租约域(id: string): string {
  return `timed:${id}`
}

function 转重复(值: string): 定时重复 {
  return ['一次', '每天', '每周', '每月'].includes(值) ? (值 as 定时重复) : '每天'
}

function 转能力(值: string): 定时能力 {
  return ['对话', '只读', '标准', '高权限'].includes(值) ? (值 as 定时能力) : '只读'
}

function 转权限档(值: string): 定时任务['权限档'] {
  return 值 === '始终' || 值 === '按需' || 值 === '全部' || 值 === 'ROOT' ? 值 : ''
}

function 转状态(值: string): 定时运行状态 {
  return ['未运行', '运行中', '成功', '失败'].includes(值) ? (值 as 定时运行状态) : '未运行'
}

function 映射(行: Record<string, unknown>): 定时任务 {
  return {
    id: String(行.id || ''),
    标题: String(行.title || ''),
    提示词: String(行.prompt || ''),
    重复: 转重复(String(行.repeat_rule || '')),
    时间: String(行.time_text || '09:00'),
    星期: Math.max(1, Math.min(7, Number(行.weekday) || 1)),
    日期: Math.max(1, Math.min(31, Number(行.month_day) || 1)),
    一次时间: Number(行.once_at) || 0,
    能力: 转能力(String(行.capability || '')),
    权限档: 转权限档(String(行.ai_tier || '')),
    启用: Boolean(Number(行.enabled)),
    下次运行: Number(行.next_run) || 0,
    上次运行: Number(行.last_run) || 0,
    上次状态: 转状态(String(行.last_status || '')),
    上次结果: String(行.last_result || ''),
    会话id: String(行.conversation_id || ''),
    运行次数: Number(行.run_count) || 0,
    失败次数: Number(行.fail_count) || 0,
    创建时间: Number(行.created_at) || 0
  }
}

function 解析时间(文本: string): { 时: number; 分: number } {
  const 匹配 = /^(\d{1,2}):(\d{2})$/.exec(String(文本 || '').trim())
  if (!匹配) return { 时: 9, 分: 0 }
  return {
    时: Math.max(0, Math.min(23, Number(匹配[1]))),
    分: Math.max(0, Math.min(59, Number(匹配[2])))
  }
}

/** 下一次触发时间；返回 0 表示这个任务已经结束（一次性任务已过期或关闭） */
export function 计算下次运行(任务: 定时任务, 参照 = Date.now()): number {
  if (!任务.启用) return 0
  if (任务.重复 === '一次') return Math.max(0, 任务.一次时间)
  const { 时, 分 } = 解析时间(任务.时间)
  const 起点 = new Date(参照)
  const 候选当天 = (天偏移: number, 月偏移 = 0): Date =>
    new Date(起点.getFullYear(), 起点.getMonth() + 月偏移, 起点.getDate() + 天偏移, 时, 分, 0, 0)
  if (任务.重复 === '每天') {
    let 候选 = 候选当天(0)
    if (候选.getTime() <= 参照) 候选 = 候选当天(1)
    return 候选.getTime()
  }
  if (任务.重复 === '每周') {
    const 今天 = 起点.getDay() === 0 ? 7 : 起点.getDay()
    let 偏移 = (任务.星期 - 今天 + 7) % 7
    let 候选 = 候选当天(偏移)
    if (候选.getTime() <= 参照) 候选 = 候选当天(偏移 + 7)
    return 候选.getTime()
  }
  // 每月：短月没有目标日时压到当月最后一天；例如 31 日在 2 月按 28/29 日执行，不顺延到下月
  for (let 月偏移 = 0; 月偏移 < 14; 月偏移 += 1) {
    const 年 = 起点.getFullYear()
    const 月 = 起点.getMonth()
    const 当月天数 = new Date(年, 月 + 月偏移 + 1, 0).getDate()
    const 日 = Math.min(任务.日期, 当月天数)
    const 候选 = new Date(年, 月 + 月偏移, 日, 时, 分, 0, 0)
    if (候选.getTime() > 参照) return 候选.getTime()
  }
  return 0
}

export function 定时列表(): 定时任务[] {
  const 行 = 连接()
    .prepare('SELECT * FROM 定时任务表 ORDER BY enabled DESC, next_run ASC, created_at ASC')
    .all() as Array<Record<string, unknown>>
  return 行.map(映射)
}

export function 取定时任务(id: string): 定时任务 | null {
  const 行 = 连接().prepare('SELECT * FROM 定时任务表 WHERE id = ?').get(String(id || '')) as
    | Record<string, unknown>
    | undefined
  return 行 ? 映射(行) : null
}

export function 保存定时任务(输入: Partial<定时任务> & { id?: string }): 定时任务 {
  const 现有 = 输入.id ? 取定时任务(输入.id) : null
  const 现在 = Date.now()
  const 任务: 定时任务 = {
    id: 现有?.id || crypto.randomUUID(),
    标题: String(输入.标题 ?? 现有?.标题 ?? '').trim().slice(0, 80) || '未命名定时任务',
    提示词: String(输入.提示词 ?? 现有?.提示词 ?? '').trim().slice(0, 4000),
    重复: 转重复(String(输入.重复 ?? 现有?.重复 ?? '每天')),
    时间: String(输入.时间 ?? 现有?.时间 ?? '09:00').trim().slice(0, 5),
    星期: Math.max(1, Math.min(7, Number(输入.星期 ?? 现有?.星期 ?? 1))),
    日期: Math.max(1, Math.min(31, Number(输入.日期 ?? 现有?.日期 ?? 1))),
    一次时间: Number(输入.一次时间 ?? 现有?.一次时间 ?? 0) || 0,
    能力: 转能力(String(输入.能力 ?? 现有?.能力 ?? '只读')),
    权限档: 转权限档(String(输入.权限档 ?? 现有?.权限档 ?? '')),
    启用: Boolean(输入.启用 ?? 现有?.启用 ?? true),
    下次运行: 0,
    上次运行: Number(现有?.上次运行) || 0,
    上次状态: 转状态(String(现有?.上次状态 || '未运行')),
    上次结果: String(现有?.上次结果 || ''),
    会话id: String(现有?.会话id || ''),
    运行次数: Number(现有?.运行次数) || 0,
    失败次数: Number(现有?.失败次数) || 0,
    创建时间: Number(现有?.创建时间) || 现在
  }
  if (!任务.提示词) throw new Error('定时任务需要填写要执行的内容')
  if (任务.重复 === '一次') {
    if (任务.一次时间 <= 0) throw new Error('一次性任务需要选择执行时间')
  }
  if (任务.重复 === '一次' && 任务.启用 && 任务.一次时间 <= 现在) {
    throw new Error('一次性任务的执行时间必须晚于当前时间')
  }
  任务.下次运行 = 任务.启用 ? 计算下次运行(任务, 现在) : 0
  连接()
    .prepare(
      `INSERT INTO 定时任务表
       (id, title, prompt, repeat_rule, time_text, weekday, month_day, once_at, capability, ai_tier, enabled, next_run,
        last_run, last_status, last_result, conversation_id, run_count, fail_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title=excluded.title, prompt=excluded.prompt, repeat_rule=excluded.repeat_rule,
         time_text=excluded.time_text, weekday=excluded.weekday, month_day=excluded.month_day,
         once_at=excluded.once_at, capability=excluded.capability, ai_tier=excluded.ai_tier, enabled=excluded.enabled,
         next_run=excluded.next_run, last_run=excluded.last_run, last_status=excluded.last_status,
         last_result=excluded.last_result, conversation_id=excluded.conversation_id,
         run_count=excluded.run_count, fail_count=excluded.fail_count, created_at=excluded.created_at`
    )
    .run(
      任务.id,
      任务.标题,
      任务.提示词,
      任务.重复,
      任务.时间,
      任务.星期,
      任务.日期,
      任务.一次时间,
      任务.能力,
      任务.权限档 || '',
      任务.启用 ? 1 : 0,
      任务.下次运行,
      任务.上次运行,
      任务.上次状态,
      任务.上次结果.slice(0, 500),
      任务.会话id,
      任务.运行次数,
      任务.失败次数,
      任务.创建时间
    )
  return 取定时任务(任务.id) as 定时任务
}

export function 删除定时任务(id: string): void {
  连接().prepare('DELETE FROM 定时任务表 WHERE id = ?').run(String(id || ''))
}

/** 到点且未被活跃租约占用的任务 */
export function 取到期任务(参照 = Date.now()): 定时任务[] {
  const 行 = 连接()
    .prepare(
      `SELECT * FROM 定时任务表
       WHERE enabled = 1 AND next_run > 0 AND next_run <= ?
       ORDER BY next_run ASC`
    )
    .all(参照) as Array<Record<string, unknown>>
  return 行.map(映射).filter((任务) => !租约有效(定时租约域(任务.id)))
}

export function 标记运行中(id: string): void {
  const lease = 获取租约(定时租约域(id), 本进程运行者, 定时运行失效毫秒)
  本进程定时租约.set(id, lease)
  连接()
    .prepare("UPDATE 定时任务表 SET last_status = '运行中', last_result = '' WHERE id = ?")
    .run(id)
}

/** 原子抢占：前台调度与 Windows 后台进程可能同时醒来，只有一方能拿到执行权；租约过期可接管 */
export function 尝试标记运行中(id: string): boolean {
  const lease = (() => {
    try {
      return 获取租约(定时租约域(id), 本进程运行者, 定时运行失效毫秒)
    } catch {
      return null
    }
  })()
  if (!lease) return false
  const 结果 = 连接()
    .prepare("UPDATE 定时任务表 SET last_status = '运行中', last_result = '' WHERE id = ? AND last_status != '运行中'")
    .run(String(id || ''))
  if (结果.changes > 0) {
    本进程定时租约.set(id, lease)
    return true
  }
  // 上一轮显示“运行中”但租约已经过期：它已被本进程接管，允许覆盖状态。
  const 接管 = 连接()
    .prepare("UPDATE 定时任务表 SET last_status = '运行中', last_result = '' WHERE id = ? AND last_status = '运行中'")
    .run(String(id || ''))
  if (接管.changes > 0) {
    本进程定时租约.set(id, lease)
    return true
  }
  释放租约(lease)
  return false
}

/** 本轮执行期间续租；只有当前归属者能续，避免旧进程把新进程的租约写回 */
export function 续定时任务租约(id: string): boolean {
  const 当前 = 本进程定时租约.get(id)
  if (!当前) return false
  try {
    本进程定时租约.set(id, 续租(当前, 定时运行失效毫秒))
    return true
  } catch {
    return false
  }
}

export function 完成定时运行(
  id: string,
  结果: { ok: boolean; 说明: string; 会话id?: string; 手动?: boolean }
): 定时任务 | null {
  const 任务 = 取定时任务(id)
  if (!任务) return null
  const lease = 本进程定时租约.get(id)
  // 只有本轮租约持有者能写完成；旧进程被接管后，即使稍后跑完也不能覆盖新一轮结果
  if (!lease) return null
  const 现在 = Date.now()
  const 下次 = 结果.手动 ? 任务.下次运行 : 计算下次运行({ ...任务, 启用: 任务.重复 !== '一次' }, 现在)
  // 手动“立即运行”不消耗一次性任务的原定时间；自动执行完成后才关闭一次性任务
  const 仍启用 = 任务.启用 && (结果.手动 ? true : 任务.重复 !== '一次')
  const 状态: 定时运行状态 = 结果.ok ? '成功' : '失败'
  连接()
    .prepare(
      `UPDATE 定时任务表 SET
        last_run = ?, last_status = ?, last_result = ?, conversation_id = ?,
        run_count = run_count + 1, fail_count = fail_count + ?,
        enabled = ?, next_run = ?
       WHERE id = ? AND last_status = '运行中'`
    )
    .run(
      现在,
      状态,
      结果.说明.slice(0, 500),
      String(结果.会话id || 任务.会话id || ''),
      结果.ok ? 0 : 1,
      仍启用 ? 1 : 0,
      仍启用 ? 下次 : 0,
      id
    )
  释放租约(lease)
  本进程定时租约.delete(id)
  return 取定时任务(id)
}

/** 记录一次真实运行的详情；最多保留每条任务 100 条，避免长期写满本机库 */
export function 记录定时运行(
  任务id: string,
  结果: { 状态: '成功' | '失败'; 来源: '手动' | '自动'; 耗时毫秒: number; 摘要: string; 会话id?: string }
): 定时运行记录 {
  const 记录: 定时运行记录 = {
    id: crypto.randomUUID(),
    任务id: String(任务id || ''),
    时间: Date.now(),
    状态: 结果.状态,
    来源: 结果.来源,
    耗时毫秒: Math.max(0, Math.round(Number(结果.耗时毫秒) || 0)),
    摘要: String(结果.摘要 || '').slice(0, 500),
    会话id: String(结果.会话id || '')
  }
  连接()
    .prepare(
      `INSERT INTO 定时运行记录表 (id, task_id, run_at, status, source, duration_ms, summary, conversation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(记录.id, 记录.任务id, 记录.时间, 记录.状态, 记录.来源, 记录.耗时毫秒, 记录.摘要, 记录.会话id)
  连接()
    .prepare(
      `DELETE FROM 定时运行记录表
       WHERE task_id = ? AND id NOT IN (
         SELECT id FROM 定时运行记录表 WHERE task_id = ? ORDER BY run_at DESC LIMIT 100
       )`
    )
    .run(记录.任务id, 记录.任务id)
  return 记录
}

/** 读取某条定时任务的运行记录，最新的在前 */
export function 读取定时运行记录(任务id: string, 上限 = 20): 定时运行记录[] {
  const 限制 = Math.max(1, Math.min(100, Math.round(Number(上限) || 20)))
  const 行 = 连接()
    .prepare(
      `SELECT id, task_id, run_at, status, source, duration_ms, summary, conversation_id
       FROM 定时运行记录表 WHERE task_id = ? ORDER BY run_at DESC LIMIT ?`
    )
    .all(String(任务id || ''), 限制) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id || ''),
    任务id: String(项.task_id || ''),
    时间: Number(项.run_at) || 0,
    状态: 项.status === '成功' ? '成功' : '失败',
    来源: 项.source === '手动' ? '手动' : '自动',
    耗时毫秒: Number(项.duration_ms) || 0,
    摘要: String(项.summary || ''),
    会话id: String(项.conversation_id || '')
  }))
}

/** 应用异常退出后，把租约已失效的“运行中”任务标成失败，并算出下一次；避免一条任务永远不再跑 */
export function 收尾遗留定时任务(): number {
  const 行 = 连接()
    .prepare("SELECT id FROM 定时任务表 WHERE last_status = '运行中'")
    .all() as Array<{ id: string }>
  let 数量 = 0
  for (const 项 of 行) {
    if (租约有效(定时租约域(项.id))) continue
    const 任务 = 取定时任务(项.id)
    if (!任务) continue
    const 下次 = 计算下次运行({ ...任务, 启用: 任务.重复 !== '一次' }, Date.now())
    const 仍启用 = 任务.重复 !== '一次' && 任务.启用
    const 更新 = 连接()
      .prepare(
        `UPDATE 定时任务表 SET last_status = '失败', last_result = ?, enabled = ?, next_run = ?,
          fail_count = fail_count + 1
         WHERE id = ? AND last_status = '运行中'`
      )
      .run('上次执行被中断（应用退出或进程被结束）', 仍启用 ? 1 : 0, 仍启用 ? 下次 : 0, 任务.id)
    if (Number(更新.changes) > 0) 数量 += 1
  }
  return 数量
}
