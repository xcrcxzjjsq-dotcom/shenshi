import os from 'node:os'
import path from 'node:path'
import { 追加审计 } from '../数据层/审计链'
import { 数据根目录 } from '../基础/数据根'
import { 判定工具动作类型 } from '../../共享/智能体'
import type { 安全动作, 安全动作类别, 安全规则结果 } from '../../共享/安全'
import { 请求用户确认 } from '../确认管理'
import { 规范化路径, 是否在目录内, 评估命令风险, 检查绝对禁止, 是只读诊断命令 } from '../工具/安全'

export interface 规则输入 {
  工具: string
  参数: Record<string, unknown>
  参数文本: string
  工作目录: string
  编码根?: string
  安装目录?: string
  会话id: string
  runId?: string
  场景: '交互' | '定时任务' | '子智能体'
  允许工作区写入?: boolean
}

export interface 规则放行结果 {
  判定: 安全规则结果['判定']
  规则: string
  原因: string
  动作: 安全动作
  临时根?: string[]
  /** 用户已明确放行本机/内网 HTTP 抓取；只对本次工具调用生效 */
  允许内网?: boolean
}

/** 本任务票据：用户勾选“本任务都允许”后，只在同一 runId 内复用；进程重启即失效 */
const 任务票据 = new Map<string, Set<string>>()

function 票据键(输入: 规则输入): string {
  if (!输入.runId) return ''
  return `${输入.会话id}${'\u0000'}${输入.runId}`
}

function 有票据(输入: 规则输入, 规则: string): boolean {
  const 键 = 票据键(输入)
  return Boolean(键 && 任务票据.get(键)?.has(规则))
}

function 记票据(输入: 规则输入, 规则: string): void {
  const 键 = 票据键(输入)
  if (!键) return
  const 集 = 任务票据.get(键) || new Set<string>()
  集.add(规则)
  任务票据.set(键, 集)
}

function 绝对(值: string, 根: string): string {
  try {
    return 规范化路径(path.isAbsolute(值) ? 值 : path.join(根, 值))
  } catch {
    return ''
  }
}

function 文本们(值: unknown, 根: string): string[] {
  const 出: string[] = []
  const 走 = (项: unknown): void => {
    if (typeof 项 === 'string') {
      const 文本 = 项.trim()
      if (文本) 出.push(绝对(文本, 根))
      return
    }
    if (Array.isArray(项)) {
      for (const 子 of 项) 走(子)
    }
  }
  走(值)
  return 出.filter(Boolean)
}

/** 从工具参数里提取会读/写/删除/启动的目标；只认路径字段，不把正文当路径 */
export function 提取目标(参数: Record<string, unknown>, 根: string, 工具 = ''): string[] {
  const 集 = new Set<string>()
  const 跳过键 = new Set<string>()
  if (工具 === 'send_email' || 工具 === 'draft_email') 跳过键.add('to')
  if (工具 === 'list_events') {
    跳过键.add('from')
    跳过键.add('to')
  }
  const 路径键 = new Set([
    'path',
    'paths',
    'file',
    'files',
    'source',
    'target',
    'from',
    'to',
    'cwd',
    'directory',
    'dir',
    'folder',
    'workdir',
    '路径',
    '文件',
    '文件路径',
    '目录',
    '目录路径',
    '源路径',
    '目标路径',
    '输出路径',
    '输出目录'
  ])
  const 走 = (值: unknown, 键: string): void => {
    if (跳过键.has(键)) return
    if (值 === undefined || 值 === null) return
    if (typeof 值 === 'string') {
      if (路径键.has(键) || 键.toLowerCase().includes('path') || 键.includes('路径')) {
        for (const 项 of 文本们(值, 根)) 集.add(项)
      }
      return
    }
    if (Array.isArray(值)) {
      for (const 项 of 值) 走(项, 键)
      return
    }
    if (typeof 值 === 'object') {
      for (const [子键, 子值] of Object.entries(值 as Record<string, unknown>)) {
        // 只向下挖一层常见结构，避免把 content 里的 JSON 当路径
        if (路径键.has(子键) || 子键.toLowerCase().includes('path') || 子键.includes('路径')) {
          走(子值, 子键)
        }
      }
    }
  }
  for (const [键, 值] of Object.entries(参数)) 走(值, 键)
  return [...集].slice(0, 80)
}

