/**
 * 阶段 5 / S5-3b：spawn_agents 工具。
 *
 * 只负责「把模型给的任务图翻译成一次派生」，真正的隔离、调度、清理在 主进程/智能体 下。
 * 子智能体本轮只有只读权限：可以查、可以读、可以给结论，但不写盘——
 * 写盘统一由主 Agent 在合并阶段按人工确认落地（S5-4）。
 */
import path from 'node:path'
import type { 智能体子任务 } from '../../共享/多智能体'
import { 数据根目录 } from '../基础/数据根'
import { 取布尔, 取数字 } from './类型'
import type { 工具上下文, 工具结果 } from './类型'
import { 安全门槛启用 } from '../../共享/安全门槛'

import { 取能力模块 } from '../内核/能力'
const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '工具')
const { 最近消息 } = 消息仓库
const 子智能体 = 取能力模块<typeof import('../智能体/子智能体')>('智能体.子智能体', '工具')
const 合并器 = 取能力模块<typeof import('../智能体/合并器')>('智能体.合并器', '工具')
const 子工作区 = 取能力模块<typeof import('../智能体/子工作区')>('智能体.子工作区', '工具')
const { 派生子智能体, 创建影子会话, 销毁影子会话 } = 子智能体
const { 合并子工作区 } = 合并器
const { 清理子工作区 } = 子工作区

function 解析任务图(参数: Record<string, unknown>): 智能体子任务[] {
  const 原始 = 参数.tasks
  if (!Array.isArray(原始) || 原始.length === 0) throw new Error('tasks 必须是至少包含一个子任务的数组')
  return 原始.map((项, 序号) => {
    const 记录 = (项 ?? {}) as Record<string, unknown>
    const id = String(记录.id ?? '').trim()
    if (!id) throw new Error(`第 ${序号 + 1} 个子任务缺少 id`)
    const 目标 = String(记录.goal ?? '').trim()
    if (!目标) throw new Error(`子任务 ${id} 缺少 goal（要达成什么）`)
    const 验收标准 = String(记录.done_when ?? '').trim()
    if (!验收标准) throw new Error(`子任务 ${id} 缺少 done_when（可验证的完成判据）`)
    const 依赖原 = 记录.depends_on
    const 依赖 = Array.isArray(依赖原) ? 依赖原.map((值) => String(值).trim()).filter(Boolean) : []
    const 模式 = String(记录.workspace ?? '').toLowerCase()
    return {
      id,
      目标,
      验收标准,
      依赖,
      工作区模式: 模式 === 'shared' ? '共享只读' : '隔离副本'
    } satisfies 智能体子任务
  })
}

/** 子智能体的提示词：限定只读、限定只做一件子任务、强制给出可核对结论 */
function 子任务提示(节点: 智能体子任务, 工作区: string, 可写: boolean): string {
  return [
    '你是主 Agent 派生出来的子智能体，只负责下面这一件子任务，不要扩展范围。',
    `子任务目标：${节点.目标}`,
    `完成判据：${节点.验收标准}`,
    `工作目录：${工作区}`,
    可写
      ? '你在这个独立副本里工作，可以改本副本内的文件；副本外的路径一律不要碰。改完请用不超过 5 行说明你改了哪些文件、为什么。'
      : '你当前只有只读权限：不要改文件、不要执行会写盘或联网的命令。请把这件事查清楚，最后用不超过 5 行给出结论，并写明依据（具体文件路径与行号）。'
  ].join('\n')
}

