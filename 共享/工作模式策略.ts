import type { 工作模式, 任务执行模式 } from './类型/网关状态与工作区'

/** 编码模式放行的文件与编码工具；Office、邮件、生图生视频不在其中。 */
const 编码工具 = new Set([
  'read_file',
  'write_file',
  'append_file',
  'list_directory',
  'search_files',
  'delete_file',
  'create_directory',
  'copy_file',
  'move_file',
  'coding_list',
  'coding_read',
  'coding_search',
  'coding_write',
  'coding_patch',
  'coding_patch_many',
  'coding_move',
  'coding_delete',
  'coding_git',
  'coding_run',
  'run_command',
  'web_search',
  'fetch_url',
  'update_plan',
  'ask_user_question',
  'list_skills',
  'use_skill',
  'system_info',
  'get_current_time'
])

/** 工作模式保留通用办公、文件、搜索与浏览器能力；终端、技能脚本、Git、桌面接管和自改造不默认放行。 */
const 工作禁用工具 = new Set([
  'run_command',
  'run_skill_script',
  'desktop_control',
  'spawn_agents',
  'begin_self_modification',
  'propose_self_modification',
  'visual_verify_self_modification',
  'validate_self_modification',
  'rollback_self_modification',
  'list_self_versions'
])

export function 取工作模式(值: unknown): 工作模式 {
  return 值 === '工作' || 值 === '编码' ? 值 : '对话'
}

/** 产品模式决定基础执行方式；规划只是工作 / 编码下的高级执行方式，不占第四个产品模式。 */
export function 工作模式执行模式(模式: 工作模式, 高级?: 任务执行模式): 任务执行模式 {
  if (模式 === '对话') return '问答'
  return 高级 === '规划' ? '规划' : '自动'
}

/**
 * 从当前实际可用的工具名里收出模式白名单。
 * 不在这里新造权限系统：白名单只收窄模型可见工具，写入、命令和删除仍走行为规则。
 */
export function 工作模式工具白名单(模式: 工作模式, 全部工具名: string[]): string[] {
  if (模式 === '对话') return []
  const 名单 = 全部工具名.filter((名称) => {
    if (!名称) return false
    if (模式 === '编码') return 编码工具.has(名称)
    return !工作禁用工具.has(名称) && !名称.startsWith('coding_')
  })
  return [...new Set(名单)]
}
