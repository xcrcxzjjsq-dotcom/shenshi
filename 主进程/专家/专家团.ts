import { 广播全部, 频道 } from '../基础/事件总线'

import { 列出专家个性 } from './专家个性库'
import { 追加专家团运行记录 } from './专家团运行库'
import { 读取团队累计, 追加累计用量 } from './专家团用量库'
import { 取专家工具名 } from '../工具/注册'
import type { 专家个性信息, 专家团信息, 专家团成员记录, 专家团运行记录 } from '../../共享/类型'
import { 从消息取工具调用 } from '../智能体/Agent运行'

import { 取能力模块, 取能力对象 } from '../内核/能力'
import type { AgentRun, AgentRunToolCall } from '../../共享/多智能体'
const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '专家')
const 子智能体 = 取能力模块<typeof import('../智能体/子智能体')>('智能体.子智能体', '专家')
const Agent运行 = 取能力对象<ReturnType<typeof import('../智能体/Agent运行').取接口>>('智能体.Agent运行', '专家')
const { 创建影子会话, 销毁影子会话 } = 子智能体
const { 最近消息 } = 消息仓库

export interface 专家团预审结果 {
  段: string
  团队: 专家团信息
  成员数: number
  失败数: number
}

interface 单专家结果 {
  id: string
  名称: string
  角色: '成员' | '替补' | '团长'
  ok: boolean
  摘要: string
  耗时ms: number
  工具数?: number
  工具列表?: string[]
  工具调用?: AgentRunToolCall[]
  tokens?: number
  token预算?: number
  错误?: string
}

interface 团队用量账 {
  token上限: number
  /** 历史轮次已经消耗的 token；本轮预算按 上限 - 历史已用 继续扣 */
  历史已用: number
  已用: number
  估算: boolean
  超限: boolean
  停止者们: Set<() => void>
}

interface 单人用量账 {
  token上限: number
  历史已用: number
  已用: number
  估算: boolean
  超限: boolean
  停止者们: Set<() => void>
}

function 创建团队用量(token上限: number, 历史已用 = 0): 团队用量账 {
  return { token上限, 历史已用: Math.max(0, 历史已用), 已用: 0, 估算: false, 超限: false, 停止者们: new Set() }
}

function 创建单人用量(token上限: number, 历史已用 = 0): 单人用量账 {
  return { token上限, 历史已用: Math.max(0, 历史已用), 已用: 0, 估算: false, 超限: false, 停止者们: new Set() }
}

/** 预算一旦到线就停掉所有正在跑的专家；同一时刻只触发一次 */
function 触发Token超限(账: 团队用量账): void {
  if (账.超限) return
  账.超限 = true
  const 停止们 = [...账.停止者们]
  账.停止者们.clear()
  for (const 停 of 停止们) {
    try {
      停()
    } catch {
      // 单个中止失败不能拖住其他专家
    }
  }
}

/** 返回注销函数；注册时若已经超限，立即中止当前专家 */
function 挂Token停止(账: 团队用量账, 停: () => void): () => void {
  if (账.超限) {
    停()
    return () => undefined
  }
  账.停止者们.add(停)
  return () => {
    账.停止者们.delete(停)
  }
}

/** 只累加正向增量，重试回退造成的用量回撤不回冲团队已用量 */
function 记团队用量(账: 团队用量账, 增量: number, 估算: boolean): void {
  if (增量 > 0) 账.已用 += 增量
  if (估算) 账.估算 = true
  if (账.token上限 > 0 && 账.历史已用 + 账.已用 >= 账.token上限) 触发Token超限(账)
}

function Token已耗尽(账: 团队用量账): boolean {
  return 账.超限 || (账.token上限 > 0 && 账.历史已用 + 账.已用 >= 账.token上限)
}

/** 单人预算到线只中止这一位专家，不影响同团其他成员 */
function 触发单人Token超限(账: 单人用量账): void {
  if (账.超限) return
  账.超限 = true
  const 停止们 = [...账.停止者们]
  账.停止者们.clear()
  for (const 停 of 停止们) {
    try {
      停()
    } catch {
      // 单个中止失败不能拖住其他专家
    }
  }
}

function 挂单人Token停止(账: 单人用量账, 停: () => void): () => void {
  if (账.超限) {
    停()
    return () => undefined
  }
  账.停止者们.add(停)
  return () => {
    账.停止者们.delete(停)
  }
}

function 记单人用量(账: 单人用量账, 增量: number, 估算: boolean): void {
  if (增量 > 0) 账.已用 += 增量
  if (估算) 账.估算 = true
  if (账.token上限 > 0 && 账.历史已用 + 账.已用 >= 账.token上限) 触发单人Token超限(账)
}