function 命令文本(参数: Record<string, unknown>): string {
  for (const 键 of ['command', 'cmd', 'script', 'code', '命令', '脚本']) {
    const 值 = 参数[键]
    if (typeof 值 === 'string' && 值.trim()) return 值.trim()
  }
  return ''
}

/** 联网工具只认这些参数里的 URL；正文和查询词不当作地址，避免误判 */
function 联网地址(参数: Record<string, unknown>): string[] {
  const 出: string[] = []
  for (const 键 of ['url', 'uri', 'href', 'link', '网址', '链接', '地址']) {
    const 值 = 参数[键]
    if (typeof 值 === 'string' && 值.trim()) 出.push(值.trim())
  }
  const 嵌套 = 参数.request
  if (嵌套 && typeof 嵌套 === 'object' && !Array.isArray(嵌套)) {
    const 记录 = 嵌套 as Record<string, unknown>
    for (const 键 of ['url', 'uri', 'href']) {
      const 值 = 记录[键]
      if (typeof 值 === 'string' && 值.trim()) 出.push(值.trim())
    }
  }
  return [...new Set(出)].slice(0, 8)
}

function 内网原因(地址: string): string | null {
  let 网址: URL
  try {
    网址 = new URL(地址)
  } catch {
    return '不是合法的 URL'
  }
  if (!['http:', 'https:'].includes(网址.protocol)) return `不允许 ${网址.protocol} 协议`
  const 主机 = 网址.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!主机) return 'URL 没有主机名'
  if (主机 === 'localhost' || 主机.endsWith('.localhost') || 主机 === '0.0.0.0' || 主机 === '::1') {
    return '本机回环地址可能访问本机服务'
  }
  if (主机.endsWith('.local') || 主机.endsWith('.internal')) return '内网域名可能访问本机或局域网服务'
  const 四段 = 主机.split('.').map((项) => Number(项))
  if (四段.length === 4 && 四段.every((项) => Number.isInteger(项) && 项 >= 0 && 项 <= 255)) {
    const [甲, 乙] = 四段
    if (甲 === 127 || 甲 === 10 || (甲 === 192 && 乙 === 168) || (甲 === 172 && 乙 >= 16 && 乙 <= 31) || (甲 === 169 && 乙 === 254)) {
      return '私有/回环地址可能访问本机或局域网服务'
    }
    if (甲 === 100 && 乙 >= 64 && 乙 <= 127) return '运营商级 NAT 地址不是公网目标'
  }
  if (/^(fc|fd|fe80)/i.test(主机)) return 'IPv6 私有/链路本地地址可能访问本机或局域网服务'
  return null
}

function 类别(工具: string, 参数: Record<string, unknown>, 参数文本: string): 安全动作类别 {
  const 原始 = 判定工具动作类型(工具, 参数文本)
  const 映射: Record<string, 安全动作类别> = {
    read: '读取',
    write: '写入',
    delete: '删除',
    execute: '执行',
    network: '联网',
    desktop: '桌面',
    browser: '浏览器',
    self_modify: '自改造',
    external: '外部工具'
  }
  const 基 = 映射[原始] || '读取'
  if (基 === '写入' && ['create_directory', 'copy_file', 'move_file'].includes(工具)) return '写入'
  return 基
}

