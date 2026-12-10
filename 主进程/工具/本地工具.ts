import fs from 'node:fs'
import path from 'node:path'
import { 取能力 } from '../内核/能力'
import { 数据子目录 } from '../基础/数据根'
import type { 本地工具信息, 本地工具写入 } from '../../共享/类型'

// 数据库能力经内核派发，调用方 '工具'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '工具')

/**
 * 本地工具是随主程序内置的能力包，生命周期和技能一致：
 * 源目录常驻 → 安装到本机 → 启动后挂载给模型 → 停用只取消挂载 → 卸载删除安装文件与绑定。
 * 这里只保存元信息与安装状态；真正的工具实现仍在 主进程/工具/注册.ts，不会执行任何外部代码。
 */

interface 本地工具清单项 {
  id: string
  name: string
  description: string
  tags: string
  icon: string
  tools: string[]
}

export const 内置本地工具: 本地工具清单项[] = [
  {
    id: 'file-tools',
    name: '文件管理',
    description: '读取、写入、追加、复制、移动、删除文件，以及列目录和按名称搜索。',
    tags: '文件, 读取, 写入, 搜索',
    icon: '▤',
    tools: ['read_file', 'write_file', 'append_file', 'list_directory', 'delete_file', 'create_directory', 'copy_file', 'move_file', 'search_files']
  },
  {
    id: 'system-tools',
    name: '系统检测',
    description: '只读检测本机 CPU、内存、显卡、硬盘与系统版本；不执行任意命令，不修改系统。',
    tags: '系统, 硬件, 检测',
    icon: '▦',
    tools: ['system_info']
  },
  {
    id: 'shell-tools',
    name: '命令执行',
    description: '在工作目录内执行本机命令；必须经行为规则沙箱确认和 AppContainer/Job 执行沙箱，启动器缺失时拒绝执行。',
    tags: '命令, 终端, 自动化',
    icon: '⌘',
    tools: ['run_command']
  },
  {
    id: 'web-tools',
    name: '联网搜索',
    description: '联网搜索并抓取网页正文，用来查资料、读文档和核对外部信息。',
    tags: '联网, 搜索, 网页',
    icon: '◎',
    tools: ['web_search', 'fetch_url']
  },
  {
    id: 'image-tools',
    name: '图像生成',
    description: '根据文字生成本地图片文件，用于配图、封面和视觉草稿。',
    tags: '图片, 生成, 设计',
    icon: '▧',
    tools: ['generate_image']
  },
  {
    id: 'skill-tools',
    name: '技能调用',
    description: '列出、调用和创建技能，并运行技能配套脚本；是技能挂载到模型的入口。',
    tags: '技能, 挂载, 脚本',
    icon: '◇',
    tools: ['list_skills', 'use_skill', 'create_skill', 'run_skill_script']
  },
  {
    id: 'self-tools',
    name: '自我改造',
    description: '创建源码改造快照、校验改动并回滚到历史版本，只允许在设置授权的路径内工作。',
    tags: '源码, 改造, 回滚',
    icon: '✎',
    tools: ['begin_self_modification', 'validate_self_modification', 'rollback_self_modification', 'list_self_versions']
  },
  {
    id: 'desktop-tools',
    name: '桌面控制',
    description: '接管本机桌面执行点击、输入和窗口操作，适合需要操作真实界面的任务。',
    tags: '桌面, 鼠标, 键盘',
    icon: '▣',
    tools: ['desktop_control']
  }
]

/** 工具函数名 → 所属本地工具 id；注册表用它做启停挂载过滤 */
export const 工具所属本地工具: Record<string, string> = Object.fromEntries(
  内置本地工具.flatMap((项) => 项.tools.map((名称) => [名称, 项.id]))
)