function 单人Token已耗尽(账: 单人用量账): boolean {
  return 账.超限 || (账.token上限 > 0 && 账.历史已用 + 账.已用 >= 账.token上限)
}

function 专家提示(专家: 专家个性信息): string {
  const 正文 = String(专家.提示词 || '').trim() || String(专家.描述 || '').trim()
  return 正文 || `你是「${专家.名称}」，请从你的专业角度给出可执行意见。`
}

function 转成记录(项: 单专家结果): 专家团成员记录 {
  return {
    专家id: 项.id,
    名称: 项.名称,
    角色: 项.角色,
    成功: 项.ok,
    摘要: 项.摘要,
    耗时ms: 项.耗时ms,
    工具数: 项.工具数 ?? 0,
    工具列表: 项.工具列表 ?? [],
    tokens: 项.tokens ?? 0,
    ...(项.token预算 ? { token预算: 项.token预算 } : {}),
    错误: 项.错误
  }
}

function 预算耗尽结果(
  专家: 专家个性信息,
  角色: '成员' | '替补' | '团长',
  原因: '时长' | 'token' = '时长'
): 单专家结果 {
  const 说明 = 原因 === 'token' ? '团队 token 预算已耗尽' : '团队总时长预算已耗尽'
  return {
    id: 专家.id,
    名称: 专家.名称,
    角色,
    ok: false,
    摘要: 原因 === 'token' ? `${说明}，未启动` : `${说明}，未在截止前启动`,
    耗时ms: 0,
    工具数: 0,
    tokens: 0,
    错误: 说明
  }
}

/** 单人额度在本次启动前已经到线；只跳过这一位，团队与其他人继续 */
function 单人预算耗尽结果(
  专家: 专家个性信息,
  角色: '成员' | '替补' | '团长',
  账: 单人用量账
): 单专家结果 {
  return {
    id: 专家.id,
    名称: 专家.名称,
    角色,
    ok: false,
    摘要: '个人 token 预算已耗尽，未启动',
    耗时ms: 0,
    工具数: 0,
    tokens: 账.已用,
    ...(账.token上限 > 0 ? { token预算: 账.token上限 } : {}),
    错误: '个人 token 预算耗尽'
  }
}

/** 团队总开关关闭时谁都没有工具；未配置名单视为全员，空名单视为全无 */
function 可查证(团队: 专家团信息, 专家id: string): boolean {
  if (!团队.允许只读工具) return false
  const 名单 = 团队.工具成员ids
  return !名单 || 名单.includes(专家id)
}

/**
 * 该专家本轮实际能用的工具名。
 * 逐成员分配优先；显式空数组表示这位专家没有工具。
 * 有分配表但这位专家没有条目时，回退到团队级白名单，避免新增成员默认失去全部工具。
 */
function 可工具名单(团队: 专家团信息, 专家id: string): string[] {
  if (!团队.允许只读工具) return []
  const 全部 = 取专家工具名(团队.允许只读工具, Boolean(团队.允许写入工具), Boolean(团队.允许MCP工具))
  const 分配 = 团队.工具分配
  if (分配) {
    const 名单 = 分配[专家id]
    if (Array.isArray(名单)) return 名单.filter((名称) => 全部.includes(名称))
    if (!可查证(团队, 专家id)) return []
    const 基线 = 团队.允许工具ids
    return 基线 ? 基线.filter((名称) => 全部.includes(名称)) : 全部
  }
  if (!可查证(团队, 专家id)) return []
  const 名单 = 团队.允许工具ids
  if (!名单) return 全部
  return 名单.filter((名称) => 全部.includes(名称))
}

function 工具范围文本(团队: 专家团信息, 专家们: Map<string, 专家个性信息>): string {
  if (!团队.允许只读工具) return '不调用'
  if (团队.工具分配) {
    const 团队ids = [团队.团长id, ...团队.成员ids, ...(团队.替补ids ?? [])].filter(Boolean)
    const 有工具 = 团队ids.filter((id) => 可工具名单(团队, id).length > 0).length
    return `逐成员 ${有工具}/${团队ids.length} 位`
  }
  const 数量 = 团队.允许工具ids ? 团队.允许工具ids.length : 取专家工具名(团队.允许只读工具, Boolean(团队.允许写入工具), Boolean(团队.允许MCP工具)).length
  const 成员 = !团队.工具成员ids
    ? '全部'
    : 团队.工具成员ids.length === 0
      ? '未指定成员'
      : 团队.工具成员ids.map((id) => 专家们.get(id)?.名称 || id).join('、')
  const 类别 = ['只读', 团队.允许写入工具 ? '写入' : '', 团队.允许MCP工具 ? 'MCP' : ''].filter(Boolean).join('+')
  return `${类别} ${数量} 项（${成员}）`
}

