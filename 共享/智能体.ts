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
  | 'delete'
  | 'execute'
  | 'network'
  | 'desktop'
  | 'browser'
  | 'self_modify'

/** 审批档位；与 共享/类型.ts 的 AI操作询问级别 保持同一组取值 */
export type 权限询问级别 = '始终' | '按需' | '全部' | 'ROOT'

/**
 * 把工具名映射成权限动作。账本和入口确认都用这一份映射，避免出现
 * 「自我改造 / 技能脚本 / 文档生成」被当成只读工具而绕过确认。
 */
export function 判定工具权限动作(工具: string, 参数文本 = ''): 智能体权限动作 {
  const 名 = String(工具 || '').trim()
  if (名 === 'coding_patch' || 名 === 'coding_patch_many') {
    try {
      const 参数 = JSON.parse(参数文本 || '{}') as { previewOnly?: unknown }
      if (参数.previewOnly === true || 参数.previewOnly === 'true') return 'read'
    } catch {
      // 参数不是合法 JSON 时按写入处理，宁可多确认一次
    }
  }
  if (['run_command', 'coding_run', 'run_skill_script', 'spawn_agents'].includes(名)) return 'execute'
  if (名.startsWith('desktop_')) return 'desktop'
  if (名.startsWith('browser_')) return 'browser'
  if (
    ['begin_self_modification', 'validate_self_modification', 'rollback_self_modification'].includes(名) ||
    名.startsWith('self_') ||
    名.includes('改造')
  ) {
    return 'self_modify'
  }
  if (['delete_file', 'coding_delete', 'move_file', 'coding_move'].includes(名)) return 'delete'
  if (
    [
      'write_file',
      'append_file',
      'create_directory',
      'copy_file',
      'coding_write',
      'coding_patch',
      'coding_patch_many',
      'write_docx',
      'write_xlsx',
      'write_pptx',
      'write_pdf',
      'generate_image',
      'generate_video',
      'save_memory',
      'create_skill'
    ].includes(名)
  ) {
    return 'write'
  }
  if (['web_search', 'fetch_url', 'collect_intelligence'].includes(名)) return 'network'
  return 'read'
}

/** 默认「按需」档需要弹确认的高风险动作 */
const 高风险动作 = new Set<智能体权限动作>(['execute', 'desktop', 'self_modify', 'delete'])

export function 是高风险权限动作(动作: 智能体权限动作): boolean {
  return 高风险动作.has(动作)
}

/** 纯函数权限策略：始终=逐次确认；按需=仅高风险确认；全部/ROOT=放行 */
export function 判定权限策略(
  级别: 权限询问级别,
  动作: 智能体权限动作,
  只读: boolean
): 'allow' | 'ask' {
  if (级别 === 'ROOT' || 级别 === '全部') return 'allow'
  if (只读) return 'allow'
  if (级别 === '始终') return 'ask'
  return 是高风险权限动作(动作) ? 'ask' : 'allow'
}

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
