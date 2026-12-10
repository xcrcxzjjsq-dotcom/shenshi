import { 取能力 } from '../内核/能力'
import { 本地日期 } from '../基础/本地日期'
import type { 用量汇总, 模型用量, 日用量, 用量记录, 用量概览, 额度状态 } from '../../共享/类型'

// 数据库能力经内核派发，调用方 '模型'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '模型')

export interface 用量写入 {
  createdAt?: number
  conversationId?: string
  /** 本轮任务运行 id；后台标题/摘要等非对话请求为空 */
  runId?: string
  model: string
  provider?: string
  promptTokens: number
  completionTokens: number
  totalTokens?: number
  durationMs: number
  retryCount?: number
  status?: string
  estimated?: boolean
  error?: string
}

function 数字(值: unknown): number {
  const n = Number(值)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function 今日起点(): number {
  const 日期 = new Date()
  日期.setHours(0, 0, 0, 0)
  return 日期.getTime()
}

function 本月起点(): number {
  const 日期 = new Date()
  日期.setDate(1)
  日期.setHours(0, 0, 0, 0)
  return 日期.getTime()
}

function 空汇总(): 用量汇总 {
  return { 请求: 0, 成功: 0, 失败: 0, 已停止: 0, 重试: 0, 输入tokens: 0, 输出tokens: 0, 总tokens: 0, 估算请求: 0 }
}

function 汇总(起点: number): 用量汇总 {
  const 行 = 获取数据库()
    .prepare(
      `SELECT
         COUNT(*) AS 请求,
         SUM(CASE WHEN status = '成功' THEN 1 ELSE 0 END) AS 成功,
         SUM(CASE WHEN status = '失败' THEN 1 ELSE 0 END) AS 失败,
         SUM(CASE WHEN status = '已停止' THEN 1 ELSE 0 END) AS 已停止,
         SUM(retry_count) AS 重试,
         SUM(prompt_tokens) AS 输入tokens,
         SUM(completion_tokens) AS 输出tokens,
         SUM(total_tokens) AS 总tokens,
         SUM(estimated) AS 估算请求
       FROM 模型用量表 WHERE created_at >= ?`
    )
    .get(起点) as Record<string, unknown> | undefined
  if (!行) return 空汇总()
  return {
    请求: 数字(行.请求),
    成功: 数字(行.成功),
    失败: 数字(行.失败),
    已停止: 数字(行.已停止),
    重试: 数字(行.重试),
    输入tokens: 数字(行.输入tokens),
    输出tokens: 数字(行.输出tokens),
    总tokens: 数字(行.总tokens),
    估算请求: 数字(行.估算请求)
  }
}

function 百分比(已用: number, 额度: number): number | null {
  if (!额度 || 额度 <= 0) return null
  return Math.min(999, Math.round((已用 / 额度) * 1000) / 10)
}

/** 把服务商地址收敛成主机名，避免把完整 URL（可能带查询参数）写进统计表 */
export function 接口名(baseUrl: string): string {
  const 原文 = String(baseUrl || '').trim()
  if (!原文) return ''
  try {
    return new URL(原文).host
  } catch {
    return 原文.slice(0, 120)
  }
}

/** 记录一次模型请求。统计写入失败不能影响聊天主流程。 */
export function 记录模型用量(记录: 用量写入): void {
  try {
    const 时间 = 记录.createdAt ?? Date.now()
    const 输入 = 数字(记录.promptTokens)
    const 输出 = 数字(记录.completionTokens)
    const 总 = 数字(记录.totalTokens) || 输入 + 输出
    获取数据库()
      .prepare(
        `INSERT INTO 模型用量表
          (created_at, day, conversation_id, run_id, model, provider, prompt_tokens, completion_tokens,
           total_tokens, duration_ms, retry_count, status, estimated, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        时间,
        本地日期(new Date(时间)),
        String(记录.conversationId || '').slice(0, 120),
        String(记录.runId || '').slice(0, 120),
        String(记录.model || '未命名模型').slice(0, 200),
        String(记录.provider || '').slice(0, 200),
        输入,
        输出,
        总,
        数字(记录.durationMs),
        数字(记录.retryCount),
        ['成功', '失败', '已停止'].includes(String(记录.status)) ? String(记录.status) : '成功',
        记录.estimated === false ? 0 : 1,
        String(记录.error || '').slice(0, 400)
      )
  } catch {
    // 统计失败不影响对话
  }
}

function 按模型(): 模型用量[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT model, provider,
         COUNT(*) AS 请求,
         SUM(CASE WHEN status = '成功' THEN 1 ELSE 0 END) AS 成功,
         SUM(CASE WHEN status = '失败' THEN 1 ELSE 0 END) AS 失败,
         SUM(CASE WHEN status = '已停止' THEN 1 ELSE 0 END) AS 已停止,
         SUM(retry_count) AS 重试,
         SUM(prompt_tokens) AS 输入tokens,
         SUM(completion_tokens) AS 输出tokens,
         SUM(total_tokens) AS 总tokens,
         SUM(estimated) AS 估算请求,
         MAX(created_at) AS 最后使用
       FROM 模型用量表 GROUP BY model, provider ORDER BY 总tokens DESC, 请求 DESC LIMIT 30`
    )
    .all() as Array<Record<string, unknown>>
  return 行.map((项) => ({
    模型: String(项.model || '未命名模型'),
    接口: String(项.provider || ''),
    请求: 数字(项.请求),
    成功: 数字(项.成功),
    失败: 数字(项.失败),
    已停止: 数字(项.已停止),
    重试: 数字(项.重试),
    输入tokens: 数字(项.输入tokens),
    输出tokens: 数字(项.输出tokens),
    总tokens: 数字(项.总tokens),
    估算请求: 数字(项.估算请求),
    最后使用: 数字(项.最后使用)
  }))
}

function 近7天(): 日用量[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT day,
         COUNT(*) AS 请求,
         SUM(CASE WHEN status = '成功' THEN 1 ELSE 0 END) AS 成功,
         SUM(CASE WHEN status = '失败' THEN 1 ELSE 0 END) AS 失败,
         SUM(CASE WHEN status = '已停止' THEN 1 ELSE 0 END) AS 已停止,
         SUM(retry_count) AS 重试,
         SUM(prompt_tokens) AS 输入tokens,
         SUM(completion_tokens) AS 输出tokens,
         SUM(total_tokens) AS 总tokens,
         SUM(estimated) AS 估算请求
       FROM 模型用量表 WHERE created_at >= ? GROUP BY day ORDER BY day ASC`
    )
    .all(今日起点() - 6 * 86400000) as Array<Record<string, unknown>>
  const 表 = new Map(行.map((项) => [String(项.day), 项]))
  const 结果: 日用量[] = []
  for (let 偏移 = 6; 偏移 >= 0; 偏移 -= 1) {
    const 日期 = new Date()
    日期.setDate(日期.getDate() - 偏移)
    const 键 = 本地日期(日期)
    const 项 = 表.get(键)
    结果.push({
      日期: 键,
      请求: 数字(项?.请求),
      成功: 数字(项?.成功),
      失败: 数字(项?.失败),
      已停止: 数字(项?.已停止),
      重试: 数字(项?.重试),
      输入tokens: 数字(项?.输入tokens),
      输出tokens: 数字(项?.输出tokens),
      总tokens: 数字(项?.总tokens),
      估算请求: 数字(项?.估算请求)
    })
  }
  return 结果
}

function 最近记录(): 用量记录[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, created_at, model, provider, conversation_id, prompt_tokens, completion_tokens,
         total_tokens, duration_ms, retry_count, status, estimated, error
       FROM 模型用量表 ORDER BY created_at DESC LIMIT 20`
    )
    .all() as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: 数字(项.id),
    时间: 数字(项.created_at),
    模型: String(项.model || ''),
    接口: String(项.provider || ''),
    会话id: String(项.conversation_id || ''),
    输入tokens: 数字(项.prompt_tokens),
    输出tokens: 数字(项.completion_tokens),
    总tokens: 数字(项.total_tokens),
    耗时ms: 数字(项.duration_ms),
    重试: 数字(项.retry_count),
    状态: String(项.status || '成功'),
    估算: 数字(项.estimated) === 1,
    错误: String(项.error || '')
  }))
}

