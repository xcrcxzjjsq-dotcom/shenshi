/**
 * 智能体内核的公开契约。
 *
 * 这一层只定义「一次运行如何被记录、恢复和授权」，不绑定具体模型或 UI。
 * 运行数据落在主库，步骤仍复用既有任务账本，避免出现两套任务记录。
 */

type 智能体运行状态 =
  | '排队中'
  | '运行中'
  | '等待确认'
  | '已完成'
  | '失败'
  | '已取消'
  | '已中断'

export type 智能体事件类型 =
  | 'run_started'
  | 'contract_created'
  | 'preflight_created'
  | 'skill_compiled'
  | 'plan_updated'
  | 'step_started'
  | 'tool_call'
  | 'tool_result'
  | 'permission_requested'
  | 'permission_decided'
  | 'checkpoint'
  | 'run_finished'
  | 'error'
  /** 认知 OS 阶段投影；不改变任务状态机 */
  | 'phase'

export type 智能体操作类型 =
  | 'read'
  | 'write'
  | 'delete'
  | 'execute'
  | 'network'
  | 'desktop'
  | 'browser'
  | 'self_modify'
  | 'external'

/**
 * 把工具名映射成审计动作类型。账本和入口确认都用这一份映射，避免
 * 「自我改造 / 技能脚本 / 文档生成」被当成只读工具而漏记。
 */
export function 判定工具动作类型(工具: string, 参数文本 = ''): 智能体操作类型 {
  const 名 = String(工具 || '').trim()
  if (名.startsWith('mcp_') || 名.startsWith('mcp-') || 名.startsWith('mcp.')) return 'external'
  if (['send_email', 'create_event'].includes(名)) return 'external'
  if (名 === 'coding_patch' || 名 === 'coding_patch_many') {
    try {
      const 参数 = JSON.parse(参数文本 || '{}') as { previewOnly?: unknown }
      if (参数.previewOnly === true || 参数.previewOnly === 'true') return 'read'
    } catch {
      // 参数不是合法 JSON 时按写入处理，宁可多确认一次
    }
  }
  if (['run_command', 'coding_run', 'coding_git', 'run_skill_script', 'spawn_agents'].includes(名)) return 'execute'
  if (名.startsWith('desktop_')) return 'desktop'
  if (名.startsWith('browser_')) return 'browser'
  if (
    ['begin_self_modification', 'propose_self_modification', 'validate_self_modification', 'rollback_self_modification'].includes(名) ||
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
      'create_skill'
    ].includes(名)
  ) {
    return 'write'
  }
  if (['web_search', 'fetch_url', 'collect_intelligence'].includes(名)) return 'network'
  const 只读工具 = new Set([
    'read_file',
    'read_office',
    'list_directory',
    'search_files',
    'system_info',
    'coding_list',
    'coding_read',
    'coding_search',
    'notify_user',
    'list_skills',
    'use_skill',
    'list_self_versions',
    'search_connectors',
    'draft_email',
    'list_events',
    'update_plan',
    'ask_user_question'
  ])
  if (只读工具.has(名)) return 'read'
  // 未登记的新工具按外部工具处理：交互场景必须询问，无人值守直接拒绝，避免新工具默认静默放行。
  return 'external'
}

export type 智能体确认范围 = 'once' | 'session' | 'always'

export type 智能体确认决定 = 'allow' | 'deny'

/** 一次命令执行的沙箱事实；命令正文仍以工具调用参数为准，这里只落可审计字段。 */
export interface 智能体命令沙箱 {
  命令: string
  是否沙箱: boolean
  AppContainer: string
  退出码: number | null
  超时: boolean
  强制终止: boolean
}

export interface 智能体事件 {
  id: string
  runId: string
  seq: number
  type: 智能体事件类型
  at: number
  payload: Record<string, unknown>
}

export interface 智能体操作记录 {
  id: string
  runId: string
  stepId: string
  action: 智能体操作类型
  target: string
  scope: 智能体确认范围
  decision: 智能体确认决定
  reason: string
  /** 命令工具执行后补写；只读/非命令工具为空 */
  sandbox?: 智能体命令沙箱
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

