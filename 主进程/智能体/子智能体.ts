/**
 * 阶段 5 / S5-3b：派生子智能体。
 *
 * 把「任务图 → 每个子任务的隔离副本 → 调度器推进 → 执行器跑 → 清理」串成一条链路。
 * 执行器由调用方注入（工具层传真实模型执行器，测试传桩），本模块不直接依赖模型与窗口。
 */
import path from 'node:path'
import type { 智能体子任务, 子任务状态, AgentRun, AgentRunStatus, AgentRunToolCall } from '../../共享/多智能体'
import { 校验任务图, 排好序的子任务 } from './任务图'
import { 创建子任务调度器, 子任务并发上限 } from './调度器'
import { 创建子工作区, 清理子工作区 } from './子工作区'
import { 取分支基线, type 分支基线 } from './合并器'
import { 登记, 更新, 结束 } from './Agent运行'

import { 取能力模块 } from '../内核/能力'
const 会话仓库 = 取能力模块<typeof import('../数据层/会话仓库')>('数据层.会话仓库', '智能体')
const { 新建会话, 删除会话 } = 会话仓库


/** 子智能体影子会话标题前缀：跑完即删，避免污染用户的会话列表 */
export const 影子会话前缀 = '〔子任务〕'

export interface 子智能体执行上下文 {
  runId: string
  /** 该子任务实际工作的目录：隔离副本 或 源码根（共享只读） */
  工作区: string
  /** true 表示工作区是本次派生建出来的副本，跑完会被删掉 */
  隔离: boolean
  信号: AbortSignal
}

export interface 子智能体执行结果 {
  ok: boolean
  摘要: string
  /** 该子任务在影子会话里实际发生的工具调用；调用方只读展示，不参与调度判断 */
  工具调用?: AgentRunToolCall[]
}

export type 子智能体执行器 = (
  节点: 智能体子任务,
  上下文: 子智能体执行上下文
) => Promise<子智能体执行结果>

export interface 派生子智能体选项 {
  源码根: string
  /** 隔离副本的宿主目录；实际路径为 `<工作区根>/<父runId 净化>/<节点id>` */
  工作区根: string
  父runId: string
  /** 发起派生的会话；用于把子运行挂到当前对话的 Agent 树 */
  会话id?: string
  任务图: 智能体子任务[]
  并行上限?: number
  超时毫秒?: number
  /** 调试用：保留副本不清理 */
  保留工作区?: boolean
  执行器: 子智能体执行器
}

export interface 子任务产出 {
  id: string
  目标: string
  状态: 子任务状态
  运行id: string
  工作区: string
  摘要: string
  /** 副本创建时的哈希基线，合并时用它算改动；共享只读节点为空 */
  基线: 分支基线
  依赖: string[]
}

export interface 派生结果 {
  ok: boolean
  错误: string[]
  子任务: 子任务产出[]
  日志: string[]
  清理: { 目录: string; 已删除: boolean; 删除文件数: number }[]
}

/** runId 里有冒号、斜杠等字符，直接当目录名会出问题 */
export function 净化目录名(名称: string): string {
  const 结果 = String(名称 || '').replace(/[^0-9A-Za-z\u4e00-\u9fa5._-]/g, '_').replace(/^[._]+/, '')
  return 结果.slice(0, 60) || 'run'
}

export function 创建影子会话(标题: string) {
  return 新建会话(`${影子会话前缀}${标题}`.slice(0, 120))
}

export function 销毁影子会话(会话id: string): void {
  try {
    删除会话(会话id)
  } catch {
    // 影子会话清理失败不影响派生结果本身（下次启动可再扫）
  }
}