async function 问一位(
  专家: 专家个性信息,
  任务: string,
  前序: string,
  信号: AbortSignal | undefined,
  超时秒: number,
  角色: '成员' | '替补' | '团长',
  预算截止: number,
  工具白名单: string[],
  团队用量: 团队用量账,
  单人用量: 单人用量账
): Promise<单专家结果> {
  const 开始 = Date.now()
  const 剩余ms = 预算截止 - 开始
  if (Token已耗尽(团队用量)) {
    return 预算耗尽结果(专家, 角色, 'token')
  }
  if (单人Token已耗尽(单人用量)) {
    return 单人预算耗尽结果(专家, 角色, 单人用量)
  }
  if (剩余ms <= 0) {
    return {
      id: 专家.id,
      名称: 专家.名称,
      角色,
      ok: false,
      摘要: '团队预算已耗尽，未启动本轮',
      耗时ms: 0,
      工具数: 0,
      tokens: 0,
      错误: '团队预算已耗尽'
    }
  }
  const 允许工具 = 工具白名单.length > 0
  const 会话 = 创建影子会话(`专家团:${专家.名称}`.slice(0, 60))
  const 工具说明 = 允许工具
    ? `本轮只能调用这些工具：${工具白名单.join('、')}；工具没做过的写入、发送或修改，不能在回答里声称做过。写入前先确认路径与内容，失败要如实说明。`
    : '本轮只给专业意见，不执行工具、不改文件、不编造事实。'
  const 提示 = [
    `你是专家团${角色 === '团长' ? '团长' : '成员'}「${专家.名称}」。${工具说明}`,
    `你的专长设定：\n${专家提示(专家)}`,
    `用户这件事：\n${任务}`,
    前序 ? `前面成员已经给出的意见（可以参考、指出分歧，不要重复复述）：\n${前序}` : '',
    '请用不超过 300 字给出：1）你的判断；2）依据或风险；3）建议下一步。'
  ]
    .filter(Boolean)
    .join('\n\n')

  const 本地 = new AbortController()
  let 超时 = false
  let 预算耗尽 = false
  let token耗尽 = false
  let 单人token耗尽 = false
  let 有精确用量 = false
  let 已报token = 0
  const 注销Token停止 = 挂Token停止(团队用量, () => {
    token耗尽 = true
    本地.abort()
  })
  const 注销单人停止 = 挂单人Token停止(单人用量, () => {
    单人token耗尽 = true
    本地.abort()
  })
  const 本地上限ms = Math.min(Math.max(10, 超时秒) * 1000, 剩余ms)
  const 跟随停止 = () => 本地.abort()
  if (信号?.aborted) 本地.abort()
  else 信号?.addEventListener('abort', 跟随停止, { once: true })
  const 计时 = setTimeout(() => {
    超时 = true
    预算耗尽 = 剩余ms < Math.max(10, 超时秒) * 1000
    本地.abort()
  }, 本地上限ms)

  try {
    const { 运行对话 } = await import('../模型/代理循环')
    let 错误信息 = ''
    await 运行对话(
      { conversationId: 会话.id, text: 提示, attachments: [] },
      {
        执行模式: 允许工具 ? '自动' : '问答',
        外部信号: 本地.signal,
        工具白名单: 工具白名单,
        用量回调: (用量) => {
          const 总 = Math.max(0, Math.round(Number(用量.总tokens) || 0))
          if (总 > 0) {
            有精确用量 = true
            // 回调携带的是累计总量，必须换算成增量再记账，否则重试/多次回调会重复计数
            const 增量 = 总 - 已报token
            if (增量 > 0) {
              已报token = 总
              记团队用量(团队用量, 增量, false)
              记单人用量(单人用量, 增量, false)
            }
          }
        },
        最终用量回调: (用量) => {
          if (有精确用量) return
          const 总 = Math.max(0, Math.round(Number(用量.总tokens) || 0))
          if (总 > 已报token) {
            const 增量 = 总 - 已报token
            已报token = 总
            记团队用量(团队用量, 增量, true)
            记单人用量(单人用量, 增量, true)
          }
        },
        错误回调: (信息: string) => {
          错误信息 = 信息
        }
      }
    )
    const 最近 = 最近消息(会话.id, 30)
    const 工具消息 = 最近.filter((项) => 项.role === 'tool')
    const 工具数 = 工具消息.length
    const 工具被拒 = 工具消息.some((项) => String(项.content || '').trim().startsWith('⛔'))
    const 工具列表 = [
      ...new Set(
        工具消息
          .map((项) => 项.toolName)
          .filter((名称): 名称 is string => Boolean(名称))
      )
    ]
    const 工具调用 = 从消息取工具调用(最近)
    const 答复 = 最近
      .filter((项) => 项.role === 'assistant' && String(项.content || '').trim())
      .pop()
    const 摘要 = String(答复?.content || '').replace(/\s+/g, ' ').trim().slice(0, 600)
    const 是错误正文 = 摘要.includes('本轮生成失败') || 摘要.includes('本轮不标记成功')
    if (摘要 && !错误信息 && !是错误正文 && !超时 && !token耗尽 && !单人token耗尽 && !信号?.aborted && !工具被拒) {
      return { id: 专家.id, 名称: 专家.名称, 角色, ok: true, 摘要, 耗时ms: Date.now() - 开始, 工具数, 工具列表, 工具调用, tokens: 已报token, ...(单人用量.token上限 > 0 ? { token预算: 单人用量.token上限 } : {}) }
    }
    const 原因 = token耗尽
      ? '团队 token 预算耗尽'
      : 单人token耗尽
        ? '个人 token 预算耗尽'
        : 超时
          ? 预算耗尽
            ? '团队总时长预算耗尽'
            : `超时（${超时秒}s）`
          : 工具被拒
            ? '工具调用未获授权或已失败'
            : 错误信息 || (信号?.aborted ? '已停止' : 摘要 ? '模型返回失败正文' : '没有给出意见')
    return {
      id: 专家.id,
      名称: 专家.名称,
      角色,
      ok: false,
      摘要: 原因,
      耗时ms: Date.now() - 开始,
      工具数,
      工具列表,
      工具调用,
      tokens: 已报token,
      ...(单人用量.token上限 > 0 ? { token预算: 单人用量.token上限 } : {}),
      错误: 原因
    }
  } catch (错误) {
    const 原因 = token耗尽
      ? '团队 token 预算耗尽'
      : 单人token耗尽
        ? '个人 token 预算耗尽'
        : 超时
          ? 预算耗尽
            ? '团队总时长预算耗尽'
            : `超时（${超时秒}s）`
          : 信号?.aborted
            ? '已停止'
            : `执行失败：${错误 instanceof Error ? 错误.message : String(错误)}`
    return {
      id: 专家.id,
      名称: 专家.名称,
      角色,
      ok: false,
      摘要: 原因,
      耗时ms: Date.now() - 开始,
      工具数: 0,
      tokens: 已报token,
      ...(单人用量.token上限 > 0 ? { token预算: 单人用量.token上限 } : {}),
      错误: 原因
    }
  } finally {
    clearTimeout(计时)
    注销Token停止()
    注销单人停止()
    信号?.removeEventListener('abort', 跟随停止)
    销毁影子会话(会话.id)
  }
}

