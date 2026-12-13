/** 共享类型 · 对话与任务视图（从 共享/类型.ts 拆出，保持原声明顺序） */

import type { 上下文收据, 任务合同, 任务预演, 认知记忆, 认知证据, 认知阶段, 认知阶段记录, 认知验证结果 } from '../认知'
import type { 智能体事件, 智能体操作记录, 智能体检查点 } from '../智能体'
import type { 附件内容 } from './进化与发布'
import type { 知识来源 } from './知识检索'

export type 会话角色 = 'system' | 'user' | 'assistant' | 'tool'

/** 模型返回的一次工具调用请求 */
export interface 工具调用请求 {
  id: string
  name: string
  arguments: string
}

/** 对话输入区里可组合引用的本地上下文 */
export type 对话上下文类型 = 'file' | 'folder' | 'gitCommit'

export interface 对话上下文条目 {
  id: string
  类型: 对话上下文类型
  名称: string
  /** 文件/文件夹为相对路径，Git 为完整提交哈希 */
  路径: string
  说明?: string
}

/** 会话分叉来源；只在分支会话上存在，用于显示提示并证明轨迹是复制出来的 */
export interface 会话分叉信息 {
  /** 源会话 id */
  源会话id: string
  /** 分叉时的源会话标题，源会话后来改名也不影响这条提示 */
  源标题: string
  /** 从执行轨迹第几步分叉；消息级分叉为 0 */
  步骤序号: number
  /** 源消息 id（分叉边界） */
  消息id: string
  /** 新分支里复制出来的运行 id；消息级分叉为空 */
  运行id?: string
  /** 创建时间 */
  时间: number
}

/** 会话（左侧列表一项） */
export interface 会话 {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  pinned: number
  /** 最后一条用户/助手消息的一行预览，用于列表区分同名会话 */
  preview?: string
  /** 是否已归档（归档后默认不出现在主列表） */
  archived?: boolean
  /** 逗号分隔的标签，例如「工作,排期」 */
  tags?: string
  /** 所属项目 id；空串表示未归入任何项目 */
  项目id?: string
  /** 从哪个会话/哪一步分叉出来；普通会话为空 */
  分叉信息?: 会话分叉信息 | null
}

/** 项目：把若干对话归到一个工作分组里（Bionic 式侧栏「项目」） */
export interface 项目 {
  id: string
  name: string
  /** 可选强调色（令牌名），空串表示用默认蓝 */
  color?: string
  /** 工作区图标名，空串表示默认文件夹图标 */
  icon?: string
  /** 是否在创建时建立工作区索引（把文件夹文档切词入知识库） */
  indexOn?: boolean
  /** 项目工作文件夹，空串表示未指定 */
  folder?: string
  createdAt: number
  updatedAt: number
  /** 该项目下未归档对话数量，由主进程列表接口回填 */
  count?: number
}

/** 左列表与右栏 Progress 共用的「等待你」来源 */
export type 待你处理原因 = '确认' | '发布' | '维护' | '失败' | '提醒'

export type 待你处理面 = '对话' | 'Agent' | '进化' | '收件箱'

/** 等待项的跳转目标；没有会话的维护/发布/提醒项只带各自业务 id */
export interface 待你处理目标 {
  面: 待你处理面
  会话id?: string
  任务id?: string
  工单id?: string
  版本id?: string
  提醒id?: number
}

/** 只读聚合项：真实来源由主进程统一归并，前端不猜「等待你」 */
export interface 待你处理项 {
  /** 会话 id；维护、发布、提醒等全局项为空串 */
  conversationId: string
  原因: 待你处理原因
  标题: string
  说明: string
  时间: number
  跳转目标: 待你处理目标
}

/** 导出文件格式 */
export type 导出格式 = 'md' | 'docx' | 'pdf'

/** 单条消息 */
export interface 消息 {
  id: string
  conversationId: string
  role: 会话角色
  content: string
  reasoning: string | null
  toolCalls: 工具调用请求[] | null
  toolCallId: string | null
  toolName: string | null
  /** 用户消息携带的附件，用于重新生成和编辑重发时还原 */
  attachments?: 附件内容[]
  /** 助手回答引用的知识库来源（本轮检索命中，供回溯跳转） */
  sources?: 知识来源[]
  /** 该条消息所属的持久化任务运行 id；旧数据为空，界面回退到消息级聚合 */
  runId?: string
  createdAt: number
}

/** 执行过程中的一条可见步骤：模型思考、过程说明、工具调用或运行提示 */
export type 过程步骤状态 = '运行' | '完成' | '失败' | '未执行'

