/**
 * 任务 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 任务产物总览, 任务列表, 任务统计, 会话任务列表, 删除任务, 取任务, 取执行轨迹 } from '../数据层/任务仓库'
import { 取任务工作区, 取任务执行模式, 取任务工作模式, 设任务工作区, 设任务执行模式, 设任务工作模式 } from '../任务/任务工作区'
import { BrowserWindow, dialog } from 'electron'
import { 获取主窗口, 广播 } from '../基础/事件总线'
import { 取能力, 取能力对象 } from '../内核/能力'
import { 默认工作目录 } from '../基础/路径'
import { 列出工作区文件, 回滚单个文件, 回滚工作区, 读取工作区变更, 读取变更审阅记录, 拒绝工作区变更块, 重做工作区变更块 } from '../任务/工作区基线'
import { 列出工作区目录, 新建工作区条目, 重命名工作区条目, 删除工作区条目, 解析工作区根 } from '../任务/工作区浏览'
import { 启动目录Shell, 执行编码Shell, 关闭编码Shell, 列出Shell会话, 订阅Shell输出 } from '../编码/入口'
import { 保存任务产物到工作空间 } from '../任务/保存到工作空间'
import { 任务模板清单 } from '../任务/模板'
import { 建立恢复视图, 构建调用树 } from '../智能体/恢复器'
import { 重新生成回答, 停止生成 } from '../模型/代理循环'
import { 提交对话 } from '../任务/对话队列'
import type { 注册器 } from './基础'
import type { AgentRun, AgentRunSnapshot, AgentRunToolCall } from '../../共享/多智能体'
import type { 任务运行记录, 执行轨迹 } from '../../共享/类型/对话与任务视图'

let 终端流已接 = false

/** 终端实测输出转成渲染层事件；只接一次，避免热重载重复订阅 */
function 接上终端流(): void {
  if (终端流已接) return
  终端流已接 = true
  订阅Shell输出((id, 文本) => 广播('任务:终端输出', { id, 文本 }))
}

// 设置能力经内核派发，调用方 '注册'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '注册')
const Agent运行 = 取能力对象<ReturnType<typeof import('../智能体/Agent运行').取接口>>('智能体.Agent运行', '注册')

function 末段(路径: string): string {
  const 段 = String(路径 || '').split(/[\\/]/).filter(Boolean)
  return 段[段.length - 1] || String(路径 || '')
}

/** 任务账本的步骤只在有工具名时才算一次工具调用；模型推理步骤不伪装成工具 */
function 轨迹工具调用(轨迹?: 执行轨迹): AgentRunToolCall[] {
  const 结果: AgentRunToolCall[] = []
  for (const 步骤 of 轨迹?.步骤 ?? []) {
    const 工具 = String(步骤.工具 || '').trim()
    const 标题 = String(步骤.标题 || '')
    // 账本把模型推理也记成一步；它不是工具调用，不能混进逐次工具列表
    if (!工具 || 工具 === '模型' || 标题.includes('模型推理')) continue
    const 开始 = Number(步骤.开始) > 0 ? Math.round(Number(步骤.开始)) : undefined
    const 结束 = Number(步骤.结束) > 0 ? Math.round(Number(步骤.结束)) : undefined
    结果.push({
      id: String(步骤.调用id || 步骤.id || `${工具}:${步骤.序号}`),
      name: 工具,
      title: String(步骤.标题 || 工具).slice(0, 120),
      status: 步骤.状态 === '运行' ? 'running' : 步骤.状态 === '失败' ? 'failed' : 'done',
      ...(开始 ? { startedAt: 开始 } : {}),
      ...(结束 ? { endedAt: 结束 } : {}),
      ...(开始 && 结束 ? { durationMs: Math.max(0, 结束 - 开始) } : {}),
      ...(String(步骤.结果 || '').trim() ? { summary: String(步骤.结果).replace(/\s+/g, ' ').trim().slice(0, 200) } : {}),
      ...(String(步骤.错误 || '').trim() ? { error: String(步骤.错误).replace(/\s+/g, ' ').trim().slice(0, 200) } : {})
    })
  }
  return 结果
}