/**
 * 先问主成员；失败后按团队配置依次尝试未用过的替补。
 * 返回主成员与实际用到的替补记录，主成员失败记录仍保留，避免把失败粉饰成成功。
 */
async function 问一位带替补(
  专家: 专家个性信息,
  任务: string,
  前序: string,
  信号: AbortSignal | undefined,
  超时秒: number,
  替补池: 专家个性信息[],
  已用替补: Set<string>,
  完成一位?: (项: 单专家结果) => void,
  预算截止 = Date.now() + 180000,
  可工具: (专家id: string) => string[] = () => [],
  团队用量: 团队用量账 = 创建团队用量(0),
  取单人用量: (专家id: string) => 单人用量账 = () => 创建单人用量(0)
): Promise<单专家结果[]> {
  const 主 = await 问一位(专家, 任务, 前序, 信号, 超时秒, '成员', 预算截止, 可工具(专家.id), 团队用量, 取单人用量(专家.id))
  完成一位?.(主)
  const 结果 = [主]
  if (主.ok) return 结果
  for (const 替补 of 替补池) {
    if (信号?.aborted) break
    if (已用替补.has(替补.id)) continue
    if (Token已耗尽(团队用量)) break
    if (Date.now() >= 预算截止) break
    已用替补.add(替补.id)
    const 备用 = await 问一位(替补, 任务, 前序, 信号, 超时秒, '替补', 预算截止, 可工具(替补.id), 团队用量, 取单人用量(替补.id))
    完成一位?.(备用)
    结果.push(备用)
    if (备用.ok) break
  }
  return 结果
}