const 系统保护根 = (): string[] => {
  const 根 = [process.env.SystemRoot || 'C:\\Windows', process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)']
  const 用户 = os.homedir()
  if (用户) {
    根.push(
      path.join(用户, '.ssh'),
      path.join(用户, '.aws'),
      path.join(用户, '.azure'),
      path.join(用户, '.kube'),
      path.join(用户, '.gnupg'),
      path.join(用户, 'AppData', 'Roaming', 'Microsoft', 'Crypto'),
      path.join(用户, 'AppData', 'Local', 'Microsoft', 'Credentials'),
      path.join(用户, 'AppData', 'Roaming', 'Microsoft', 'Credentials'),
      path.join(用户, 'AppData', 'Roaming', 'Bitwarden'),
      path.join(用户, 'AppData', 'Local', 'Google', 'Chrome', 'User Data'),
      path.join(用户, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data'),
      path.join(用户, 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles'),
      path.join(用户, 'AppData', 'Roaming', 'Opera Software'),
      path.join(用户, 'AppData', 'Local', 'BraveSoftware'),
      path.join(用户, 'AppData', 'Local', 'Vivaldi')
    )
  }
  return 根.filter(Boolean)
}

/** 凭据/密钥文件即使位于工作区，也不让模型读写或删除 */
const 敏感文件 = new Set(['密钥.db', '凭据.db', 'credentials.json', 'id_rsa', 'id_ed25519'])

function 是敏感文件(目标: string): boolean {
  const 段 = 目标.replace(/\\/g, '/').split('/').filter(Boolean)
  if (段.some((项) => 项 === 'API Key' || 项 === '密钥' || 项 === '凭据')) return true
  return 敏感文件.has(段[段.length - 1] || '')
}

function 在任一(目标: string, 根们: Array<string | undefined>): boolean {
  return 根们.filter((项): 项 is string => Boolean(项)).some((根) => 是否在目录内(目标, 根))
}

function 是系统保护(目标: string): boolean {
  return 在任一(目标, 系统保护根())
}

function 是安装目录(目标: string, 输入: 规则输入): boolean {
  return Boolean(输入.安装目录 && 是否在目录内(目标, 输入.安装目录))
}

function 是工作区(目标: string, 输入: 规则输入): boolean {
  return 在任一(目标, [输入.工作目录, 输入.编码根])
}

/**
 * 工作区可能就落在安装目录的「设置\工作区」（默认布局）。
 * 只放行安装目录里明确属于 AI 工作数据的位置；即使把工作区
 * 误设成「设置」或安装根，也不能借工作区名义改数据库、密钥或程序文件。
 */
function 是安全工作区(目标: string, 输入: 规则输入): boolean {
  const 命中 = [输入.工作目录, 输入.编码根]
    .filter((项): 项 is string => Boolean(项))
    .filter((根) => 是否在目录内(目标, 根))
  if (!命中.length) return false
  if (!是安装目录(目标, 输入)) return true
  const 数据根 = 数据根目录()
  const 可写目录 = [
    path.join(数据根, '工作区'),
    path.join(数据根, '子工作区'),
    path.join(数据根, '数据', '自改造副本'),
    path.join(数据根, '数据', '进化', '源码副本')
  ]
  return 在任一(目标, 可写目录)
}

function 临时根们(目标们: string[]): string[] {
  const 集 = new Set<string>()
  for (const 目标 of 目标们) {
    const 父 = path.dirname(目标)
    if (父 && 父 !== 目标) 集.add(父)
  }
  return [...集].slice(0, 8)
}

function 说明(工具: string, 类别: 安全动作类别, 目标们: string[], 命令: string, 参数: Record<string, unknown> = {}): string {
  if (工具 === 'send_email') return `发送邮件：${String(参数.to || '收件人未填')} · ${String(参数.subject || '无主题').slice(0, 80)}`
  if (工具 === 'create_event') return `创建日程：${String(参数.title || '未命名').slice(0, 80)} · ${String(参数.start || '时间未填')}`
  if (工具 === 'list_events') return `读取日程：${String(参数.connector || '自动选择日历')}`
  if (工具 === 'draft_email') return `起草邮件：${String(参数.to || '收件人未填')} · ${String(参数.subject || '无主题').slice(0, 80)}`
  if (类别 === '执行' && 命令) return `执行命令：${命令.length > 160 ? `${命令.slice(0, 160)}…` : 命令}`
  if (目标们.length) return `${类别}：${目标们.slice(0, 4).join('、')}${目标们.length > 4 ? ` 等 ${目标们.length} 项` : ''}`
  return `${类别}：${工具}`
}

function 允许(动作: 安全动作, 规则: string, 原因: string, 临时根?: string[]): 规则放行结果 {
  return { 判定: '允许', 规则, 原因, 动作, ...(临时根?.length ? { 临时根 } : {}) }
}

function 拒绝(动作: 安全动作, 规则: string, 原因: string): 规则放行结果 {
  return { 判定: '拒绝', 规则, 原因, 动作 }
}

function 规则判定(输入: 规则输入, 动作: 安全动作, 目标们: string[]): { 判定: 安全规则结果['判定']; 规则: string; 原因: string; 临时根?: string[]; 可记住: boolean } {
  const 场景 = 输入.场景
  if (动作.类别 === '读取') {
    if (目标们.some(是敏感文件)) return { 判定: '拒绝', 规则: '读取-凭据文件', 原因: '凭据/密钥文件不允许 AI 读取', 可记住: false }
    if (!目标们.length || 目标们.every((目标) => 是工作区(目标, 输入) || 是安装目录(目标, 输入))) {
      return { 判定: '允许', 规则: '读取-工作区', 原因: '读取工作区或安装目录', 可记住: false }
    }
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '读取-无人值守越界', 原因: '定时任务/子智能体不允许读取工作区外文件', 可记住: false }
    return { 判定: '询问', 规则: '读取-工作区外', 原因: '读取工作目录之外的文件需要你放行', 临时根: 临时根们(目标们), 可记住: false }
  }

  if (动作.类别 === '联网') {
    const 地址们 = 联网地址(输入.参数)
    for (const 地址 of 地址们) {
      const 原因 = 内网原因(地址)
      if (!原因) continue
      if (原因.startsWith('不允许 ') || 原因 === '不是合法的 URL' || 原因 === 'URL 没有主机名') {
        return { 判定: '拒绝', 规则: '联网-非法目标', 原因, 可记住: false }
      }
      if (场景 !== '交互') return { 判定: '拒绝', 规则: '联网-无人值守内网', 原因, 可记住: false }
      return { 判定: '询问', 规则: '联网-本机或内网', 原因: `${原因}，需要你确认这次访问`, 可记住: false }
    }
    return { 判定: '允许', 规则: '联网-只读外联', 原因: '联网检索/抓取不修改本机', 可记住: false }
  }

  if (动作.类别 === '写入') {
    const 生成类 = ['generate_image', 'generate_video']
    if (目标们.some(是敏感文件)) return { 判定: '拒绝', 规则: '写入-凭据文件', 原因: '凭据/密钥文件不允许 AI 写入', 可记住: false }
    if (!目标们.length && 生成类.includes(输入.工具)) {
      return { 判定: '允许', 规则: '写入-应用生成物', 原因: '图片/视频写入软件管理的产物目录', 可记住: false }
    }
    if (!目标们.length) {
      return { 判定: 场景 === '交互' ? '询问' : '拒绝', 规则: '写入-目标不明', 原因: '无法从参数确认写入位置', 可记住: false }
    }
    const 全在工作区 = 目标们.every((目标) => 是安全工作区(目标, 输入))
    if (全在工作区) {
      if (场景 === '定时任务' && !输入.允许工作区写入) {
        return { 判定: '拒绝', 规则: '写入-定时未授权', 原因: '该定时任务未开启工作区写入', 可记住: false }
      }
      if (场景 === '子智能体') return { 判定: '允许', 规则: '写入-子智能体隔离区', 原因: '子智能体只能写自己的隔离工作区', 可记住: false }
      if (场景 === '定时任务') return { 判定: '允许', 规则: '写入-定时工作区', 原因: '用户已为该定时任务开启工作区写入', 可记住: false }
      if (有票据(输入, '工作区写入')) return { 判定: '允许', 规则: '写入-本任务票据', 原因: '本任务已允许写工作区', 可记住: false }
      return { 判定: '询问', 规则: '写入-工作区首次', 原因: '第一次写当前工作区，确认后可本任务复用', 可记住: true }
    }
    if (目标们.some((目标) => 是安装目录(目标, 输入))) {
      return { 判定: '拒绝', 规则: '写入-安装目录', 原因: '安装目录只读，禁止 AI 写入', 可记住: false }
    }
    if (目标们.some(是系统保护)) {
      return { 判定: '拒绝', 规则: '写入-系统保护', 原因: '系统目录/凭据目录禁止 AI 写入', 可记住: false }
    }
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '写入-无人值守越界', 原因: '定时任务/子智能体不允许写工作区外路径', 可记住: false }
    return { 判定: '询问', 规则: '写入-工作区外', 原因: '写入工作目录之外需要你逐次放行', 临时根: 临时根们(目标们), 可记住: false }
  }

  if (动作.类别 === '删除') {
    if (目标们.some(是敏感文件)) return { 判定: '拒绝', 规则: '删除-凭据文件', 原因: '凭据/密钥文件不允许 AI 删除', 可记住: false }
    if (目标们.every((目标) => 是安全工作区(目标, 输入))) {
      if (场景 !== '交互') return { 判定: '拒绝', 规则: '删除-无人值守', 原因: '定时任务/子智能体不允许删除文件', 可记住: false }
      return { 判定: '询问', 规则: '删除-逐次确认', 原因: '删除不可撤销，每次都需要你确认', 可记住: false }
    }
    if (目标们.some((目标) => 是安装目录(目标, 输入))) {
      return { 判定: '拒绝', 规则: '删除-安装目录', 原因: '安装目录只读，禁止 AI 删除', 可记住: false }
    }
    if (目标们.some(是系统保护)) return { 判定: '拒绝', 规则: '删除-系统保护', 原因: '系统目录/凭据目录禁止 AI 删除', 可记住: false }
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '删除-无人值守', 原因: '定时任务/子智能体不允许删除文件', 可记住: false }
    return { 判定: '询问', 规则: '删除-逐次确认', 原因: '删除不可撤销，每次都需要你确认', 可记住: false }
  }

  if (动作.类别 === '执行') {
    const 命令 = 命令文本(输入.参数)
    const 硬 = 检查绝对禁止(命令)
    if (硬) return { 判定: '拒绝', 规则: '执行-绝对禁止', 原因: 硬, 可记住: false }
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '执行-无人值守', 原因: '定时任务/子智能体不允许执行命令', 可记住: false }
    const 风险 = 评估命令风险(命令)
    if (风险.等级 === '低' && 是只读诊断命令(命令)) {
      return { 判定: '允许', 规则: '执行-只读诊断', 原因: '只读诊断命令，不修改本机', 可记住: false }
    }
    if (风险.等级 === '低' && 有票据(输入, '执行-低风险')) {
      return { 判定: '允许', 规则: '执行-低风险票据', 原因: '本任务已允许低风险命令', 可记住: false }
    }
    return {
      判定: '询问',
      规则: 风险.等级 === '高' ? '执行-高风险' : '执行-低风险',
      原因: 风险.原因.length ? risk原因(风险.原因) : '执行命令会改变本机状态，需要你确认',
      可记住: 风险.等级 === '低'
    }
  }

  if (动作.类别 === '自改造') {
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '自改造-无人值守', 原因: '定时任务/子智能体不允许自改造', 可记住: false }
    return { 判定: '询问', 规则: '自改造-逐次确认', 原因: '自改造会写源码，必须每次确认', 可记住: false }
  }

  if (动作.类别 === '外部工具') {
    if (场景 !== '交互') return { 判定: '拒绝', 规则: '外部工具-无人值守', 原因: '定时任务/子智能体不允许调用会提交到外部账号的工具', 可记住: false }
    return { 判定: '询问', 规则: '外部工具-逐次确认', 原因: '该动作会调用外部服务或提交到外部账号，需要你确认', 可记住: false }
  }

  if (动作.类别 === '桌面' || 动作.类别 === '浏览器') {
    const 名 = 输入.工具.toLowerCase()
    const 动作名 = String(输入.参数.action || 输入.参数.动作 || '').toLowerCase()
    const 只读 = /(screenshot|snapshot|list|read|ocr|state|info|windows|tabs|status)/.test(名) ||
      /^(screenshot|snapshot|list|read|ocr|state|info|windows|tabs|status)$/.test(动作名)
    if (只读) return { 判定: '允许', 规则: `${动作.类别}-只读`, 原因: '只读取屏幕/窗口信息', 可记住: false }
    if (场景 !== '交互') return { 判定: '拒绝', 规则: `${动作.类别}-无人值守`, 原因: '定时任务/子智能体不允许操作桌面', 可记住: false }
    return { 判定: '询问', 规则: `${动作.类别}-逐次确认`, 原因: '操作桌面/浏览器会改变你看到的界面', 可记住: false }
  }

  return { 判定: '拒绝', 规则: '未知动作', 原因: '未识别的动作类型，失败关闭', 可记住: false }
}

