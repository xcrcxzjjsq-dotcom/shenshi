/**
 * 智能体内核的公开契约。
 *
 * 这一层只定义「一次运行如何被记录、恢复和授权」，不绑定具体模型或 UI。
 * 运行数据落在主库，步骤仍复用既有任务账本，避免出现两套任务记录。
 */

export type 智能体运行状态 =
  | '排队中'
  | '运行中'
  | '等待确认'
  | '已完成'
  | '失败'
  | '已取消'
  | '已中断'

export type 智能体事件类型 =
  | 'run_started'
  | 'plan_updated'
  | 'step_started'
  | 'tool_call'
  | 'tool_result'
  | 'permission_requested'
  | 'permission_decided'
  | 'checkpoint'
  | 'run_finished'
  | 'error'

export type 智能体权限动作 =
  | 'read'
  | 'write'
  | 'execute'
  | 'network'
  | 'desktop'
  | 'browser'
  | 'self_modify'

export type 智能体权限范围 = 'once' | 'session' | 'always'

export type 智能体权限决定 = 'allow' | 'deny'

/** 一次命令执行的沙箱事实；命令正文仍以工具调用参数为准，这里只落可审计字段。 */
export interface 智能体权限沙箱 {
  命令: string
  是否沙箱: boolean
  AppContainer: string
  退出码: number | null
  超时: boolean
  强制终止: boolean
}

export interface 智能体预算 {
  /** 工具步数上限，达到后内核必须停止并请求用户追加 */
  maxSteps: number
  /** 输入 + 输出 token 上限 */
  maxTokens: number
  /** 墙钟时间上限 */
  maxMs: number
}

export interface 智能体运行合同 {
  runId: string
  conversationId: string
  goal: string
  mode: '对话' | '编码' | '桌面' | '资料' | '浏览器'
  budget: 智能体预算
  allowedTools: string[]
  knowledgeScope: string[]
}

export interface 智能体事件 {
  id: string
  runId: string
  seq: number
  type: 智能体事件类型
  at: number
  payload: Record<string, unknown>
}

export interface 智能体权限决策记录 {
  id: string
  runId: string
  stepId: string
  action: 智能体权限动作
  target: string
  scope: 智能体权限范围
  decision: 智能体权限决定
  reason: string
  /** 命令工具执行后补写；只读/非命令工具为空 */
  sandbox?: 智能体权限沙箱
  at: number
}

export interface 智能体检查点 {
  runId: string
  seq: number
  at: number
  state: Record<string, unknown>
}

/** 阶段 4：事件流 → 调用树节点（run 根 / step 分组 / tool 叶子） */
export interface 智能体调用树节点 {
  id: string
  kind: 'run' | 'step' | 'tool'
  label: string
  status: string
  幂等键?: string
  children: 智能体调用树节点[]
}