/** 并行时最多同时问 3 位，避免一次打满模型并发 */
async function 并行问(
  专家们: 专家个性信息[],
  任务: string,
  信号: AbortSignal | undefined,
  超时秒: number,
  替补池: 专家个性信息[],
  已用替补: Set<string>,
  完成一位: (项: 单专家结果) => void,
  预算截止: number,
  可工具: (专家id: string) => string[],
  团队用量: 团队用量账,
  取单人用量: (专家id: string) => 单人用量账
): Promise<单专家结果[]> {
  const 席位 = new Map<string, 单专家结果[]>()
  let 下一位 = 0
  const 工人 = async () => {
    while (下一位 < 专家们.length) {
      if (信号?.aborted) return
      if (Token已耗尽(团队用量)) {
        const 当前 = 专家们[下一位]
        下一位 += 1
        const 跳过 = 预算耗尽结果(当前, '成员', 'token')
        完成一位(跳过)
        席位.set(当前.id, [跳过])
        continue
      }
      if (Date.now() >= 预算截止) {
        const 当前 = 专家们[下一位]
        下一位 += 1
        const 跳过 = 预算耗尽结果(当前, '成员')
        完成一位(跳过)
        席位.set(当前.id, [跳过])
        continue
      }
      const 当前 = 专家们[下一位]
      下一位 += 1
      const 单项 = await 问一位带替补(当前, 任务, '', 信号, 超时秒, 替补池, 已用替补, 完成一位, 预算截止, 可工具, 团队用量, 取单人用量)
      席位.set(当前.id, 单项)
    }
  }
  await Promise.all([工人(), 工人(), 工人()])
  return 专家们.flatMap((专家) => 席位.get(专家.id) ?? [])
}

/**
 * 在正文生成前先跑一轮专家团：
 * 成员按串行/并行给意见；成员失败按配置用替补顶上；团长最后汇总。
 * 本轮结果同时落一条运行记录，供设置页回看。
 */
