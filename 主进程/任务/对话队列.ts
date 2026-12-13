/**
 * 全局对话队列。
 *
 * 只管理「用户手动发起的会话任务」：对话发送、重新生成、编辑重发、任务续跑。
 * 子 Agent 与定时任务仍直接走 运行对话，不进入此队列，避免父任务等子任务而占满槽位导致互锁。
 *
 * 队列快照只保存尚未启动的排队项；应用重启后由主窗口调用 恢复对话队列 重新入队。
 * 运行中的任务不重放，避免同一条指令生成两次；任务本身已有任务账本，可手动续跑。
 */
import fs from 'node:fs'
import path from 'node:path'
import { 广播, 广播全部, 频道 } from '../基础/事件总线'
import { 取能力 } from '../内核/能力'
import { 数据子目录 } from '../基础/数据根'
import type { 发送请求, 发送结果, 对话队列状态, 对话队列恢复结果, 操作结果, 附件内容, 工作模式 } from '../../共享/类型'
import { 取任务执行模式, 取任务工作模式 } from './任务工作区'
import type { 恢复视图 } from '../智能体/恢复器'
import type { 运行选项 } from '../模型/代理循环'

// 设置能力经内核派发，调用方 '任务'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '任务')

interface 排队项 {
  conversationId: string
  文本: string
  入队时间: number
  请求: 发送请求
  选项: 运行选项
}

interface 快照选项 {
 不追加用户?: boolean
  替换旧消息ids?: string[]
  排除消息ids?: string[]
  工作目录?: string
  编码根?: string
  工作模式?: 工作模式
  执行模式?: 运行选项['执行模式']
  起始步?: number
  恢复?: Record<string, unknown>
}

interface 队列快照项 {
  conversationId: string
  文本: string
  入队时间: number
  请求: 发送请求
  选项: 快照选项
}

interface 队列快照文件 {
  版本: 1
  条目: 队列快照项[]
}

const 快照文件名 = '对话队列.json'
const 快照版本 = 1
const 快照上限 = 64
const 快照体积上限 = 32 * 1024 * 1024

type 启动器 = (请求: 发送请求, 选项: 运行选项) => Promise<void>

let 启动器: 启动器 | null = null
let 停止器: ((会话id: string) => void) | null = null
const 运行中 = new Set<string>()
const 队列: 排队项[] = []
let 队列已恢复 = false

function 快照路径(): string {
  return path.join(数据子目录('任务'), 快照文件名)
}

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').replace(/\r\n/g, '\n').trim().slice(0, 上限)
}

function 文本列表(值: unknown, 上限: number): string[] {
  if (!Array.isArray(值)) return []
  return 值
    .map((项) => 文本(项, 160))
    .filter(Boolean)
    .filter((项, 位置, 全部) => 全部.indexOf(项) === 位置)
    .slice(0, 上限)
}

function 附件们(值: unknown): 附件内容[] {
  if (!Array.isArray(值)) return []
  const 结果: 附件内容[] = []
  for (const 原 of 值) {
    if (!原 || typeof 原 !== 'object') continue
    const 项 = 原 as Partial<附件内容>
    const 名称 = 文本(项.name, 140)
    const 正文 = typeof 项.content === 'string' ? 项.content : ''
    if (!名称 && !正文) continue
    结果.push({
      name: 名称 || '附件',
      content: 正文,
      size: Math.max(0, Number(项.size) || 正文.length),
      ...(typeof 项.图片数据 === 'string' ? { 图片数据: 项.图片数据 } : {})
    })
    if (结果.length >= 8) break
  }
  return 结果
}

function 请求快照(值: unknown): 发送请求 | null {
  if (!值 || typeof 值 !== 'object') return null
  const 原 = 值 as Partial<发送请求>
  const conversationId = 文本(原.conversationId, 120)
  if (!conversationId || typeof 原.text !== 'string') return null
  const 团队id = 文本(原.团队id, 80)
  const 助手上下文 = 文本(原.助手上下文, 16000)
  return {
    conversationId,
    text: 原.text,
    attachments: 附件们(原.attachments),
    ...(团队id ? { 团队id } : {}),
    ...(原.助手模式 === '维护官' ? { 助手模式: '维护官' as const } : {}),
    ...(助手上下文 ? { 助手上下文 } : {})
  }
}