export async function 派生子智能体(选项: 派生子智能体选项): Promise<派生结果> {
  const 图 = 选项.任务图 ?? []
  const 校验 = 校验任务图(图)
  if (!校验.ok) {
    return { ok: false, 错误: 校验.错误, 子任务: [], 日志: ['任务图校验失败：' + 校验.错误.join('；')], 清理: [] }
  }
  if (Number(选项.并行上限 ?? 子任务并发上限) > 子任务并发上限) {
    const 错误 = [`并行上限最多 ${子任务并发上限} 个，当前要求 ${选项.并行上限} 个`]
    return { ok: false, 错误, 子任务: [], 日志: [错误[0]], 清理: [] }
  }
  if (!选项.工作区根) {
    const 错误 = ['没有可用的工作区根目录，无法为子任务准备隔离副本']
    return { ok: false, 错误, 子任务: [], 日志: [错误[0]], 清理: [] }
  }

  const 本批目录 = path.join(选项.工作区根, 净化目录名(选项.父runId))
  const 工作区表 = new Map<string, string>()
  const 隔离表 = new Map<string, boolean>()
  const 基线表 = new Map<string, 分支基线>()
  const 准备日志: string[] = []
  const 已建目录: string[] = []

  for (const 节点 of 排好序的子任务(图)) {
    const id = String(节点.id)
    if (节点.工作区模式 === '共享只读') {
      工作区表.set(id, 选项.源码根)
      隔离表.set(id, false)
      基线表.set(id, {})
      continue
    }
    const 目标目录 = path.join(本批目录, 净化目录名(id))
    try {
      const 副本 = 创建子工作区(选项.源码根, 目标目录)
      工作区表.set(id, 目标目录)
      隔离表.set(id, true)
      基线表.set(id, 取分支基线(目标目录))
      已建目录.push(目标目录)
      准备日志.push(`${id}：副本就绪，复制 ${副本.复制文件数} 个文件 / ${副本.复制字节} 字节，依赖链接 ${副本.依赖链接}`)
    } catch (错误) {
      准备日志.push(`${id}：副本创建失败 ${错误 instanceof Error ? 错误.message : String(错误)}`)
    }
  }

  const 摘要表 = new Map<string, string>()
  const 工具调用表 = new Map<string, AgentRunToolCall[]>()
  const 子运行根id = `${选项.父runId}:sub`
  const 子运行id = (节点id: string): string => `${子运行根id}:${节点id}`
  const 状态映射 = (状态: 子任务状态): AgentRunStatus => {
    if (状态 === '已完成') return 'done'
    if (状态 === '失败') return 'failed'
    if (状态 === '已取消') return 'stopped'
    if (状态 === '已中断') return 'skipped'
    if (状态 === '运行中') return 'running'
    return 'pending'
  }
  const 是终态 = (状态: AgentRunStatus): boolean =>
    状态 === 'done' || 状态 === 'failed' || 状态 === 'stopped' || 状态 === 'skipped' || 状态 === 'partial'

  const 调度 = 创建子任务调度器({
    父runId: 选项.父runId,
    任务图: 图,
    并行上限: 选项.并行上限,
    超时毫秒: 选项.超时毫秒,
    执行器: async (节点, 上下文) => {
      const id = String(节点.id)
      const 工作区 = 工作区表.get(id)
      if (!工作区) return { ok: false, 摘要: '隔离副本没准备好，本次子任务未启动' }
      const 结果 = await 选项.执行器(节点, {
        runId: 上下文.runId,
        工作区,
        隔离: 隔离表.get(id) === true,
        信号: 上下文.信号
      })
      摘要表.set(id, 结果.摘要)
      工具调用表.set(id, 结果.工具调用 ?? [])
      return 结果
    },
    观察: (快照, 节点id) => {
      if (节点id) {
        const 原状态 = 快照.状态[节点id]
        if (!原状态) return
        const status = 状态映射(原状态)
        const 摘要 = 摘要表.get(节点id) || (原状态 === '运行中' ? '执行中' : 原状态)
        const 工具调用 = 工具调用表.get(节点id) ?? []
        更新(子运行id(节点id), {
          status,
          currentStep: 摘要.slice(0, 160),
          progress: 是终态(status) ? 100 : 0,
          canStop: !是终态(status),
          ...(是终态(status) && 工具调用.length ? { toolCalls: 工具调用 } : {}),
          ...(是终态(status) ? { endedAt: Date.now() } : {})
        })
        const 全部 = Object.values(快照.状态).length || 1
        const 已处理 = Object.values(快照.状态).filter((值) => 状态映射(值) !== 'pending' && 状态映射(值) !== 'running').length
        更新(子运行根id, {
          currentStep: `已处理 ${已处理}/${全部} 个子任务`,
          progress: Math.round((已处理 / 全部) * 100),
          ...(工具调用表.size ? { toolCalls: [...工具调用表.values()].flat().slice(0, 80) } : {})
        })
        return
      }
      const 全部 = Object.values(快照.状态).length || 1
      const 已处理 = Object.values(快照.状态).filter((值) => 状态映射(值) !== 'pending' && 状态映射(值) !== 'running').length
      更新(子运行根id, { currentStep: `已处理 ${已处理}/${全部} 个子任务`, progress: Math.round((已处理 / 全部) * 100) })
    }
  })

  登记({
    id: 子运行根id,
    parentId: 选项.父runId,
    会话id: 选项.会话id,
    kind: 'subagent',
    title: `子智能体 · ${图.length} 个`,
    goal: 图.map((节点) => 节点.目标).join('；').slice(0, 600),
    status: 'running',
    model: '',
    tools: [],
    tokens: null,
    currentStep: '准备隔离工作区',
    progress: 0,
    artifacts: [],
    contextReceipts: [],
    concurrencyLimit: 子任务并发上限,
    canStop: true,
    startedAt: Date.now(),
    停止: () => 调度.停止()
  })
  for (const 节点 of 排好序的子任务(图)) {
    登记({
      id: 子运行id(String(节点.id)),
      parentId: 子运行根id,
      会话id: 选项.会话id,
      kind: 'node',
      title: `子任务 ${节点.id}`,
      goal: 节点.目标,
      status: 'pending',
      model: '',
      tools: [],
      tokens: null,
      currentStep: '等待调度',
      progress: 0,
      artifacts: [],
      contextReceipts: [],
      canStop: true,
      停止: () => {
        调度.停止一(String(节点.id))
      }
    })
  }

  const 结果 = await 调度.启动()
  const 快照 = 结果.快照

  const 状态们 = Object.values(快照.状态)
  const 有取消 = 状态们.some((状态) => 状态 === '已取消')
  const 全部完成 = 状态们.length > 0 && 状态们.every((状态) => 状态 === '已完成')
  const 有失败 = 状态们.some((状态) => 状态 === '失败' || 状态 === '已中断')
  结束(
    子运行根id,
    全部完成 ? 'done' : 有取消 ? 'stopped' : 有失败 ? 'partial' : 'failed',
    `子任务 ${状态们.filter((状态) => 状态 === '已完成').length}/${状态们.length} 完成${有取消 ? '，运行已停止' : 有失败 ? '，存在失败或跳过' : ''}`
  )

  const 清理: 派生结果['清理'] = []
  if (!选项.保留工作区) {
    for (const 目录 of 已建目录) {
      try {
        const 记录 = 清理子工作区(目录)
        清理.push({ 目录, 已删除: 记录.已删除, 删除文件数: 记录.删除文件数 })
      } catch (错误) {
        清理.push({ 目录, 已删除: false, 删除文件数: 0 })
        结果.日志.push(`副本清理失败：${目录} ${错误 instanceof Error ? 错误.message : String(错误)}`)
      }
    }
  }

  const 子任务: 子任务产出[] = 排好序的子任务(图).map((节点) => {
    const id = String(节点.id)
    return {
      id,
      目标: 节点.目标,
      状态: 快照.状态[id] ?? '待办',
      运行id: `${选项.父runId}:sub:${id}`,
      工作区: 工作区表.get(id) ?? '',
      摘要: 摘要表.get(id) ?? '',
      基线: 基线表.get(id) ?? {},
      依赖: 节点.依赖.map((值) => String(值))
    }
  })

  return {
    ok: 结果.ok && 全部完成,
    错误: 结果.错误,
    子任务,
    日志: [...准备日志, ...结果.日志],
    清理
  }
}