export async function 派生子智能体工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  let 图: 智能体子任务[]
  try {
    图 = 解析任务图(参数)
  } catch (错误) {
    return { ok: false, content: `❌ 派生子智能体失败：${错误 instanceof Error ? 错误.message : String(错误)}` }
  }

  const 源码根 = String(ctx.工作目录 || '').trim()
  if (!源码根) return { ok: false, content: '❌ 派生子智能体失败：当前没有工作目录，无法为子任务准备副本' }

  const 并行 = 取数字(参数, 'parallel', 3)
  const 可写 = 取布尔(参数, 'write', false)
  // 子智能体没有人可以点确认；可写模式等于自动批准写盘。
  // 因此它必须由「高权限」会话显式开启，不能靠标准会话的一个参数自行提权。
  if (安全门槛启用 && 可写 && (ctx.权限 ?? '标准') !== '高权限') {
    return {
      ok: false,
      content: '⛔ 派生子智能体的 write=true 需要「高权限」会话：子智能体运行时无人确认，写入会被自动批准。请先把本会话切到高权限，或改用 write=false 只读调研。'
    }
  }
  const 父runId = String(ctx.runId || `派生-${Date.now()}`)

  const 执行器 = async (节点: 智能体子任务, 上下文: { runId: string; 工作区: string; 隔离: boolean; 信号: AbortSignal }) => {
    // 子智能体运行时没有人可以点确认，写盘只能自动放行。
     // 因此影子会话固定用「标准」权限：只放开工作目录写入；
    // 安装目录与自我改造源码目录都要求「高权限」，子智能体一律拿不到，避免一次派生换到程序目录持久化。
    const 会话 = 创建影子会话(`${父runId}:${节点.id}`.slice(0, 60), 可写 ? '标准' : '只读')
    try {
      const { 运行对话 } = await import('../模型/代理循环')
      let 错误信息 = ''
      await 运行对话(
        { conversationId: 会话.id, text: 子任务提示(节点, 上下文.工作区, 可写), attachments: [] },
        {
          工作目录: 上下文.工作区,
          编码根: 上下文.工作区,
          ...(可写 ? { 确认处理: async () => true } : {}),
          错误回调: (信息: string) => { 错误信息 = 信息 }
        }
      )
      const 答复 = 最近消息(会话.id, 6)
        .filter((项) => 项.role === 'assistant')
        .pop()
      const 摘要 = String(答复?.content || '').replace(/\s+/g, ' ').slice(0, 400)
      if (!摘要) return { ok: false, 摘要: 错误信息 || '子智能体没有给出结论' }
      return { ok: true, 摘要 }
    } catch (错误) {
      return { ok: false, 摘要: `子智能体执行异常：${错误 instanceof Error ? 错误.message : String(错误)}` }
    } finally {
      销毁影子会话(会话.id)
    }
  }

  const 结果 = await 派生子智能体({
    源码根,
    工作区根: path.join(数据根目录(), '子工作区'),
    父runId,
    任务图: 图,
    并行上限: 并行,
    // 合并阶段还要读副本，所以派生不自己清理
    保留工作区: true,
    执行器
  })

  // 可写模式下把各副本的改动收拢回源码根；冲突不写，留给用户定夺
  const 合并失败: string[] = []
  const 合并段落: string[] = []
  const 冲突段落: string[] = []
  const 隔离分支 = 结果.子任务.filter((项) => 项.基线 && Object.keys(项.基线).length > 0 && 项.状态 === '已完成')
  if (可写 && 隔离分支.length > 0) {
    const 合并 = 合并子工作区({
      源码根,
      备份根: path.join(数据根目录(), '合并备份'),
      分支: 隔离分支.map((项) => ({ id: 项.id, 目录: 项.工作区, 依赖: 项.依赖, 基线: 项.基线 })),
      清理副本: true
    })
    合并失败.push(...合并.错误)
    if (合并.应用.length > 0) 合并段落.push('合并已写入：' + 合并.应用.map((项) => `${项.类型} ${项.相对路径}`).join('、'))
    if (合并.跳过.length > 0) 合并段落.push('合并去重：' + 合并.跳过.join('、'))
    if (合并.冲突.length > 0) {
      冲突段落.push(
        '❗ 合并冲突，源码根保持合并前状态，需要人工确认：' +
          合并.冲突.map((项) => `${项.相对路径}（${项.分支.join(' 与 ')}）`).join('、')
      )
      冲突段落.push(`备份与回滚清单：${合并.备份目录}`)
    }
  } else {
    // 只读模式或不产生改动时，副本没有保留价值
    for (const 项 of 结果.子任务) {
      if (!项.基线 || Object.keys(项.基线).length === 0) continue
      try {
        const 清理 = 清理子工作区(项.工作区)
        结果.清理.push({ 目录: 项.工作区, 已删除: 清理.已删除, 删除文件数: 清理.删除文件数 })
      } catch {
        /* 副本清理失败不影响本次结果 */
      }
    }
  }

  const 标题 = 结果.ok && 冲突段落.length === 0 ? '✅ 子智能体全部完成' : '⚠️ 子智能体没有全部完成'
  const 正文 = [
    标题,
    ...结果.子任务.map((项) => `- [${项.状态}] ${项.id}：${项.摘要 || 项.目标}`),
    ...合并段落,
    ...冲突段落,
    ...(结果.错误.length > 0 ? ['错误：' + 结果.错误.join('；')] : []),
    ...(合并失败.length > 0 ? ['合并错误：' + 合并失败.join('；')] : []),
    `清理：${结果.清理.map((项) => `${path.basename(项.目录)} ${项.已删除 ? '已删除' : '保留'}(${项.删除文件数} 文件)`).join('、') || '无副本'}`
  ].join('\n')

  return { ok: 结果.ok && 冲突段落.length === 0 && 合并失败.length === 0, content: 正文 }
}