/** 主任务转成 AgentRun 根节点；只映射任务账本已有字段，不推算不存在的 token */
function 主任务转AgentRun(任务: 任务运行记录, 轨迹?: 执行轨迹): AgentRun {
  const 原状态 = String(任务.status || '')
  const status: AgentRun['status'] =
    原状态.includes('完成') || 原状态.includes('成功')
      ? 'done'
      : 原状态.includes('部分')
        ? 'partial'
        : 原状态.includes('失败')
          ? 'failed'
          : 原状态.includes('停止') || 原状态.includes('中断')
            ? 'stopped'
            : 原状态.includes('审批')
              ? 'waiting'
              : 'running'
  const 计划 = Array.isArray(任务.plan) ? 任务.plan : []
  const 完成步 = 计划.filter((项) => 项.状态 === 'completed').length
  const 当前步 = 计划.find((项) => 项.状态 === 'in_progress') ?? 计划.find((项) => 项.状态 === 'pending')
  const 步骤们 = Array.isArray(任务.steps) ? 任务.steps : []
  const 工具 = [...new Set(步骤们.map((项) => String(项.tool || '').trim()).filter(Boolean))]
  const 工具调用 = 轨迹工具调用(轨迹)
  const 用量 = 轨迹?.用量
  const 输入 = Math.max(0, Math.round(Number(用量?.输入tokens) || 0))
  const 输出 = Math.max(0, Math.round(Number(用量?.输出tokens) || 0))
  const 总量 = Math.max(输入 + 输出, Math.round(Number(用量?.总tokens) || 0))
  const 收据 = (Array.isArray(任务.contextReceipts) ? 任务.contextReceipts : []).map((项) => ({
    id: 项.id,
    摘要: `第 ${项.step} 步 · ${项.段落.map((段) => 段.名称).filter(Boolean).slice(0, 3).join(' / ') || `${项.消息数} 条消息`}`,
    估算token: 项.估算token,
    时间: 项.创建时间
  }))
  return {
    id: 任务.id,
    parentId: null,
    会话id: 任务.conversationId,
    kind: 'main',
    title: '主 Agent',
    goal: 任务.goal,
    status,
    model: 任务.model,
    tools: 工具,
    ...(工具调用.length ? { toolCalls: 工具调用 } : {}),
    tokens: 总量 > 0 ? { input: 输入, output: 输出, total: 总量, estimated: Boolean(用量?.估算) } : null,
    currentStep: 当前步?.步骤 || (status === 'done' ? '已完成' : status === 'waiting' ? '等待审批' : 任务.summary || '准备中'),
    progress: 计划.length ? Math.round((完成步 / 计划.length) * 100) : null,
    artifacts: (Array.isArray(任务.artifacts) ? 任务.artifacts : []).map((项) => ({
      id: 项.id,
      标题: 末段(项.path),
      路径: 项.path,
      类型: 项.kind
    })),
    contextReceipts: 收据,
    canStop: status === 'running' || status === 'waiting',
    startedAt: Number(任务.startedAt) || undefined,
    endedAt: Number(任务.endedAt) || undefined,
    ...(任务.summary ? { note: 任务.summary } : {})
  }
}

/** 当前会话的 AgentRun 快照：主任务由任务账本即时映射，子运行来自注册表 */
function 取Agent快照(会话id: string): AgentRunSnapshot {
  const 键 = String(会话id || '').trim()
  const 子运行 = Agent运行.取Agent快照(键)
  const 任务 = 键 ? 会话任务列表(键, 1)[0] : null
  const 轨迹 = 任务 ? 取执行轨迹([任务.id])[0] : undefined
  const 主 = 任务 ? 主任务转AgentRun(任务, 轨迹) : null
  return {
    ...子运行,
    runs: [...(主 ? [主] : []), ...子运行.runs.filter((项) => 项.id !== 主?.id)],
    updatedAt: Date.now()
  }
}