function 工具库目录(): string {
  const dir = path.join(数据子目录('插件'), '本地工具库')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function 工具安装目录(): string {
  const dir = path.join(数据子目录('插件'), '本地工具')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function 初始化标记(): string {
  return path.join(数据子目录('插件'), '.本地工具库已初始化')
}

/** 内置工具库版本：新增内置工具组时递增，只在升级时补写缺失清单，不复活用户已删除的项 */
const 内置工具库版本 = 2

function 版本标记(): string {
  return path.join(数据子目录('插件'), '.内置工具库版本')
}

function 清单文件(目录: string, id: string): string {
  return path.join(目录, `${path.basename(String(id || ''))}.json`)
}

function 序列化清单(项: 本地工具清单项): string {
  return `${JSON.stringify(项, null, 2)}\n`
}

/** 历史上曾经写入用户清单的旧安全语义；升级时只替换这几条已知旧文案，保留用户改过的名称 */
const 过期内置文案: Record<string, string> = {
  'shell-tools': '在工作目录内执行本机命令，直接以当前用户权限运行，不弹确认、不限路径。'
}

function 修正过期内置文案(源目录: string): void {
  for (const 项 of 内置本地工具) {
    const 旧文案 = 过期内置文案[项.id]
    if (!旧文案) continue
    const 文件 = 清单文件(源目录, 项.id)
    if (!fs.existsSync(文件)) continue
    const 清单 = 读取清单(源目录, 项.id)
    if (!清单 || 清单.description !== 旧文案) continue
    fs.writeFileSync(文件, 序列化清单({ ...清单, description: 项.description, tags: 项.tags, icon: 项.icon }), 'utf-8')
  }
}

/** 首次运行写入内置源清单；升级时只补写新增的内置组，不复活用户已删除的旧组 */
export function 确保本地工具库(): void {
  const 标记 = 初始化标记()
  const 源目录 = 工具库目录()
  工具安装目录()
  修正过期内置文案(源目录)
  if (!fs.existsSync(标记)) {
    // 老版本可能已经写过清单但没有标记文件：保留用户改过的名称/说明，只补新增组
    const 已有清单 = fs.existsSync(源目录) && fs.readdirSync(源目录).some((名) => 名.endsWith('.json'))
    for (const 项 of 内置本地工具) {
      const 文件 = 清单文件(源目录, 项.id)
      if (!已有清单 || !fs.existsSync(文件)) fs.writeFileSync(文件, 序列化清单(项), 'utf-8')
    }
    fs.writeFileSync(标记, String(Date.now()), 'utf-8')
    fs.writeFileSync(版本标记(), String(内置工具库版本), 'utf-8')
    return
  }
  let 已装版本 = 0
  try {
    已装版本 = Number(fs.readFileSync(版本标记(), 'utf-8')) || 0
  } catch {
    已装版本 = 0
  }
  if (已装版本 >= 内置工具库版本) return
  for (const 项 of 内置本地工具) {
    const 文件 = 清单文件(源目录, 项.id)
    if (!fs.existsSync(文件)) fs.writeFileSync(文件, 序列化清单(项), 'utf-8')
  }
  fs.writeFileSync(版本标记(), String(内置工具库版本), 'utf-8')
}

interface 安装状态 {
  installed: boolean
  enabled: boolean
  program: string
  installedAt: number
}

function 读取安装状态(id: string, 默认已安装: boolean): 安装状态 {
  const 库 = 获取数据库()
  const 行 = 库
    .prepare('SELECT installed, enabled, program, installed_at FROM 本地工具安装表 WHERE tool_id = ?')
    .get(id) as { installed: number; enabled: number; program: string; installed_at: number } | undefined
  if (行) {
    return {
      installed: Boolean(行.installed),
      enabled: Boolean(行.enabled),
      program: 行.program || '',
      installedAt: 行.installed_at
    }
  }
  // 升级上来的用户没有记录：只要内置源存在，就按已安装、已启动处理，保持原有能力
  return {
    installed: 默认已安装,
    enabled: 默认已安装,
    program: 默认已安装 ? '神识' : '',
    installedAt: 默认已安装 ? Date.now() : 0
  }
}

function 写入安装状态(id: string, 状态: 安装状态): void {
  获取数据库()
    .prepare(
      `INSERT INTO 本地工具安装表 (tool_id, installed, enabled, program, installed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(tool_id) DO UPDATE SET
         installed = excluded.installed,
         enabled = excluded.enabled,
         program = excluded.program,
         installed_at = excluded.installed_at,
         updated_at = excluded.updated_at`
    )
    .run(id, 状态.installed ? 1 : 0, 状态.enabled ? 1 : 0, 状态.program, 状态.installedAt, Date.now())
}

function 读取清单(目录: string, id: string): 本地工具清单项 | null {
  try {
    const 原文 = fs.readFileSync(清单文件(目录, id), 'utf-8')
    const 对象 = JSON.parse(原文) as Partial<本地工具清单项>
    if (!对象 || typeof 对象 !== 'object') return null
    return {
      id: String(对象.id || id),
      name: String(对象.name || id),
      description: String(对象.description || ''),
      tags: String(对象.tags || ''),
      icon: String(对象.icon || '⬡'),
      tools: Array.isArray(对象.tools) ? 对象.tools.map((项) => String(项)) : []
    }
  } catch {
    return null
  }
}

function 全部源清单(): 本地工具清单项[] {
  确保本地工具库()
  const 源目录 = 工具库目录()
  const 结果: 本地工具清单项[] = []
  for (const 名 of fs.readdirSync(源目录)) {
    if (!名.endsWith('.json')) continue
    const 项 = 读取清单(源目录, path.basename(名, '.json'))
    if (项) 结果.push(项)
  }
  return 结果
}

function 规范id(id: string): string {
  const 安全 = path.basename(String(id || '')).replace(/[^a-zA-Z0-9_-]/g, '')
  if (!安全) throw new Error('本地工具 id 不合法')
  return 安全
}

export function 列出本地工具(): 本地工具信息[] {
  const 结果: 本地工具信息[] = []
  for (const 清单 of 全部源清单()) {
    // 内置源默认视为已安装、已启动；只有用户显式卸载后才会写 installed=false
    const 状态 = 读取安装状态(清单.id, true)
    结果.push({
      ...清单,
      installed: 状态.installed,
      enabled: 状态.installed && 状态.enabled,
      program: 状态.program,
      installedAt: 状态.installedAt
    })
  }
  return 结果.sort((甲, 乙) => 甲.name.localeCompare(乙.name, 'zh-CN'))
}

/** 只编辑展示资料；id、tools 和实际实现保持内置不变 */
export function 保存本地工具(输入: 本地工具写入): 本地工具信息 {
  if (!输入 || typeof 输入 !== 'object') throw new Error('本地工具参数不合法')
  const 安全 = 规范id(输入.id)
  const 源目录 = 工具库目录()
  const 安装目录 = 工具安装目录()
  const 原清单 = 读取清单(源目录, 安全) || 读取清单(安装目录, 安全)
  if (!原清单) throw new Error(`本地工具不存在：${安全}`)

  const 名称 = String(输入.name || '').replace(/\s+/g, ' ').trim().slice(0, 40)
  if (!名称) throw new Error('工具名称不能为空')
  const 描述 = String(输入.description || '').replace(/\s+/g, ' ').trim().slice(0, 240)
  const 标签 = String(输入.tags || '').replace(/\s+/g, ' ').trim().slice(0, 100)
  const 图标原文 = String(输入.icon || '').trim()
  const 图标 = (图标原文 ? Array.from(图标原文).slice(0, 2).join('') : 原清单.icon) || '⬡'

  const 新清单: 本地工具清单项 = {
    ...原清单,
    id: 安全,
    name: 名称,
    description: 描述,
    tags: 标签,
    icon: 图标
  }
  const 文本 = `${JSON.stringify(新清单, null, 2)}\n`
  fs.writeFileSync(清单文件(源目录, 安全), 文本, 'utf-8')
  const 安装文件 = 清单文件(安装目录, 安全)
  if (fs.existsSync(安装文件)) fs.writeFileSync(安装文件, 文本, 'utf-8')

  const 结果 = 列出本地工具().find((项) => 项.id === 安全)
  if (!结果) throw new Error('保存本地工具后读取失败')
  return 结果
}

/** 真正挂载给模型的本地工具 id 集合；读不到状态时按全开处理，避免误伤已有能力 */
export function 读取已启用本地工具id(): Set<string> {
  try {
    const 集合 = new Set<string>()
    for (const 项 of 全部源清单()) {
      const 状态 = 读取安装状态(项.id, true)
      if (状态.installed && 状态.enabled) 集合.add(项.id)
    }
    return 集合
  } catch {
    return new Set(内置本地工具.map((项) => 项.id))
  }
}

export function 安装本地工具(id: string): 本地工具信息 {
  const 安全 = 规范id(id)
  const 源 = 清单文件(工具库目录(), 安全)
  if (!fs.existsSync(源)) throw new Error(`本地工具源不存在：${安全}`)
  fs.copyFileSync(源, 清单文件(工具安装目录(), 安全))
  写入安装状态(安全, { installed: true, enabled: true, program: '神识', installedAt: Date.now() })
  const 项 = 列出本地工具().find((条目) => 条目.id === 安全)
  if (!项) throw new Error('安装后读取本地工具失败')
  return 项
}

export function 设置本地工具启用(id: string, 启用: boolean): 本地工具信息 {
  const 安全 = 规范id(id)
  const 项 = 列出本地工具().find((条目) => 条目.id === 安全)
  if (!项) throw new Error(`本地工具不存在：${安全}`)
  if (!项.installed) throw new Error('本地工具尚未安装，不能启动')
  写入安装状态(安全, {
    installed: true,
    enabled: 启用,
    program: 项.program || '神识',
    installedAt: 项.installedAt || Date.now()
  })
  return 列出本地工具().find((条目) => 条目.id === 安全)!
}

/** 卸载：删除安装文件、绑定和挂载状态；源清单保留，可随时再次安装 */
export function 卸载本地工具(id: string): void {
  const 安全 = 规范id(id)
  const 安装 = 清单文件(工具安装目录(), 安全)
  if (fs.existsSync(安装)) fs.unlinkSync(安装)
  写入安装状态(安全, { installed: false, enabled: false, program: '', installedAt: 0 })
}

/** 彻底删除：连同源清单、安装文件和绑定记录一起删除 */
export function 删除本地工具(id: string): void {
  const 安全 = 规范id(id)
  for (const 文件 of [清单文件(工具安装目录(), 安全), 清单文件(工具库目录(), 安全)]) {
    if (fs.existsSync(文件)) fs.unlinkSync(文件)
  }
  获取数据库().prepare('DELETE FROM 本地工具安装表 WHERE tool_id = ?').run(安全)
}
