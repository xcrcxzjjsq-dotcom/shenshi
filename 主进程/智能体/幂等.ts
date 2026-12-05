import crypto from 'node:crypto'

/**
 * 阶段 3 · 幂等语义（3.1 第 1、2 条）。
 *
 * 幂等 key = 任务 id + 步骤序号 + 工具名 + 规范化参数 hash。
 * 规范化规则写死，不随实现漂移：
 *   1. 字段排序：对象键递归按 Unicode 码点升序；
 *   2. 路径大小写：键名属于路径类（path/file/dir/cwd/root/路径/目录/文件/工作区）的字符串值，
 *      `\` 归一为 `/` 并转小写（Windows 大小写不敏感）；
 *   3. 空白处理：所有字符串值 trim、连续空白折叠为单空格、CRLF/CR 归一为 LF。
 * 同一逻辑操作即使参数键顺序不同、路径大小写不同、多余空白不同，也得到同一 key。
 */

const 路径键 = /(path|file|dir|folder|cwd|root|路径|目录|文件|工作区)/i

function 折叠空白(文本: string): string {
  return 文本.replace(/\r\n?/g, '\n').replace(/[ \t\u3000]+/g, ' ').trim()
}

function 规范化值(值: unknown, 键名: string): unknown {
  if (typeof 值 === 'string') {
    const 折叠 = 折叠空白(值)
    if (键名 && 路径键.test(键名)) return 折叠.replace(/\\/g, '/').toLowerCase()
    return 折叠
  }
  if (Array.isArray(值)) return 值.map((项) => 规范化值(项, 键名))
  if (值 && typeof 值 === 'object') return 规范化对象(值 as Record<string, unknown>)
  return 值
}

function 规范化对象(对象: Record<string, unknown>): Record<string, unknown> {
  const 出: Record<string, unknown> = {}
  const 键 = Object.keys(对象).sort((甲, 乙) => (甲 < 乙 ? -1 : 甲 > 乙 ? 1 : 0))
  for (const 名 of 键) 出[名] = 规范化值(对象[名], 名)
  return 出
}

/** 把工具参数文本按写死规则规范化成稳定字符串；非法 JSON 退化为折叠空白后的原文。 */
export function 规范化参数(参数文本: string): string {
  const 原文 = String(参数文本 ?? '')
  try {
    const 解析 = JSON.parse(原文) as unknown
    return JSON.stringify(规范化值(解析, ''))
  } catch {
    return 折叠空白(原文)
  }
}

/** 幂等 key：任务 id + 步骤序号 + 工具名 + 规范化参数 sha256。 */
export function 计算幂等键(任务id: string, 步骤序号: number, 工具名: string, 参数文本: string): string {
  const 料 = [String(任务id || ''), String(Number(步骤序号) || 0), String(工具名 || '').trim().toLowerCase(), 规范化参数(参数文本)].join('|')
  return crypto.createHash('sha256').update(料).digest('hex')
}

/**
 * effectful（副作用不可幂等）工具判定。清单 3.1 第 2 条：发消息、写文件、外部 API 类重放时
 * 走「确认已执行」分支，不重跑。只读/检索类工具可安全重放（但已完成时也直接复用账本结果）。
 */
const 副作用工具集 = new Set([
  'run_command', 'coding_run', 'run_skill_script', 'spawn_agents',
  'write_file', 'append_file', 'delete_file', 'copy_file', 'move_file', 'create_directory',
  'coding_write', 'coding_patch', 'coding_patch_many', 'coding_move', 'coding_delete',
  'write_docx', 'write_xlsx', 'write_pptx', 'write_pdf',
  'generate_image', 'generate_video', 'save_memory', 'create_skill',
  'fetch_url', 'web_search', 'collect_intelligence'
])

export function 是否副作用工具(工具名: string): boolean {
  const 名 = String(工具名 || '').trim()
  if (!名) return false
  if (副作用工具集.has(名)) return true
  // 桌面/浏览器/自我改造/发消息/定时发布等前缀类工具都有外部副作用
  return /^(desktop|browser|self|消息|发布|定时|manage_)/.test(名) || /改造|发送消息/.test(名)
}