export function 注册任务通道(注册通道: 注册器): void {
  // 命令终端和完整 PTY 都会发这个事件；启动时先接上，不能等某个终端入口才订阅
  接上终端流()
  注册通道('任务:列表', (_事件, 上限?: number) => 任务列表(Number(上限) || 40))
  注册通道('任务:产物总览', (_事件, 上限?: number) => 任务产物总览(Number(上限) || 200))
  注册通道('任务:取工作区', (_事件, 会话id: string) => 取任务工作区(String(会话id || '')))
  注册通道('任务:设工作区', (_事件, 会话id: string, 目录: string) => 设任务工作区(String(会话id || ''), String(目录 || '')))
  注册通道('任务:取执行模式', (_事件, 会话id: string) => 取任务执行模式(String(会话id || '')))
  注册通道('任务:设执行模式', (_事件, 会话id: string, 模式: string) => {
    const 键 = String(会话id || '').trim()
    const 值 = String(模式 || '')
    if (值 !== '自动' && 值 !== '规划' && 值 !== '问答') {
      return { ok: false, 模式: 取任务执行模式(键), message: '未知执行方式' }
    }
    return 设任务执行模式(键, 值)
  })
  注册通道('任务:取工作模式', (_事件, 会话id: string) => {
    const 键 = String(会话id || '').trim()
    if (!键) return { ok: false, 模式: '对话', 执行模式: '问答', message: '缺少会话 id' }
    return { ok: true, 模式: 取任务工作模式(键), 执行模式: 取任务执行模式(键), message: '' }
  })
  注册通道('任务:设工作模式', (_事件, 会话id: string, 模式: string) => {
    const 键 = String(会话id || '').trim()
    const 值 = String(模式 || '')
    if (值 !== '对话' && 值 !== '工作' && 值 !== '编码') {
      return { ok: false, 模式: 取任务工作模式(键), 执行模式: 取任务执行模式(键), message: '未知工作模式' }
    }
    return 设任务工作模式(键, 值)
  })
  注册通道('任务:选工作区', async (事件, 会话id: string) => {
    const 窗口 = BrowserWindow.fromWebContents(事件.sender) ?? 获取主窗口()
    const 选择 = 窗口
      ? await dialog.showOpenDialog(窗口, {
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          title: '选择这个任务的工作目录',
          defaultPath: 读取设置().workingDir || 默认工作目录(),
          properties: ['openDirectory', 'createDirectory']
        })
    if (选择.canceled || !选择.filePaths[0]) return { ok: false, 目录: '', message: '已取消' }
    return 设任务工作区(String(会话id || ''), 选择.filePaths[0])
  })
  注册通道('任务:按会话', (_事件, 会话id: string, 上限?: number) => 会话任务列表(String(会话id || ''), Number(上限) || 20))
  注册通道('任务:轨迹', (_事件, ids: string[]) => 取执行轨迹(Array.isArray(ids) ? ids.map(String) : []))
  注册通道('任务:工作区文件', (_事件, 会话id: string) => 列出工作区文件(String(会话id || '')))
  注册通道('任务:工作区树', (_事件, 会话id: string, 根目录: string, 相对路径?: string) =>
    列出工作区目录(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''))
  )
  注册通道('任务:新建工作区条目', (_事件, 会话id: string, 根目录: string, 相对路径: string, 目录: boolean) =>
    新建工作区条目(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''), Boolean(目录))
  )
  注册通道('任务:重命名工作区条目', (_事件, 会话id: string, 根目录: string, 相对路径: string, 新名称: string) =>
    重命名工作区条目(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''), String(新名称 || ''))
  )
  注册通道('任务:删除工作区条目', (_事件, 会话id: string, 根目录: string, 相对路径: string, 递归: boolean) =>
    删除工作区条目(String(会话id || ''), String(根目录 || ''), String(相对路径 || ''), Boolean(递归))
  )
  注册通道('任务:终端启动', (_事件, 会话id: string, 根目录: string) => {
    接上终端流()
    return 启动目录Shell(解析工作区根(String(会话id || ''), String(根目录 || '')))
  })
  注册通道('任务:终端执行', (_事件, id: string, 命令: string, 超时毫秒?: number) =>
    执行编码Shell(String(id || ''), String(命令 || ''), Number(超时毫秒) || undefined)
  )
  注册通道('任务:终端关闭', (_事件, id: string) => 关闭编码Shell(String(id || '')))
  注册通道('任务:终端会话', () => 列出Shell会话())
  注册通道('任务:工作区变更', (_事件, 会话id: string) => 读取工作区变更(String(会话id || '')))
  注册通道('任务:保存到工作空间', (_事件, 会话id: string, 目录: string) =>
    保存任务产物到工作空间(String(会话id || ''), String(目录 || ''))
  )
  注册通道('任务:回滚工作区', (_事件, 会话id: string) => 回滚工作区(String(会话id || '')))
  注册通道('任务:回滚工作区文件', (_事件, 会话id: string, 相对路径: string) =>
    回滚单个文件(String(会话id || ''), String(相对路径 || ''))
  )
  注册通道('任务:拒绝工作区变更块', (_事件, 会话id: string, 相对路径: string, 块序号们: number[], 期望后哈希?: string) =>
    拒绝工作区变更块(
      String(会话id || ''),
      String(相对路径 || ''),
      Array.isArray(块序号们) ? 块序号们.map((项) => Number(项)).filter((项) => Number.isFinite(项)) : [],
      String(期望后哈希 || '')
    )
  )
  注册通道('任务:变更审阅记录', (_事件, 会话id: string) => 读取变更审阅记录(String(会话id || '')))
  注册通道('任务:重做工作区变更块', (_事件, 会话id: string, 记录id: string) =>
    重做工作区变更块(String(会话id || ''), String(记录id || ''))
  )
  注册通道('任务:详情', (_事件, id: string) => 取任务(String(id || '')))
  注册通道('任务:统计', () => 任务统计())
  注册通道('任务:模板', () => 任务模板清单)
  注册通道('任务:删除', (_事件, id: string) => 删除任务(String(id || '')))
  注册通道('任务:调用树', (_事件, id: string) => 构建调用树(String(id || '')))
  注册通道('任务:重试', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法从历史重试' }
    return 重新生成回答(任务.conversationId)
  })
  注册通道('任务:继续', (_事件, id: string) => {
    const 任务 = 取任务(String(id || ''))
    if (!任务) return { ok: false, message: '找不到这条任务记录' }
    if (!任务.conversationId) return { ok: false, message: '这条任务没有关联对话，无法续跑' }
    // 阶段 3：从持久账本读恢复视图（账本游标 / 检查点步 / 已完成幂等 / 待确认副作用）
    const 视图 = 建立恢复视图(任务.id)
    // 阶段 3 遗留 B1：一次性迁移已收口——断点信息全部由恢复视图注入系统段，
    // 这里只给一句用户意图，不再把计划/步骤/产物重拼成超长提示（重拼会造成重复上下文和模型误判）
    return 提交对话(
      { conversationId: 任务.conversationId, text: '继续上次未完成的任务。', attachments: [] },
      { 恢复: 视图, 起始步: 视图.检查点步 }
    )
  })
  注册通道('任务:Agent快照', (_事件, 会话id?: string) => 取Agent快照(String(会话id || '').trim()))
  注册通道('任务:Agent停止', (_事件, id: string) => {
    const 键 = String(id || '').trim()
    if (!键) return { ok: false, message: '缺少要停止的 Agent 运行 id' }
    // 先交给注册表：子智能体、专家团、编排节点都在这里登记了真实停止回调
    const 注册结果 = Agent运行.请求停止(键)
    if (注册结果.ok) return 注册结果
    // 主任务不在注册表里；只有 id 确实对应任务时才转交对话停止，避免误伤别的会话
    const 任务 = 取任务(键)
    if (!任务) return 注册结果
    if (String(任务.status || '').includes('结束') || String(任务.status || '').includes('完成')) {
      return { ok: false, message: '这条主任务已经结束' }
    }
    if (!任务.conversationId) return { ok: false, message: '这条主任务没有关联对话，无法停止' }
    停止生成(任务.conversationId)
    return { ok: true, message: '已请求停止当前对话生成' }
  })
}