/** 只保存可以跨进程重放的字段；确认回调与 AbortSignal 不能落盘 */
function 选项快照(选项: 运行选项): 快照选项 {
  const 结果: 快照选项 = {}
  if (typeof 选项.不追加用户 === 'boolean') 结果.不追加用户 = 选项.不追加用户
  if (Array.isArray(选项.替换旧消息ids)) 结果.替换旧消息ids = 文本列表(选项.替换旧消息ids, 200)
  if (Array.isArray(选项.排除消息ids)) 结果.排除消息ids = 文本列表(选项.排除消息ids, 200)
  if (typeof 选项.工作目录 === 'string' && 选项.工作目录) 结果.工作目录 = 选项.工作目录
  if (typeof 选项.编码根 === 'string' && 选项.编码根) 结果.编码根 = 选项.编码根
  if (选项.工作模式 === '对话' || 选项.工作模式 === '工作' || 选项.工作模式 === '编码') {
    结果.工作模式 = 选项.工作模式
  }
  if (选项.执行模式 === '自动' || 选项.执行模式 === '规划' || 选项.执行模式 === '问答') {
    结果.执行模式 = 选项.执行模式
  }
  if (typeof 选项.起始步 === 'number' && Number.isFinite(选项.起始步)) 结果.起始步 = 选项.起始步
  if (选项.恢复) {
    结果.恢复 = {
      ...选项.恢复,
      已完成幂等: [...选项.恢复.已完成幂等]
    }
  }
  return 结果
}

function 恢复视图快照(值: unknown): 恢复视图 | undefined {
  if (!值 || typeof 值 !== 'object') return undefined
  const 原 = 值 as Partial<恢复视图> & { 已完成幂等?: unknown }
  if (!文本(原.runId, 120)) return undefined
  return {
    ...(原 as 恢复视图),
    runId: 文本(原.runId, 120),
    账本游标: Math.max(-1, Number(原.账本游标) || -1),
    检查点步: Math.max(0, Number(原.检查点步) || 0),
    事件总数: Math.max(0, Number(原.事件总数) || 0),
    已完成幂等: new Set(Array.isArray(原.已完成幂等) ? 文本列表(原.已完成幂等, 2000) : []),
    已完成明细: Array.isArray(原.已完成明细) ? 原.已完成明细 : [],
    待确认副作用: 文本列表(原.待确认副作用, 2000),
    待确认工具: 文本列表(原.待确认工具, 100),
    待重试: 文本列表(原.待重试, 2000),
    已完成步骤标题: 文本列表(原.已完成步骤标题, 3000),
    日志: 文本列表(原.日志, 2000)
  }
}

function 选项还原(值: unknown): 运行选项 {
  if (!值 || typeof 值 !== 'object') return {}
  const 原 = 值 as 快照选项
  const 结果: 运行选项 = {}
  if (typeof 原.不追加用户 === 'boolean') 结果.不追加用户 = 原.不追加用户
  if (Array.isArray(原.替换旧消息ids)) 结果.替换旧消息ids = 文本列表(原.替换旧消息ids, 200)
  if (Array.isArray(原.排除消息ids)) 结果.排除消息ids = 文本列表(原.排除消息ids, 200)
  if (typeof 原.工作目录 === 'string' && 原.工作目录) 结果.工作目录 = 原.工作目录
  if (typeof 原.编码根 === 'string' && 原.编码根) 结果.编码根 = 原.编码根
  if (原.工作模式 === '对话' || 原.工作模式 === '工作' || 原.工作模式 === '编码') {
    结果.工作模式 = 原.工作模式
  }
  if (原.执行模式 === '自动' || 原.执行模式 === '规划' || 原.执行模式 === '问答') {
    结果.执行模式 = 原.执行模式
  }
  if (typeof 原.起始步 === 'number' && Number.isFinite(原.起始步)) 结果.起始步 = 原.起始步
  const 恢复 = 恢复视图快照(原.恢复)
  if (恢复) 结果.恢复 = 恢复
  return 结果
}

function 快照项(项: 排队项): 队列快照项 {
  return {
    conversationId: 项.conversationId,
    文本: 项.文本,
    入队时间: 项.入队时间,
    请求: 项.请求,
    选项: 选项快照(项.选项)
  }
}

function 写快照(): void {
  const 目标 = 快照路径()
  const 临时 = `${目标}.tmp`
  try {
    fs.writeFileSync(
      临时,
      `${JSON.stringify({ 版本: 快照版本, 条目: 队列.map(快照项) } satisfies 队列快照文件, null, 2)}\n`,
      'utf-8'
    )
    fs.renameSync(临时, 目标)
  } catch {
    // 队列快照失败不能阻断当前对话；最多下一次重启丢排队项
  } finally {
    try {
      if (fs.existsSync(临时)) fs.rmSync(临时, { force: true })
    } catch {
      // 临时文件清理失败不影响主文件
    }
  }
}

