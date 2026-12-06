import type { 工具卡片 } from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 是只读工具, 获取可用工具定义, 工具定义, 取工具能力类别 } from './注册'

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')
const MCP后端 = 取能力模块<typeof import('../推理后端/MCP')>('推理后端.MCP', '工具')
const { MCP工具定义 } = MCP后端

const 显示名: Record<string, string> = {
  read_file: '读取文件',
  write_file: '写入文件',
  append_file: '追加内容',
  list_directory: '列出目录',
  search_files: '搜索文件',
  coding_list: '编码列目录',
  coding_read: '编码读取文件',
  coding_search: '编码内容搜索',
  coding_write: '编码写入文件',
  coding_patch: '编码精确替换',
  coding_patch_many: '编码批量替换',
  coding_git: '编码Git状态',
  coding_move: '编码移动文件',
  coding_delete: '编码删除文件',
  coding_run: '编码执行命令',
  delete_file: '删除文件',
  create_directory: '新建目录',
  copy_file: '复制文件',
  move_file: '移动文件',
  run_command: '执行命令',
  web_search: '联网搜索',
  collect_intelligence: '采集炼神情报',
  fetch_url: '抓取网页',
  generate_image: '生成图片',
  generate_video: '生成视频',
  list_skills: '列出技能',
  use_skill: '调用技能',
  create_skill: '创建技能',
  run_skill_script: '运行技能脚本',
  save_memory: '写入记忆',
  search_memory: '检索记忆',
  search_connectors: '检索连接器',
  begin_self_modification: '开始自改造',
  validate_self_modification: '校验自改造',
  rollback_self_modification: '回滚自改造',
  list_self_versions: '列出版本',
  spawn_agents: '派生子智能体',
  desktop_control: '桌面控制'
}

const 高风险 = new Set([
  'delete_file',
  'coding_delete',
  'coding_move',
  'coding_patch_many',
  'run_command',
  'coding_run',
  'desktop_control',
  'begin_self_modification',
  'validate_self_modification',
  'rollback_self_modification',
  'spawn_agents'
])

/** 面向用户的可解释清单：每个工具能做什么、风险、需要哪类权限、当前是否可用 */
export function 读取工具卡片(): 工具卡片[] {
  const 设置 = 读取设置()
  const 可用 = new Set(获取可用工具定义('高权限', 设置).map((项) => 项.function.name))
  const 静态 = 工具定义.map((项) => {
    const 名称 = 项.function.name
    return {
      名称,
      显示名: 显示名[名称] || 名称,
      说明: 项.function.description.slice(0, 220),
      风险: 高风险.has(名称) ? '高风险' : 是只读工具(名称) ? '只读' : '写入',
      能力: 取工具能力类别(名称),
      分类: 名称.includes('memory') ? '记忆' : 名称.includes('skill') ? '技能' : 名称.startsWith('web') || 名称 === 'fetch_url' || 名称 === 'generate_image' || 名称 === 'generate_video' || 名称 === 'collect_intelligence' ? '联网' : 名称 === 'spawn_agents' ? '智能体' : 名称.includes('self') ? '自改造' : 名称 === 'desktop_control' ? '桌面' : 名称 === 'run_command' ? '命令' : 名称.startsWith('coding') ? '编码' : '文件',
      可自动执行: !高风险.has(名称),
      已启用: 可用.has(名称)
    } satisfies 工具卡片
  })
  const mcp: 工具卡片[] = []
  for (const 项 of MCP工具定义()) {
    const 记录 = 项 as { function?: { name?: string; description?: string } }
    const 名称 = String(记录.function?.name || '')
    if (!名称) continue
    mcp.push({
      名称,
      显示名: 名称.replace(/^mcp[_-]?/i, '').slice(0, 40),
      说明: String(记录.function?.description || '外部 MCP 服务器提供的工具').slice(0, 220),
      风险: '写入',
      能力: '外部 MCP 工具',
      分类: 'MCP',
      可自动执行: false,
      已启用: true
    })
  }
  return [...静态, ...mcp]
}