export type 过程步骤 =
  | { 类型: '思考'; id: string; 文本: string }
  | { 类型: '说明'; id: string; 文本: string }
  | {
      类型: '工具'
      id: string
      调用: 工具调用请求
      结果: string
      状态: 过程步骤状态
      开始?: number
      结束?: number
    }
  | { 类型: '提示'; id: string; 标签: string; 说明: string; 详情?: string }

/** 同一轮里的工具调用、思考和说明聚合后的一条执行过程 */
export interface 过程组数据 {
  id: string
  步骤: 过程步骤[]
  状态: '运行' | '完成' | '失败'
  开始?: number
  结束?: number
  /** 本轮对应的持久化运行 id；有值时可用真实执行轨迹增强展示 */
  运行id?: string
}

/** 一轮运行的模型与工具真实用量；旧记录可能为 0 且估算为 true */
export interface 执行轨迹用量 {
  输入tokens: number
  输出tokens: number
  总tokens: number
  估算: boolean
}

/** 任务步骤在轨迹中的归一化状态 */
export type 执行轨迹步骤状态 = '运行' | '完成' | '失败'

/** 任务步骤的只读视图，供聊天过程卡与任务面板复用 */
export interface 执行轨迹步骤 {
  id: string
  序号: number
  标题: string
  工具: string
  /** 工具调用 id；模型推理步骤为空 */
  调用id: string
  状态: 执行轨迹步骤状态
  开始?: number
  结束?: number
  参数: string
  结果: string
  错误: string
  尝试: number
}

/** 一次任务运行的轻量轨迹；不包含事件与权限账本，避免聊天区传输过重 */
export interface 执行轨迹 {
  id: string
  会话id: string
  目标: string
  状态: string
  模型: string
  开始?: number
  结束?: number
  步骤: 执行轨迹步骤[]
  产物数: number
  用量: 执行轨迹用量
}

/** 对话历史渲染项：普通消息，或一轮聚合后的执行过程 */
export type 对话渲染项 =
  | { 类型: '消息'; id: string; 消息: 消息 }
  | { 类型: '过程组'; id: string; 过程: 过程组数据 }

/** 待办提醒条目 */
export interface 提醒条目 {
  id: number
  title: string
  note: string
  dueAt: number
  done: number
  createdAt: number
  notified: number
}

/** 任务计划中的一步：状态由模型维护，验收标准用来判断是否真的完成 */
export interface 任务计划项 {
  步骤: string
  状态: 'pending' | 'in_progress' | 'completed' | 'failed'
  验收?: string
}

export interface 任务步骤记录 {
  id: string
  runId: string
  seq: number
  title: string
  tool: string
  /** 工具调用 id；模型步骤为空，用于把任务步骤和消息里的 toolCall 精确对上 */
  callId?: string
  status: string
  /** 沙箱/用户拒绝导致的未执行；拒绝不算工具失败，不计入 failedSteps */
  拒绝?: boolean
  input: string
  result: string
  error: string
  attempt: number
  startedAt: number
  endedAt: number
}

export interface 任务产物记录 {
  id: string
  runId: string
  stepId: string
  kind: string
  path: string
  size: number
  createdAt: number
}

export interface 任务运行记录 {
  id: string
  conversationId: string
  conversationTitle: string
  goal: string
  status: string
  plan: 任务计划项[]
  summary: string
  model: string
  /** 任务来源：对话 / 技能 / 定时 / 系统 */
  source: string
  /** 任务由哪个编排定义触发；普通对话为空 */
  orchestrationId: string
  /** 执行前冻结的成功标准与边界 */
  contract?: 任务合同 | null
  /** 执行前对影响范围、成本与风险的预演 */
  preflight?: 任务预演 | null
  startedAt: number
  endedAt: number
  stepsCount: number
  failedSteps: number
  artifactsCount: number
  steps?: 任务步骤记录[]
  artifacts?: 任务产物记录[]
  /** Agent Kernel 账本：每一次授权、事件和最近检查点，供任务详情审计与恢复 */
  permissions?: 智能体操作记录[]
  agentEvents?: 智能体事件[]
  checkpoint?: 智能体检查点 | null
  /** 认知 OS：最近一次验证、证据链、上下文收据、阶段轨迹与命中记忆 */
  verification?: 认知验证结果 | null
  evidence?: 认知证据[]
  contextReceipts?: 上下文收据[]
  memories?: 认知记忆[]
  phases?: 认知阶段记录[]
}

export interface 任务统计 {
  total: number
  success: number
  failed: number
  stopped: number
  running: number
  successRate: number
  avgDurationMs: number
}

export interface 工具卡片 {
  名称: string
  显示名: string
  说明: string
  风险: '只读' | '写入' | '高风险'
  分类: string
  可自动执行: boolean
  已启用: boolean
}