/** 当前模型的今日实时统计；用量页会自动轮询它，不需要手动刷新 */
function 当前模型实时(模型: string): 用量概览['当前模型实时'] {
  const 名称 = String(模型 || '').trim()
  if (!名称) return null
  const 行 = 获取数据库()
    .prepare(
      `SELECT
         SUM(prompt_tokens) AS 输入,
         SUM(completion_tokens) AS 输出,
         SUM(total_tokens) AS 总量,
         COUNT(*) AS 请求,
         MAX(created_at) AS 最后使用
       FROM 模型用量表 WHERE day = ? AND model = ?`
    )
    .get(本地日期(), 名称) as Record<string, unknown> | undefined
  return {
    模型: 名称,
    今日输入tokens: 数字(行?.输入),
    今日输出tokens: 数字(行?.输出),
    今日总tokens: 数字(行?.总量),
    今日请求: 数字(行?.请求),
    最后使用: 数字(行?.最后使用)
  }
}

/** 读取本机用量概览；额度是用户设置的本机阈值，不是服务商余额。 */
export function 读取用量概览(
  额度设置: {
    每日token额度: number
    每月token额度: number
    每日请求额度: number
    额度提醒阈值: number
  },
  当前模型 = ''
): 用量概览 {
  const 今日 = 汇总(今日起点())
  const 本月 = 汇总(本月起点())
  const 累计 = 汇总(0)
  const 额度: 额度状态 = {
    每日token额度: 数字(额度设置.每日token额度),
    每月token额度: 数字(额度设置.每月token额度),
    每日请求额度: 数字(额度设置.每日请求额度),
    提醒阈值: 数字(额度设置.额度提醒阈值) || 80,
    今日token百分比: 百分比(今日.总tokens, 数字(额度设置.每日token额度)),
    本月token百分比: 百分比(本月.总tokens, 数字(额度设置.每月token额度)),
    今日请求百分比: 百分比(今日.请求, 数字(额度设置.每日请求额度))
  }
  return {
    今日,
    本月,
    累计,
    按模型: 按模型(),
    近7天: 近7天(),
    最近: 最近记录(),
    额度,
    当前模型实时: 当前模型实时(当前模型)
  }
}
