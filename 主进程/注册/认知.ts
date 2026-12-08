/**
 * 认知 域通道注册：任务合同、预演与技能闭环的 IPC 出口。
 */
import type { 注册器 } from './基础'
import { 取任务, 任务列表 } from '../数据层/任务仓库'
import { 生成任务合同 } from '../认知/任务编译器'
import { 认知概览, 认知架构版本, 取认知任务详情, 列出技能, 取技能, 删除技能, 列出教训 } from '../认知/仓库'
import { 编译任务为技能, 评估技能, 追加模型总结, 追加分支 } from '../认知/技能编译'
import { 设置技能状态 } from '../认知/技能状态'
import { 运行技能, 运行技能影子 } from '../认知/技能运行'
import { 验证任务 } from '../认知/验证'
import { 评估任务复杂度 } from '../认知/元认知'
import { 列出认知记忆, 停用认知记忆, 删除认知记忆, 新增手动认知记忆 } from '../认知/记忆'
import type { 认知技能分支条件, 认知技能状态 } from '../../共享/认知'
import type { 认知驾驶舱, 认知任务卡片 } from '../../共享/类型'

export function 注册认知通道(注册通道: 注册器): void {
  注册通道('认知:合同', (_事件, runId: string) => 取任务(String(runId || ''))?.contract || null)
  注册通道('认知:生成合同', (_事件, 目标: string, 说明?: string) =>
    生成任务合同({ 目标: String(目标 || ''), 说明: String(说明 || ''), 来源: '预览' })
  )
  注册通道('认知:概览', () => 认知概览())
  注册通道('认知:驾驶舱', (_事件, 上限?: number): 认知驾驶舱 => {
    const 概览 = 认知概览()
    const 任务数 = Math.max(1, Math.min(30, Number(上限) || 12))
    const 最近任务: 认知任务卡片[] = []
    for (const 任务 of 任务列表(任务数)) {
      const 详情 = 取认知任务详情(任务.id)
      if (!详情) continue
      const 调度 = 评估任务复杂度({
        目标: 详情.goal,
        合同: 详情.contract,
        预演: 详情.preflight,
        步骤数: 详情.stepsCount
      })
      最近任务.push({
        id: 详情.id,
        conversationId: 详情.conversationId,
        conversationTitle: 详情.conversationTitle,
        goal: 详情.goal,
        status: 详情.status,
        startedAt: 详情.startedAt,
        endedAt: 详情.endedAt,
        complexity: 调度.复杂度,
        verification: 详情.verification
          ? { 通过: 详情.verification.通过, 分数: 详情.verification.分数, 说明: 详情.verification.说明 }
          : null,
        evidenceCount: 详情.evidence?.length || 0,
        receiptCount: 详情.contextReceipts?.length || 0,
        memoryCount: 详情.memories?.length || 0,
        phases: 详情.phases || []
      })
    }
    const 主版本 = 认知架构版本()
    return {
      概览,
      最近任务,
      记忆: 列出认知记忆(80),
      schema: { 版本: 主版本, 证据表: 主版本 >= 3, 验证表: 主版本 >= 3, 记忆表: 主版本 >= 3 }
    }
  })
  注册通道('认知:任务详情', (_事件, runId: string) => 取认知任务详情(String(runId || '')))
  注册通道('认知:重新验证', (_事件, runId: string, 回答?: string) => {
    const 任务 = 取认知任务详情(String(runId || ''))
    if (!任务) return null
    return 验证任务({ runId: 任务.id, 回答: String(回答 || 任务.summary || ''), 任务 })
  })
  注册通道('认知:记忆列表', (_事件, 上限?: number) => 列出认知记忆(Number(上限) || 80))
  注册通道('认知:新增记忆', (_事件, 输入?: unknown) => 新增手动认知记忆(输入 as never))
  注册通道('认知:停用记忆', (_事件, id: string, 停用?: boolean) => 停用认知记忆(String(id || ''), 停用 !== false))
  注册通道('认知:删除记忆', (_事件, id: string) => 删除认知记忆(String(id || '')))
  注册通道('认知:技能列表', (_事件, 上限?: number) => 列出技能(Number(上限) || 80))
  注册通道('认知:技能', (_事件, id: string) => 取技能(String(id || '')))
  注册通道('认知:教训列表', (_事件, 上限?: number) => 列出教训(Number(上限) || 30))
  注册通道('认知:编译技能', (_事件, runId: string) => 编译任务为技能(String(runId || '')))
  注册通道('认知:评估技能', (_事件, id: string) => 评估技能(String(id || '')))
  注册通道('认知:影子验证', (_事件, id: string) => 运行技能影子(String(id || '')))
  注册通道('认知:加模型总结', (_事件, id: string) => 追加模型总结(String(id || '')))
  注册通道('认知:加分支', (_事件, id: string, 条件: 认知技能分支条件, 目标步骤?: string) =>
    追加分支(String(id || ''), 条件 || { 步骤: '' }, String(目标步骤 || ''))
  )
  注册通道('认知:设技能状态', (_事件, id: string, 状态: string, 人工放行?: boolean) =>
    设置技能状态(String(id || ''), String(状态 || '') as 认知技能状态, Boolean(人工放行))
  )
  注册通道('认知:删除技能', (_事件, id: string) => 删除技能(String(id || '')))
  注册通道('认知:运行技能', (_事件, id: string, 输入?: string) => 运行技能(String(id || ''), String(输入 || '')))
}