function 读快照(): { 条目: 队列快照项[]; 跳过: number; 错误?: string } {
  const 目标 = 快照路径()
  if (!fs.existsSync(目标)) return { 条目: [], 跳过: 0 }
  let 原文: Partial<队列快照文件> = {}
  try {
    if (fs.statSync(目标).size > 快照体积上限) throw new Error('队列快照超过体积上限')
    原文 = JSON.parse(fs.readFileSync(目标, 'utf-8')) as Partial<队列快照文件>
  } catch {
    const 备份 = `${目标}.损坏-${Date.now()}`
    try {
      fs.copyFileSync(目标, 备份)
    } catch {
      // 备份失败也不能阻断启动
    }
    return { 条目: [], 跳过: 0, 错误: `队列快照读取失败，已备份到 ${备份}` }
  }
  const 原条目 = Array.isArray(原文.条目) ? 原文.条目 : []
  const 结果: 队列快照项[] = []
  let 跳过 = 0
  const 已见 = new Set<string>()
  for (const 原 of 原条目.slice(0, 快照上限)) {
    const 请求 = 请求快照(原?.请求)
    if (!请求 || 已见.has(请求.conversationId)) {
      跳过 += 1
      continue
    }
    已见.add(请求.conversationId)
    结果.push({
      conversationId: 请求.conversationId,
      文本: 文本(原?.文本, 120) || 摘要(请求.text),
      入队时间: Math.max(0, Number(原?.入队时间) || Date.now()),
      请求,
      选项: 选项快照(选项还原(原?.选项))
    })
  }
  return { 条目: 结果, 跳过 }
}

export function 设置对话执行器(启动: 启动器, 停止: (会话id: string) => void): void {
  启动器 = 启动
  停止器 = 停止
  泵()
}

function 上限(): { 并发: number; 排队: number } {
  const 设置 = 读取设置()
  return {
    并发: Math.max(1, Math.min(8, Number(设置.对话并发上限) || 3)),
    排队: Math.max(0, Math.min(64, Number(设置.对话排队上限) || 0))
  }
}

function 摘要(文本: string): string {
  return String(文本 || '').replace(/\s+/g, ' ').trim().slice(0, 60)
}

export function 队列状态(): 对话队列状态 {
  const 限 = 上限()
  return {
    运行中: [...运行中],
    排队: 队列.map((项) => ({ conversationId: 项.conversationId, 文本: 项.文本, 入队时间: 项.入队时间 })),
    并发上限: 限.并发,
    排队上限: 限.排队
  }
}

/** 启动时由主窗口调用一次；只恢复未启动的排队项，运行中的任务不会重放 */
export function 恢复对话队列(): 对话队列恢复结果 {
  if (队列已恢复) {
    return { ok: true, message: '排队任务已恢复', 恢复数: 0, 状态: 队列状态() }
  }
  if (!启动器) return { ok: false, message: '对话调度器尚未就绪', 恢复数: 0, 状态: 队列状态() }
  队列已恢复 = true
  const 读取 = 读快照()
  if (读取.错误) {
    // 已备份原文件；写回空快照，避免下次启动反复读到同一份损坏文件
    写快照()
    return { ok: false, message: 读取.错误, 恢复数: 0, 状态: 队列状态() }
  }
  const 待恢复 = 读取.条目.slice(0, 快照上限)
  let 实际恢复 = 0
  for (const 项 of 待恢复) {
    if (是否排队或运行中(项.conversationId)) continue
    队列.push({
      conversationId: 项.conversationId,
      文本: 项.文本,
      入队时间: 项.入队时间,
      请求: 项.请求,
      选项: 选项还原(项.选项)
    })
    实际恢复 += 1
  }
  写快照()
  泵()
  const 跳过 = 读取.跳过 + (读取.条目.length - 实际恢复)
  return {
    ok: true,
    message: 实际恢复
      ? `已恢复 ${实际恢复} 个重启前排队任务${跳过 ? `，跳过 ${跳过} 条无效或超出上限的项` : ''}`
      : 跳过
        ? `没有可恢复的排队任务，跳过 ${跳过} 条无效项`
        : '没有需要恢复的排队任务',
    恢复数: 实际恢复,
    状态: 队列状态()
  }
}

function 广播状态(): void {
  广播(频道.对话队列, 队列状态())
}

export function 是否排队或运行中(会话id: string): boolean {
  return 运行中.has(会话id) || 队列.some((项) => 项.conversationId === 会话id)
}