export async function 运行专家团(
  conversationId: string,
  团队: 专家团信息,
  任务: string,
  信号?: AbortSignal,
  父runId?: string
): Promise<专家团预审结果> {
  // 停用的客卿不再参与客卿团：否则「停用」只影响系统提示注入，却仍会在团里发言
  const 全部专家 = 列出专家个性().filter((项) => 项.类型 === '专家' && 项.启用)
  const 按id = new Map(全部专家.map((项) => [项.id, 项]))
  const 团长 = 团队.团长id ? 按id.get(团队.团长id) : undefined
  const 成员 = 团队.成员ids
    .filter((id) => id !== 团队.团长id)
    .map((id) => 按id.get(id))
    .filter((项): 项 is 专家个性信息 => Boolean(项))
  const 替补池 = (团队.替补ids ?? [])
    .filter((id) => id !== 团队.团长id && !团队.成员ids.includes(id))
    .map((id) => 按id.get(id))
    .filter((项): 项 is 专家个性信息 => Boolean(项))
  const 超时秒 = Math.max(10, Math.min(120, Number(团队.成员超时秒) || 45))
  const 团队预算秒 = Math.max(30, Math.min(600, Number(团队.团队预算秒) || 180))
  const token预算 = Math.max(0, Math.min(2_000_000, Math.round(Number(团队.团队Token预算) || 0)))
  const 累计用量 = 读取团队累计(团队.id)
  const 团队用量 = 创建团队用量(token预算, 累计用量.token用量)
  const 成员Token预算: Record<string, number> = {}
  for (const [id, 值] of Object.entries(团队.成员Token预算 ?? {})) {
    const 数 = Math.round(Number(值) || 0)
    if (数 > 0) 成员Token预算[id] = Math.min(2_000_000, 数)
  }
  const 单人账 = new Map<string, 单人用量账>()
  const 取单人用量 = (专家id: string): 单人用量账 => {
    const 已有 = 单人账.get(专家id)
    if (已有) return 已有
    const 新 = 创建单人用量(成员Token预算[专家id] ?? 0, 累计用量.成员[专家id] ?? 0)
    单人账.set(专家id, 新)
    return 新
  }
  const 单人预算数 = Object.keys(成员Token预算).length
  const 允许工具 = Boolean(团队.允许只读工具)
  const 可工具 = (专家id: string) => 可工具名单(团队, 专家id)
  const 工具范围 = 工具范围文本(团队, 按id)
  const 失败提示: string[] = []
  if (团队.团长id && !团长) 失败提示.push(`团长 ${团队.团长id} 已不存在或已停用，本轮由主 Agent 汇总`)
  const 缺席成员 = 团队.成员ids.filter((id) => id !== 团队.团长id && !按id.get(id))
  if (缺席成员.length) 失败提示.push(`${缺席成员.length} 位成员已删除或停用，本轮跳过：${缺席成员.join('、')}`)
  if (成员.length === 0 && !团长) throw new Error('专家团没有可用成员；请先在设置 → 能力中心重新配置')

  const 开始时间 = Date.now()
  const 团队控制 = new AbortController()
  const 跟随外部停止 = () => 团队控制.abort()
  if (信号?.aborted) 团队控制.abort()
  else 信号?.addEventListener('abort', 跟随外部停止, { once: true })
  const 运行信号 = 团队控制.signal
  const 团队运行id = `team:${开始时间.toString(36)}:${团队.id}`
  const 预算截止 = 开始时间 + 团队预算秒 * 1000
  const 参与者: 专家团成员记录[] = []
  let 记录状态: 专家团运行记录['状态'] = '完成'
  let 结束说明 = ''
  const 已用替补 = new Set<string>()
  const 已登记成员 = new Set<string>()

  const 记运行 = (值: AgentRun & { 停止?: () => void }): void => {
    try {
      Agent运行.登记(值)
    } catch {
      // 运行快照是观测面，登记失败不能阻断专家团本身
    }
  }
  const 改运行 = (id: string, 部分: Parameters<typeof Agent运行.更新>[1]): void => {
    try {
      Agent运行.更新(id, 部分)
    } catch {
      // 同上：界面看不到变化也不应影响本轮意见
    }
  }
  const 成员运行id = (专家id: string, 角色: string) => `${团队运行id}:${专家id}:${角色}`
  const 登记成员 = (专家: { id: string; 名称: string }, 角色: '成员' | '替补' | '团长'): string => {
    const id = 成员运行id(专家.id, 角色)
    if (已登记成员.has(id)) return id
    已登记成员.add(id)
    记运行({
      id,
      parentId: 团队运行id,
      会话id: conversationId,
      kind: 'expert',
      title: 专家.名称,
      goal: 任务,
      status: 'pending',
      model: '',
      tools: 可工具(专家.id),
      tokens: null,
      currentStep: '等待提问',
      progress: 0,
      artifacts: [],
      contextReceipts: [],
      canStop: false,
      startedAt: 开始时间,
      note: 角色
    })
    return id
  }

  const 根工具 = [...new Set([...(团长 ? [团长] : []), ...成员].flatMap((专家) => 可工具(专家.id)))]
  记运行({
    id: 团队运行id,
    parentId: 父runId?.trim() || null,
    会话id: conversationId,
    kind: 'team',
    title: `专家团 · ${团队.名称}`,
    goal: 任务,
    status: 'running',
    model: '',
    tools: 根工具,
    tokens: null,
    currentStep: '准备成员',
    progress: 0,
    artifacts: [],
    contextReceipts: [],
    concurrencyLimit: 3,
    canStop: true,
    startedAt: 开始时间,
    停止: () => 团队控制.abort(),
    note: `${团队.编排}${团长 ? ` · 团长 ${团长.名称}` : ' · 无团长'}`
  })
  if (团长) 登记成员(团长, '团长')
  for (const 专家 of 成员) 登记成员(专家, '成员')

  const 团队工具调用: AgentRunToolCall[] = []

  const 推一位 = (项: 单专家结果, 团队名: string) => {
    参与者.push(转成记录(项))
    if (项.工具调用?.length) 团队工具调用.push(...项.工具调用)
    const 子id = 登记成员(
      { id: 项.id, 名称: 项.名称 },
      项.角色 === '团长' ? '团长' : 项.角色 === '替补' ? '替补' : '成员'
    )
    const 用量 = Number(项.tokens) > 0
      ? { input: 0, output: Math.round(Number(项.tokens)), total: Math.round(Number(项.tokens)), estimated: 团队用量.估算 }
      : null
    改运行(子id, {
      status: 项.ok ? 'done' : 'failed',
      tools: 项.工具列表 ?? [],
      ...(项.工具调用?.length ? { toolCalls: 项.工具调用 } : {}),
      tokens: 用量,
      currentStep: 项.ok ? (项.摘要 || '已完成').slice(0, 160) : 项.错误 || '失败',
      progress: 100,
      canStop: false,
      endedAt: Date.now(),
      note: 项.角色
    })
    const 席位数 = Math.max(1, 成员.length + (团长 ? 1 : 0))
    改运行(团队运行id, {
      currentStep: `已收 ${参与者.length} 位`,
      progress: Math.min(99, Math.round((参与者.length / 席位数) * 100)),
      ...(团队工具调用.length ? { toolCalls: 团队工具调用.slice(0, 80) } : {}),
      tokens: 团队用量.已用 > 0
        ? { input: 0, output: 团队用量.已用, total: 团队用量.已用, estimated: 团队用量.估算 }
        : null
    })
    广播全部(频道.聊天, {
      type: '专家团',
      conversationId,
      阶段: 项.角色 === '团长' ? '团长' : '成员',
      团队: 团队名,
      成员: 项.名称,
      角色: 项.角色,
      成功: 项.ok,
      摘要: 项.摘要,
      耗时ms: 项.耗时ms
    })
  }

  try {
    广播全部(频道.聊天, {
      type: '专家团',
      conversationId,
      阶段: '开始',
      团队: 团队.名称,
      编排: 团队.编排,
      说明: `${团队.编排}${团长 ? `，团长 ${团长.名称}` : '，无团长'}，共 ${成员.length} 位成员；单人超时 ${超时秒}s，团队总预算 ${团队预算秒}s，Token 预算 ${token预算 > 0 ? token预算.toLocaleString('zh-CN') : '不限制'}${单人预算数 ? `，逐成员上限 ${单人预算数} 位` : ''}，工具：${工具范围}${替补池.length ? `，替补 ${替补池.length} 位` : ''}`
    })

    let 成员结果: 单专家结果[] = []
    if (团队.编排 === '串行' && 成员.length > 1) {
      let 前序 = ''
      for (const 专家 of 成员) {
        if (运行信号.aborted) throw new Error('已停止')
        if (Token已耗尽(团队用量)) {
          const 跳过 = 预算耗尽结果(专家, '成员', 'token')
          推一位(跳过, 团队.名称)
          成员结果.push(跳过)
          失败提示.push(`${专家.名称}：团队 token 预算耗尽，未启动`)
          continue
        }
        if (Date.now() >= 预算截止) {
          const 跳过 = 预算耗尽结果(专家, '成员')
          推一位(跳过, 团队.名称)
          成员结果.push(跳过)
          失败提示.push(`${专家.名称}：团队总时长预算耗尽，未启动`)
          continue
        }
        if (单人Token已耗尽(取单人用量(专家.id))) {
          const 跳过 = 单人预算耗尽结果(专家, '成员', 取单人用量(专家.id))
          推一位(跳过, 团队.名称)
          成员结果.push(跳过)
          失败提示.push(`${专家.名称}：个人 token 预算耗尽，未启动`)
          continue
        }
        const 单项组 = await 问一位带替补(专家, 任务, 前序, 运行信号, 超时秒, 替补池, 已用替补, (项) => {
          推一位(项, 团队.名称)
          if (项.ok) 前序 += `\n${项.名称}：${项.摘要}`
        }, 预算截止, 可工具, 团队用量, 取单人用量)
        成员结果.push(...单项组)
      }
    } else if (成员.length) {
      成员结果 = await 并行问(
        成员,
        任务,
        运行信号,
        超时秒,
        替补池,
        已用替补,
        (单项) => {
          推一位(单项, 团队.名称)
        },
        预算截止,
        可工具,
        团队用量,
        取单人用量
      )
    }

    let 团长意见 = ''
    let 团长成功 = true
    if (团长) {
      if (运行信号.aborted) throw new Error('已停止')
      const 前序 = 成员结果
        .filter((项) => 项.ok)
        .map((项) => `${项.名称}：${项.摘要}`)
        .join('\n')
      const 汇总 = await 问一位(
        团长,
        [
          任务,
          '',
          '以下是成员意见，请作为团长做最后汇总：',
          前序 || '（成员尚未给出意见）',
          '',
          '要求：先给统一结论，再列成员之间的分歧或遗漏，最后给按优先级排序的下一步。不要逐条复述。'
        ].join('\n'),
        '',
        运行信号,
        超时秒,
        '团长',
        预算截止,
        可工具(团长.id),
        团队用量,
        取单人用量(团长.id)
      )
      团长成功 = 汇总.ok
      团长意见 = 汇总.摘要
      if (!汇总.ok && 汇总.错误 === '团队 token 预算耗尽') 失败提示.push(`团长 ${团长.名称}：团队 token 预算耗尽，未启动`)
      if (!汇总.ok && 汇总.错误 === '个人 token 预算耗尽') 失败提示.push(`团长 ${团长.名称}：个人 token 预算耗尽，未启动`)
      推一位(汇总, 团队.名称)
    }

    const 成功成员 = 成员结果.filter((项) => 项.ok)
    const 成员段 = 成员结果
      .map((项) => `### ${项.名称}${项.角色 === '替补' ? '（替补）' : ''}${项.ok ? '' : '（失败）'}\n${项.摘要}`)
      .join('\n\n')
    const 段 = [
      '## 本轮专家团预审结果',
      `团队：${团队.名称}（${团队.编排}）`,
      成员段,
      团长意见 ? `### 团长汇总${团长 ? `（${团长.名称}）` : ''}${团长成功 ? '' : '（失败）'}\n${团长意见}` : '',
      成员结果.some((项) => 项.角色 === '替补') ? '说明：有正式成员失败，已按配置启用替补；失败记录保留在意见卡里。' : '',
      失败提示.join('\n'),
      '主 Agent 要求：把上面的意见综合成一份回答；先给最终结论，再列关键分歧和风险，不要逐位复述，也不要声称你亲自执行了专家没做的事。'
    ]
      .filter(Boolean)
      .join('\n\n')

    const 失败参与者 = 参与者.filter((项) => !项.成功).length
    const 状态: 专家团运行记录['状态'] =
      参与者.length === 0 ? '失败' : 失败参与者 === 参与者.length ? '失败' : 失败参与者 ? '部分失败' : '完成'
    记录状态 = 状态
    结束说明 = `已收齐 ${成功成员.length} 位成员意见${团长 ? (团长成功 ? '和团长汇总' : '，团长汇总失败') : ''}${失败参与者 ? `；${失败参与者} 条失败记录` : ''}`
    广播全部(频道.聊天, {
      type: '专家团',
      conversationId,
      阶段: '完成',
      团队: 团队.名称,
      说明: 结束说明
    })

    return {
      段,
      团队,
      成员数: 成功成员.length,
      失败数: 失败参与者
    }
  } catch (错误) {
    记录状态 = 运行信号.aborted ? '中止' : '失败'
    const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
    结束说明 = 运行信号.aborted ? `已中止：${原因}` : `失败：${原因}`
    广播全部(频道.聊天, {
      type: '专家团',
      conversationId,
      阶段: '失败',
      团队: 团队.名称,
      说明: 结束说明
    })
    throw 错误
  } finally {
    try {
      Agent运行.结束(
        团队运行id,
        记录状态 === '完成' ? 'done' : 记录状态 === '部分失败' ? 'partial' : 记录状态 === '中止' ? 'stopped' : 'failed',
        结束说明 || '已结束'
      )
    } catch {
      // 同上：观测面失败不影响运行记录落库
    }
    try {
      信号?.removeEventListener('abort', 跟随外部停止)
    } catch {
      // AbortSignal 已被销毁时忽略
    }
    try {
      const 记录 = 追加专家团运行记录({
        id: `run-${开始时间.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        团队id: 团队.id,
        团队名称: 团队.名称,
        编排: 团队.编排,
        会话id: conversationId,
        开始时间,
        结束时间: Date.now(),
        状态: 记录状态,
        参与者: [...参与者],
        说明: 结束说明 || '已结束',
        请求: 任务,
        预算秒: 团队预算秒,
        ...(token预算 > 0 ? { 团队Token预算: token预算 } : {}),
        ...(单人预算数 > 0 ? { 成员Token预算: 成员Token预算 } : {}),
        token用量: 团队用量.已用,
        token估算: 团队用量.估算,
        允许只读工具: 允许工具,
        允许写入工具: Boolean(团队.允许写入工具),
        允许MCP工具: Boolean(团队.允许MCP工具),
        ...(团队.工具分配
          ? { 工具分配: 团队.工具分配 }
          : { 工具成员ids: 团队.工具成员ids, 允许工具ids: 团队.允许工具ids })
      })
      广播全部(频道.专家团记录, { 团队id: 记录.团队id, 记录id: 记录.id })
      // 跨轮累计：本轮每位参与者实际消耗的 token 记到团队账上
      const 成员增量: Record<string, number> = {}
      for (const 项 of 参与者) {
        if (项.tokens && 项.tokens > 0) 成员增量[项.专家id] = (成员增量[项.专家id] ?? 0) + 项.tokens
      }
      if (Object.keys(成员增量).length > 0) 追加累计用量(团队.id, 成员增量)
    } catch (错误) {
      // 记录失败不能反过来阻断本轮回答，但也不能完全静默，留一条日志便于排查（不含敏感数据）
      console.error('专家团运行记录写入失败：', 错误 instanceof Error ? 错误.message : String(错误))
    }
  }
}