function risk原因(原因: string[]): string {
  return 原因.slice(0, 3).join('；')
}

function 写审计(输入: 规则输入, 动作: 安全动作, 结果: 规则放行结果): void {
  try {
    追加审计({
      类型: '规则判定',
      主体: 输入.会话id,
      动作: `${结果.判定}:${动作.工具}`,
      目标: 动作.目标.slice(0, 8).join('、'),
      结果: 结果.判定,
      摘要: {
        规则: 结果.规则,
        原因: 结果.原因,
        场景: 输入.场景,
        类别: 动作.类别
      }
    })
  } catch {
    // 审计失败不能阻断工具；工具调用本身还会再落一条审计
  }
}

/**
 * 行为规则沙箱的唯一判定入口。
 *
 * 毫秒级规则匹配，不做模型语义评审、不预演第二遍；
 * 只有规则判为「询问」且当前是交互场景时，才向用户确认。
 */
export async function 判定并放行(输入: 规则输入): Promise<规则放行结果> {
  const 目标们 = 提取目标(输入.参数, 输入.工作目录, 输入.工具)
  const 动作: 安全动作 = {
    工具: 输入.工具,
    类别: 类别(输入.工具, 输入.参数, 输入.参数文本),
    目标: 目标们,
    说明: 说明(输入.工具, 类别(输入.工具, 输入.参数, 输入.参数文本), 目标们, 命令文本(输入.参数), 输入.参数)
  }
  const 初判 = 规则判定(输入, 动作, 目标们)
  let 结果: 规则放行结果
  if (初判.判定 === '允许') {
    结果 = 允许(动作, 初判.规则, 初判.原因)
  } else if (初判.判定 === '拒绝') {
    结果 = 拒绝(动作, 初判.规则, 初判.原因)
  } else {
    if (输入.场景 !== '交互') {
      结果 = 拒绝(动作, `${初判.规则}-无人值守`, '当前场景没有用户可以确认，按拒绝处理')
    } else {
      const 答复 = await 请求用户确认({
        类型: '安全',
        标题: '需要你确认这次操作',
        说明: 动作.说明,
        风险: 初判.原因,
        动作,
        可拒绝: true,
        可记住: 初判.可记住,
        会话id: 输入.会话id
      })
      if (!答复.同意) {
        结果 = 拒绝(动作, `${初判.规则}-用户拒绝`, 答复.原因 || '你拒绝了这次操作')
      } else {
        if (初判.可记住 && 答复.范围 === '本任务') 记票据(输入, 动作.类别 === '写入' ? '工作区写入' : 初判.规则)
        结果 = 允许(动作, 初判.规则, '用户已放行', 初判.临时根)
        if (动作.类别 === '联网' && 初判.规则 === '联网-本机或内网') 结果.允许内网 = true
      }
    }
  }
  写审计(输入, 动作, 结果)
  return 结果
}

/** 清除某个会话的任务票据；停止会话时调用，避免下一轮沿用 */
export function 清除会话票据(会话id: string): void {
  for (const 键 of [...任务票据.keys()]) {
    if (键.startsWith(`${会话id}${'\u0000'}`)) 任务票据.delete(键)
  }
}