/** 公平排队：槽位空出后按入队顺序启动；设置调大并发后调用 重排对话队列 立即补位 */
function 泵(): void {
  if (!启动器) return
  const 限 = 上限()
  let 有变动 = false
  while (运行中.size < 限.并发 && 队列.length > 0) {
    const 项 = 队列.shift()
    有变动 = true
    if (!项 || 运行中.has(项.conversationId)) continue
    运行中.add(项.conversationId)
    写快照()
    // 先广播一次「已出队、正在启动」，界面不用等第一个模型 token 才更新
    广播状态()
    void 启动器(项.请求, 项.选项)
      .catch((错误) => {
        // 运行对话内部会把生成错误落成聊天事件；这里只处理启动前就抛出的失败，
        // 否则排队任务会悄悄消失，用户只看到队列空了却没有回答。
        const 说明 = 错误 instanceof Error ? 错误.message : String(错误 || '未知错误')
        广播全部(频道.聊天, {
          type: '错误',
          conversationId: 项.conversationId,
          message: `排队任务启动失败：${说明}`,
          code: '其他',
          retryable: true
        })
      })
      .finally(() => {
        运行中.delete(项.conversationId)
        泵()
        广播状态()
      })
  }
  // 只有真的取走过队列项才回写；启动时注册执行器会调用一次 泵，
  // 无条件回写会把尚未恢复的磁盘快照提前清空。
  if (有变动) 写快照()
  广播状态()
}

export function 重排对话队列(): void {
  泵()
}

export function 提交对话(请求: 发送请求, 选项: 运行选项 = {}): 发送结果 {
  const 会话id = String(请求?.conversationId || '')
  if (!会话id) return { ok: false, message: '发送请求缺少会话 id' }
  if (typeof 请求.text !== 'string') return { ok: false, message: '发送请求的文本格式不正确' }
  if (是否排队或运行中(会话id)) return { ok: false, message: '该会话正在生成或排队中，请先等待完成或点停止' }
  if (!启动器) return { ok: false, message: '对话调度器尚未就绪，请稍后再试' }

  const 限 = 上限()
  const 可立即启动 = 运行中.size < 限.并发 && 队列.length === 0
  if (!可立即启动 && 队列.length >= 限.排队) {
    return {
      ok: false,
      message:
        限.排队 <= 0
          ? `对话并发已达 ${限.并发} 个，当前未启用排队；可在 设置 → 对话调度 调大并发或排队上限`
          : `对话队列已满（最多 ${限.排队} 个），请等前面的任务完成，或在队列面板取消一个排队任务`
    }
  }

  // 重新生成、编辑重发、继续任务等入口不一定带模式；在这里补齐，
  // 避免同一会话因入口不同而丢掉工具白名单或执行方式。
  let 补齐选项 = 选项
  try {
    const 工作模式 = 选项.工作模式 ?? 取任务工作模式(会话id)
    const 执行模式 = 选项.执行模式 ?? 取任务执行模式(会话id)
    补齐选项 = { ...选项, 工作模式, 执行模式 }
  } catch {
    // 元数据读取失败时沿用调用方选项，不能让发送被模式读库挡住
  }

  const 项: 排队项 = {
    conversationId: 会话id,
    文本: 摘要(请求.text),
    入队时间: Date.now(),
    请求,
    选项: 补齐选项
  }
  队列.push(项)
  写快照()
  泵()

  const 位 = 队列.findIndex((条) => 条.conversationId === 会话id)
  if (位 >= 0) {
    return {
      ok: true,
      message: `已进入对话队列，前面还有 ${位} 个任务`,
      状态: '排队',
      排队位: 位 + 1,
      运行中: 运行中.size,
      并发上限: 限.并发,
      队列长度: 队列.length
    }
  }
  // 入队后立刻获得槽位：队列项已被 泵 取走
  return {
    ok: true,
    message: '已开始生成',
    状态: '运行',
    运行中: 运行中.size,
    并发上限: 限.并发,
    队列长度: 队列.length
  }
}

export function 取消排队(会话id: string): 操作结果 {
  const 位 = 队列.findIndex((项) => 项.conversationId === 会话id)
  if (位 < 0) return { ok: false, message: '这个会话没有排队中的任务' }
  const [项] = 队列.splice(位, 1)
  写快照()
  广播状态()
  const 信息 = `已取消「${项?.文本 || '未命名任务'}」的排队`
  广播全部(频道.聊天, { type: '排队取消', conversationId: 会话id, message: 信息 })
  return { ok: true, message: 信息 }
}

export function 停止对话(会话id: string): void {
  const 排队结果 = 取消排队(会话id)
  if (!排队结果.ok) 停止器?.(会话id)
}

/** 恢复备份等场景：中止所有排队，避免旧请求在数据库替换后继续写入 */
export function 清空对话队列(): void {
  if (队列.length === 0) {
    写快照()
    return
  }
  队列.splice(0, 队列.length)
  写快照()
  广播状态()
}

