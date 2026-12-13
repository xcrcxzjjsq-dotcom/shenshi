/**
 * 外部语言服务器（LSP）适配层。
 *
 * 这里只做“把标准 LSP 的文本能力翻译成神识现有编码类型”这一层：
 * - 优先读取工作区 `.神识/lsp.json`；没有配置时自动发现 PATH 中的常见服务器；
 * - 使用 stdio + Content-Length 帧，不依赖第三方 LSP 客户端；
 * - 悬停、补全、定义、诊断走同一套请求/响应；
 * - TypeScript/JavaScript 仍优先走现有 TS7 语义服务，本层只服务其它扩展名。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { 编码补全项, 编码语义位置, 编码LSP动作, 编码LSP结果, 编码LSP状态, 编码重命名结果 } from '../../共享/符号图'
import { 广播全部 } from '../基础/事件总线'

export interface LSP服务器配置 {
  扩展: string[]
  命令: string
  参数?: string[]
  语言?: string
  /** 配置来源：工作区 lsp.json 或本机 PATH 自动发现 */
  来源?: '配置' | '自动'
}

interface 响应包 {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message?: string }
}

interface 待响应 {
  完成: (值: unknown) => void
  失败: (错误: Error) => void
  定时: NodeJS.Timeout
}

const 最大配置数 = 20
const 请求超时 = 8000
const 诊断上限 = 300

/** 两个工作区根是否指向同一目录；Windows 路径大小写不敏感 */
function 同根(甲: string, 乙: string): boolean {
  const 规整 = (值: string) => {
    const 绝对 = path.resolve(值).replace(/\//g, '\\').replace(/\\+$/, '')
    return process.platform === 'win32' ? 绝对.toLowerCase() : 绝对
  }
  return 规整(甲) === 规整(乙)
}

/** 读取一个 LSP 配置 JSON；格式与工作区 `.神识/lsp.json` 相同 */
export function 读取LSP配置文件(文件: string): LSP服务器配置[] {
  if (!fs.existsSync(文件)) return []
  try {
    const 原始 = JSON.parse(fs.readFileSync(文件, 'utf8')) as unknown
    const 列表 = Array.isArray(原始)
      ? 原始
      : 原始 && typeof 原始 === 'object' && Array.isArray((原始 as { 服务器?: unknown }).服务器)
        ? (原始 as { 服务器: unknown[] }).服务器
        : []
    const 结果: LSP服务器配置[] = []
    for (const 项 of 列表.slice(0, 最大配置数)) {
      if (!项 || typeof 项 !== 'object') continue
      const 记录 = 项 as Record<string, unknown>
      const 命令 = String(记录.命令 || '').trim()
      const 扩展 = Array.isArray(记录.扩展)
        ? 记录.扩展.map((值) => String(值).trim().toLowerCase()).filter((值) => /^\.[a-z0-9]+$/i.test(值))
        : []
      if (!命令 || !扩展.length) continue
      if (/[\r\n"]/.test(命令)) continue
      const 参数 = Array.isArray(记录.参数) ? 记录.参数.map((值) => String(值)).slice(0, 40) : undefined
      // 批处理启动会把这些参数交给 cmd.exe；含换行或双引号的参数无法安全引用。
      if (参数?.some((值) => /[\r\n"]/.test(值))) continue
      const 语言 = String(记录.语言 || '').trim().slice(0, 80)
      结果.push({ 命令, 扩展, ...(参数 ? { 参数 } : {}), ...(语言 ? { 语言 } : {}), 来源: '配置' })
    }
    return 结果
  } catch {
    return []
  }
}

function 读配置(根: string): LSP服务器配置[] {
  return 读取LSP配置文件(path.join(根, '.神识', 'lsp.json'))
}

/** 只返回工作区显式配置，供“启动命令确认”判断；不含 PATH 自动发现 */
export function 读取LSP配置(根: string): LSP服务器配置[] {
  return 读配置(根)
}

const 自动候选: Array<{ 名称: string; 扩展: string[]; 命令们: string[]; 参数?: string[]; 语言?: string }> = [
  { 名称: 'Python', 扩展: ['.py'], 命令们: ['pyright-langserver', 'basedpyright-langserver'], 参数: ['--stdio'], 语言: 'python' },
  { 名称: 'Go', 扩展: ['.go'], 命令们: ['gopls'], 语言: 'go' },
  { 名称: 'Rust', 扩展: ['.rs'], 命令们: ['rust-analyzer'], 语言: 'rust' },
  { 名称: 'C / C++', 扩展: ['.c', '.h', '.cc', '.cpp', '.cxx', '.hpp'], 命令们: ['clangd'], 语言: 'cpp' },
  { 名称: 'Lua', 扩展: ['.lua'], 命令们: ['lua-language-server'], 语言: 'lua' },
  { 名称: 'Ruby', 扩展: ['.rb'], 命令们: ['solargraph'], 参数: ['stdio'], 语言: 'ruby' },
  { 名称: 'Shell', 扩展: ['.sh', '.bash'], 命令们: ['bash-language-server'], 参数: ['start'], 语言: 'shellscript' }
]

function 查找命令(候选们: string[]): string | null {
  const 路径们 = String(process.env.PATH || process.env.Path || '')
    .split(path.delimiter)
    .filter(Boolean)
  const 后缀们 = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  for (const 候选 of 候选们) {
    if (path.isAbsolute(候选)) {
      try {
        if (fs.statSync(候选).isFile()) return 候选
      } catch {
        // 继续尝试下一个候选
      }
      continue
    }
    for (const 目录 of 路径们) {
      for (const 后缀 of 后缀们) {
        const 文件 = path.join(目录, 候选 + 后缀)
        try {
          if (fs.statSync(文件).isFile()) return 文件
        } catch {
          // 当前目录没有这个命令
        }
      }
    }
  }
  return null
}

const 自动配置缓存 = new Map<string, LSP服务器配置 | null>()

function 自动配置(根: string, 文件: string): LSP服务器配置 | null {
  const 扩展 = path.extname(文件).toLowerCase()
  const 键 = `${根}\0${扩展}`
  if (自动配置缓存.has(键)) return 自动配置缓存.get(键) ?? null
  const 候选 = 自动候选.find((项) => 项.扩展.includes(扩展))
  const 命令 = 候选 ? 查找命令(候选.命令们) : null
  const 配置 = 候选 && 命令
    ? {
        扩展: 候选.扩展,
        命令,
        参数: 候选.参数,
        语言: 候选.语言,
        来源: '自动' as const
      }
    : null
  自动配置缓存.set(键, 配置)
  return 配置
}

function 选择配置(根: string, 文件: string, 用户配置: LSP服务器配置[] = []): LSP服务器配置 | null {
  const 扩展 = path.extname(文件).toLowerCase()
  const 显式 = 读配置(根).find((项) => 项.扩展.includes(扩展))
  if (显式) return { ...显式, 来源: '配置' }
  const 自定义 = 用户配置.find((项) => 项.扩展.includes(扩展))
  if (自定义) return { ...自定义, 来源: '配置' }
  return 自动配置(根, 文件)
}

/** 用户更换语言服务器后清掉 PATH 自动发现缓存，下次查询重新检测 */
export function 刷新LSP配置缓存(): void {
  自动配置缓存.clear()
}

/** 编码页「语言服务」面板：列出内置支持的每种语言当前会用哪个服务器 */
export function 读取LSP状态(根: string, 用户配置: LSP服务器配置[] = []): 编码LSP状态[] {
  const 工作区根 = 根 ? path.resolve(根) : ''
  const 工作区配置 = 工作区根 ? 读配置(工作区根) : []
  return 自动候选.map((候选) => {
    const 显式 = 工作区配置.find((项) => 项.扩展.some((扩展) => 候选.扩展.includes(扩展)))
    const 自定义 = 用户配置.find((项) => 项.扩展.some((扩展) => 候选.扩展.includes(扩展)))
    const 命中 = 显式 || 自定义
    if (命中) {
      const 可用 = 查找命令([命中.命令]) !== null
      return {
        语言: 候选.语言 || 候选.名称,
        名称: 候选.名称,
        扩展: 候选.扩展,
        已找到: 可用,
        命令: 命中.命令,
        参数: 命中.参数 || [],
        来源: 显式 ? '工作区' : '自定义',
        说明: 可用 ? '已配置，打开对应文件时启动' : '配置的命令不存在，请重新选择'
      }
    }
    const 命令 = 查找命令(候选.命令们)
    return {
      语言: 候选.语言 || 候选.名称,
      名称: 候选.名称,
      扩展: 候选.扩展,
      已找到: Boolean(命令),
      命令: 命令 || 候选.命令们.join(' / '),
      参数: 候选.参数 || [],
      来源: 命令 ? 'PATH' : '未找到',
      说明: 命令 ? '已从 PATH 自动发现' : '未检测到，可手动选择可执行文件或加入 PATH'
    }
  })
}

/** 写入用户级 LSP 配置；只支持应用内置的语言和扩展，避免保存任意命令 */
export function 保存用户LSP配置(
  文件: string,
  扩展: string[],
  命令: string,
  参数: string[],
  语言: string
): void {
  const 目标扩展 = 扩展.map((值) => String(值).trim().toLowerCase()).filter((值) => /^\.[a-z0-9]+$/i.test(值))
  if (!目标扩展.length) throw new Error('没有可配置的文件扩展名')
  const 清理命令 = String(命令 || '').trim()
  if (!清理命令 || /[\r\n"]/.test(清理命令)) throw new Error('语言服务器路径不合法')
  if (!fs.existsSync(清理命令) || !fs.statSync(清理命令).isFile()) throw new Error('语言服务器文件不存在')
  const 清理参数 = 参数.map((值) => String(值)).slice(0, 40)
  if (清理参数.some((值) => /[\r\n"]/.test(值))) throw new Error('语言服务器参数不合法')
  const 已有 = 读取LSP配置文件(文件).filter((项) => !项.扩展.some((值) => 目标扩展.includes(值)))
  已有.push({ 命令: 清理命令, 扩展: 目标扩展, ...(清理参数.length ? { 参数: 清理参数 } : {}), 语言 })
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  fs.writeFileSync(文件, JSON.stringify({ 服务器: 已有.slice(0, 最大配置数) }, null, 2), 'utf8')
  刷新LSP配置缓存()
}

/** 删除某个语言的自定义路径，回到工作区配置或 PATH 自动发现 */
export function 清除用户LSP配置(文件: string, 扩展: string[]): void {
  const 目标 = 扩展.map((值) => String(值).trim().toLowerCase())
  const 剩余 = 读取LSP配置文件(文件).filter((项) => !项.扩展.some((值) => 目标.includes(值)))
  fs.mkdirSync(path.dirname(文件), { recursive: true })
  fs.writeFileSync(文件, JSON.stringify({ 服务器: 剩余 }, null, 2), 'utf8')
  刷新LSP配置缓存()
}

function 语言标识(配置: LSP服务器配置, 文件: string): string {
  if (配置.语言) return 配置.语言
  const 扩展 = path.extname(文件).toLowerCase()
  const 表: Record<string, string> = {
    '.py': 'python',
    '.rs': 'rust',
    '.go': 'go',
    '.java': 'java',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.cc': 'cpp',
    '.cs': 'csharp',
    '.rb': 'ruby',
    '.php': 'php',
    '.lua': 'lua',
    '.sh': 'shellscript',
    '.vue': 'vue',
    '.svelte': 'svelte'
  }
  return 表[扩展] || 扩展.replace(/^\./, '') || 'plaintext'
}

function 转文本(值: unknown): string {
  if (typeof 值 === 'string') return 值
  if (Array.isArray(值)) return 值.map((项) => 转文本(项)).filter(Boolean).join('\n')
  if (值 && typeof 值 === 'object') {
    const 记录 = 值 as Record<string, unknown>
    if (typeof 记录.value === 'string') return 记录.value
    if (typeof 记录.newText === 'string') return 记录.newText
    if (typeof 记录.label === 'string') return 记录.label
  }
  return ''
}

function 去HTML(文本: string): string {
  return 文本
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r\n/g, '\n')
    .trim()
}

/** LSP 悬停常返回 Markdown；编辑器提示卡是纯文本，去掉标记但保留正文 */
function 去Markdown(文本: string): string {
  return 文本
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim()
}

function 补全种类(值: unknown): string {
  const 数字 = Number(值)
  const 表: Record<number, string> = {
    2: '方法',
    3: '函数',
    4: '构造函数',
    5: '字段',
    6: '变量',
    7: '类',
    8: '接口',
    9: '模块',
    10: '属性',
    13: '枚举',
    14: '关键字',
    15: '代码片段',
    21: '常量',
    22: '结构体',
    23: '事件',
    24: '运算符',
    25: '类型参数'
  }
  return 表[数字] || '符号'
}

function 转补全(值: unknown): 编码补全项[] {
  const 列表 = Array.isArray(值)
    ? 值
    : 值 && typeof 值 === 'object' && Array.isArray((值 as { items?: unknown[] }).items)
      ? (值 as { items: unknown[] }).items
      : []
  const 结果: 编码补全项[] = []
  const 已见 = new Set<string>()
  for (const 项 of 列表.slice(0, 300)) {
    if (!项 || typeof 项 !== 'object') continue
    const 记录 = 项 as Record<string, unknown>
    const 名称 = String(记录.label || '').trim()
    if (!名称 || 已见.has(名称)) continue
    已见.add(名称)
    const 详情 = 转文本(记录.detail || 记录.documentation).slice(0, 160)
    const 插入文本 = 转文本(记录.insertText || 记录.textEdit).slice(0, 400)
    结果.push({
      名称,
      种类: 补全种类(记录.kind),
      ...(详情 ? { 详情 } : {}),
      ...(插入文本 ? { 插入文本 } : {})
    })
    if (结果.length >= 200) break
  }
  return 结果
}

function 转位置(根: string, 值: unknown): 编码语义位置[] {
  const 列表 = Array.isArray(值) ? 值 : 值 ? [值] : []
  const 结果: 编码语义位置[] = []
  const 已见 = new Set<string>()
  for (const 项 of 列表.slice(0, 100)) {
    if (!项 || typeof 项 !== 'object') continue
    const 记录 = 项 as Record<string, unknown>
    const 目标 = 记录.targetUri || 记录.uri
    const 范围 = (记录.targetSelectionRange || 记录.range) as { start?: { line?: number; character?: number } } | undefined
    if (typeof 目标 !== 'string' || !范围?.start) continue
    let 文件 = ''
    try {
      文件 = decodeURIComponent(new URL(目标).pathname).replace(/^\/([A-Za-z]:)/, '$1')
    } catch {
      continue
    }
    if (!文件) continue
    const 相对 = path.relative(根, 文件).replace(/\\/g, '/')
    if (!相对 || 相对.startsWith('..') || path.isAbsolute(相对)) continue
    const 行 = Number(范围.start.line) + 1
    const 列 = Number(范围.start.character) + 1
    if (!Number.isFinite(行) || !Number.isFinite(列) || 行 < 1 || 列 < 1) continue
    const 键 = `${相对}:${行}:${列}`
    if (已见.has(键)) continue
    已见.add(键)
    let 预览 = ''
    try {
      const 文本 = fs.readFileSync(path.join(根, 相对), 'utf8').split(/\r?\n/)
      预览 = String(文本[行 - 1] || '').trim().slice(0, 120)
    } catch {
      // 目标文件读不到时保留位置，不伪造预览
    }
    结果.push({ 路径: 相对, 行, 列, 预览 })
  }
  return 结果
}

interface LSP文本编辑 {
  范围: { 开始行: number; 开始列: number; 结束行: number; 结束列: number }
  新文本: string
}

/** LSP 的 Position 是 0 基、UTF-16 代码单元；这里转成 JavaScript 字符串偏移 */
function 位置转偏移(文本: string, 行: number, 列: number): number {
  const 行号 = Math.floor(Number(行))
  const 列号 = Math.floor(Number(列))
  if (!Number.isFinite(行号) || !Number.isFinite(列号) || 行号 < 0 || 列号 < 0) return -1
  let 偏移 = 0
  let 当前行 = 0
  while (当前行 < 行号) {
    const 换行 = 文本.indexOf('\n', 偏移)
    if (换行 < 0) return -1
    偏移 = 换行 + 1
    当前行 += 1
  }
  const 行尾 = 文本.indexOf('\n', 偏移)
  const 结束 = 行尾 < 0 ? 文本.length : 行尾
  const 列偏移 = 偏移 + 列号
  return 列偏移 <= 结束 ? 列偏移 : -1
}

function 读LSP文本编辑(值: unknown): LSP文本编辑[] {
  const 列表 = Array.isArray(值) ? 值 : []
  const 结果: LSP文本编辑[] = []
  for (const 项 of 列表) {
    if (!项 || typeof 项 !== 'object') continue
    const 记录 = 项 as Record<string, unknown>
    const 范围 = 记录.range as { start?: { line?: number; character?: number }; end?: { line?: number; character?: number } } | undefined
    if (!范围?.start || !范围.end) continue
    const 开始行 = Number(范围.start.line)
    const 开始列 = Number(范围.start.character)
    const 结束行 = Number(范围.end.line)
    const 结束列 = Number(范围.end.character)
    if (![开始行, 开始列, 结束行, 结束列].every((值) => Number.isFinite(值))) continue
    结果.push({ 范围: { 开始行, 开始列, 结束行, 结束列 }, 新文本: String(记录.newText ?? '') })
  }
  return 结果
}

/** 只接受纯文本 WorkspaceEdit；文件重命名/创建/删除交给用户手动处理，避免误改目录结构 */
function 收集LSP编辑(
  根: string,
  值: unknown
): { ok: true; 编辑: Map<string, LSP文本编辑[]> } | { ok: false; 错误: string } {
  const 编辑 = new Map<string, LSP文本编辑[]>()
  let 总数 = 0
  const 加入 = (uri: unknown, 原始编辑: unknown) => {
    if (typeof uri !== 'string') return
    let 文件 = ''
    try {
      文件 = decodeURIComponent(new URL(uri).pathname).replace(/^\/([A-Za-z]:)/, '$1')
    } catch {
      return
    }
    const 相对 = path.relative(根, path.resolve(文件)).replace(/\\/g, '/')
    if (!相对 || 相对.startsWith('..') || path.isAbsolute(相对)) {
      throw new Error('语言服务器返回了工作区外的修改，已取消')
    }
    const 项 = 读LSP文本编辑(原始编辑)
    总数 += 项.length
    if (总数 > 5000) throw new Error('语言服务器返回的修改过多，已取消')
    const 已有 = 编辑.get(相对) || []
    已有.push(...项)
    编辑.set(相对, 已有)
  }
  try {
    if (!值 || typeof 值 !== 'object') return { ok: false, 错误: '语言服务器没有返回可执行的修改' }
    const 记录 = 值 as Record<string, unknown>
    if (记录.changes && typeof 记录.changes === 'object' && !Array.isArray(记录.changes)) {
      for (const [uri, 项] of Object.entries(记录.changes as Record<string, unknown>)) 加入(uri, 项)
    }
    if (Array.isArray(记录.documentChanges)) {
      for (const 项 of 记录.documentChanges) {
        if (!项 || typeof 项 !== 'object') continue
        const 变更 = 项 as Record<string, unknown>
        if (变更.kind) return { ok: false, 错误: '语言服务器要求重命名或增删文件，已取消；请手动处理文件操作' }
        const 文档 = 变更.textDocument as { uri?: unknown } | undefined
        加入(文档?.uri, 变更.edits)
      }
    }
    if (!编辑.size || 总数 === 0) return { ok: false, 错误: '语言服务器没有返回可写入的修改' }
    return { ok: true, 编辑 }
  } catch (错误) {
    return { ok: false, 错误: 错误 instanceof Error ? 错误.message : '语言服务器返回的修改不合法' }
  }
}

export async function 重命名LSP符号(
  根: string,
  相对: string,
  行: number,
  列: number,
  新名称输入: unknown,
  用户配置: LSP服务器配置[] = []
): Promise<编码重命名结果> {
  const 新名称 = String(新名称输入 ?? '').trim()
  const 基础: 编码重命名结果 = { ok: false, 说明: '', 旧名称: '', 新名称, 修改: [], 错误: '' }
  if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(新名称)) {
    return { ...基础, 说明: '新名称不是合法标识符', 错误: '新名称不是合法标识符' }
  }
  if (!根) return { ...基础, 说明: '尚未选择编码工作区', 错误: '尚未选择编码工作区' }
  const 工作区根 = path.resolve(根)
  const 文件 = path.resolve(工作区根, String(相对 ?? ''))
  const 相对文件 = path.relative(工作区根, 文件)
  if (!相对文件 || 相对文件.startsWith('..') || path.isAbsolute(相对文件)) {
    return { ...基础, 说明: '文件不在当前编码工作区内', 错误: '文件不在当前编码工作区内' }
  }
  const 配置 = 选择配置(工作区根, 文件, 用户配置)
  if (!配置) return { ...基础, 说明: '这个扩展名没有配置语言服务器', 错误: '这个扩展名没有配置语言服务器' }
  const 行号 = Math.floor(Number(行))
  const 列号 = Math.floor(Number(列))
  if (!Number.isFinite(行号) || !Number.isFinite(列号) || 行号 < 1 || 列号 < 1) {
    return { ...基础, 说明: '光标位置不合法', 错误: '光标位置不合法' }
  }
  let 原文 = ''
  try {
    原文 = fs.readFileSync(文件, 'utf8')
  } catch {
    return { ...基础, 说明: '文件不存在或无法读取', 错误: '文件不存在或无法读取' }
  }
  try {
    const 客户端 = 取客户端(工作区根, 配置)
    await 客户端.初始化()
    await 客户端.同步文档(文件, 原文)
    const 偏移 = 位置转偏移(原文, 行号 - 1, 列号 - 1)
    const 旧名称 = 偏移 >= 0 ? (原文.slice(偏移).match(/^[\p{L}_$][\p{L}\p{N}_$]*/u)?.[0] || '') : ''
    const 结果 = await 客户端.请求('textDocument/rename', {
      textDocument: { uri: pathToFileURL(文件).href },
      position: { line: 行号 - 1, character: 列号 - 1 },
      newName: 新名称
    })
    const 收集 = 收集LSP编辑(工作区根, 结果)
    if (!收集.ok) return { ...基础, 旧名称, 说明: 收集.错误, 错误: 收集.错误 }
    const 计划: Array<{ 文件: string; 相对: string; 原文: string; 新文: string; 替换数: number }> = []
    for (const [相对路径值, 编辑们] of 收集.编辑) {
      const 目标 = path.resolve(工作区根, 相对路径值)
      let 文本 = ''
      try {
        文本 = 目标 === 文件 ? 原文 : fs.readFileSync(目标, 'utf8')
      } catch {
        return { ...基础, 旧名称, 说明: `无法读取 ${相对路径值}，已取消`, 错误: `无法读取 ${相对路径值}` }
      }
      const 已用 = new Set<string>()
      const 区间们: Array<{ 开始: number; 结束: number; 新文本: string }> = []
      for (const 编辑 of 编辑们) {
        const 开始 = 位置转偏移(文本, 编辑.范围.开始行, 编辑.范围.开始列)
        const 结束 = 位置转偏移(文本, 编辑.范围.结束行, 编辑.范围.结束列)
        if (开始 < 0 || 结束 < 开始 || 结束 > 文本.length) {
          return { ...基础, 旧名称, 说明: `语言服务器返回了越界修改（${相对路径值}），已取消`, 错误: '修改范围越界' }
        }
        const 键 = `${开始}:${结束}`
        if (已用.has(键)) continue
        已用.add(键)
        区间们.push({ 开始, 结束, 新文本: 编辑.新文本 })
      }
      if (!区间们.length) continue
      let 新文 = 文本
      for (const 区间 of [...区间们].sort((甲, 乙) => 乙.开始 - 甲.开始)) {
        新文 = 新文.slice(0, 区间.开始) + 区间.新文本 + 新文.slice(区间.结束)
      }
      if (新文 !== 文本) 计划.push({ 文件: 目标, 相对: 相对路径值, 原文: 文本, 新文, 替换数: 区间们.length })
    }
    if (!计划.length) return { ...基础, 旧名称, 说明: '没有可写入的重命名位置', 错误: '没有可写入的重命名位置' }
    const 已写: Array<{ 文件: string; 原文: string }> = []
    try {
      for (const 项 of 计划) {
        fs.writeFileSync(项.文件, 项.新文, 'utf8')
        已写.push({ 文件: 项.文件, 原文: 项.原文 })
      }
    } catch (错误) {
      for (const 项 of 已写.reverse()) {
        try {
          fs.writeFileSync(项.文件, 项.原文, 'utf8')
        } catch {
          // 回滚失败时保留原始错误；调用方会看到未完成状态
        }
      }
      throw 错误
    }
    return {
      ...基础,
      ok: true,
      旧名称,
      说明: `LSP 重命名完成：${计划.reduce((和, 项) => 和 + 项.替换数, 0)} 处，${计划.length} 个文件`,
      修改: 计划.map((项) => ({ 路径: 项.相对, 替换数: 项.替换数 }))
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '语言服务器重命名失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}


class LSP客户端 {
  private 进程: ChildProcessWithoutNullStreams
  private 缓冲 = Buffer.alloc(0)
  private 序号 = 1
  private 待响应 = new Map<number, 待响应>()
  private 已打开 = new Set<string>()
  private 版本 = new Map<string, number>()
  private 诊断 = new Map<string, Array<{ 行: number; 列: number; 严重度: '错误' | '警告' | '建议' | '信息'; 代码: number; 消息: string }>>()
  private 关闭中 = false
  private 已初始化 = false
  private 初始化中: Promise<void> | null = null
  private 退出回调: (() => void) | null = null

  constructor(
    private 根: string,
    private 配置: LSP服务器配置,
    进程: ChildProcessWithoutNullStreams
  ) {
    this.进程 = 进程
    进程.stdout.on('data', (块: Buffer) => this.收数据(块))
    进程.stderr.on('data', () => {
      // 语言服务器的 stderr 可能包含启动诊断；不把它当协议错误回显给用户
    })
    进程.on('exit', () => {
      if (this.关闭中) return
      this.退出回调?.()
      for (const [id, 待] of this.待响应) {
        clearTimeout(待.定时)
        待.失败(new Error('语言服务器已退出'))
        this.待响应.delete(id)
      }
    })
  }

  设退出回调(回调: () => void): void {
    this.退出回调 = 回调
  }

  /** 供运行时快照读取；不暴露进程句柄 */
  取根(): string {
    return this.根
  }

  取命令(): string {
    return this.配置.命令
  }

  取扩展(): string[] {
    return [...this.配置.扩展]
  }

  /** 进程已经退出或正在关闭时，不再算作可用运行时 */
  是否存活(): boolean {
    return !this.关闭中 && this.进程.exitCode === null && this.进程.signalCode === null
  }

  async 初始化(): Promise<void> {
    if (this.已初始化) return
    if (this.初始化中) return this.初始化中
    this.初始化中 = (async () => {
      const 根地址 = pathToFileURL(this.根).href
      await this.请求('initialize', {
        processId: process.pid,
        rootUri: 根地址,
        workspaceFolders: [{ uri: 根地址, name: path.basename(this.根) }],
        capabilities: {
          textDocument: {
            hover: { contentFormat: ['markdown', 'plaintext'] },
            completion: { completionItem: { snippetSupport: false } },
            definition: { linkSupport: true },
            publishDiagnostics: {}
          }
        }
      })
      this.通知('initialized', {})
      this.已初始化 = true
    })().finally(() => {
      this.初始化中 = null
    })
    return this.初始化中
  }

  private 收数据(块: Buffer): void {
    this.缓冲 = Buffer.concat([this.缓冲, 块])
    for (;;) {
      const 分隔 = this.缓冲.indexOf('\r\n\r\n')
      if (分隔 < 0) return
      const 头 = this.缓冲.subarray(0, 分隔).toString('ascii')
      const 长度匹配 = 头.match(/Content-Length:\s*(\d+)/i)
      if (!长度匹配) {
        this.缓冲 = this.缓冲.subarray(分隔 + 4)
        continue
      }
      const 长度 = Number(长度匹配[1])
      const 起点 = 分隔 + 4
      if (this.缓冲.length < 起点 + 长度) return
      const 体 = this.缓冲.subarray(起点, 起点 + 长度).toString('utf8')
      this.缓冲 = this.缓冲.subarray(起点 + 长度)
      try {
        this.处理包(JSON.parse(体) as 响应包)
      } catch {
        // 单帧坏掉不拖垮整个会话
      }
    }
  }

  private 处理包(包: 响应包): void {
    if (包.id !== undefined && this.待响应.has(Number(包.id))) {
      const 待 = this.待响应.get(Number(包.id))
      if (!待) return
      clearTimeout(待.定时)
      this.待响应.delete(Number(包.id))
      if (包.error) 待.失败(new Error(String(包.error.message || '语言服务器返回错误')))
      else 待.完成(包.result)
      return
    }
    if (包.method === 'textDocument/publishDiagnostics' && 包.params) {
      const 参数 = 包.params as { uri?: string; diagnostics?: unknown[] }
      if (!参数.uri) return
      let 文件 = ''
      try {
        文件 = decodeURIComponent(new URL(参数.uri).pathname).replace(/^\/([A-Za-z]:)/, '$1')
      } catch {
        return
      }
      const 相对 = path.relative(this.根, 文件).replace(/\\/g, '/')
      if (!相对 || 相对.startsWith('..') || path.isAbsolute(相对)) return
      const 列表 = Array.isArray(参数.diagnostics) ? 参数.diagnostics : []
      this.诊断.set(相对, 列表.slice(0, 诊断上限).map((项) => {
        const 记录 = (项 || {}) as Record<string, unknown>
        const 范围 = (记录.range || {}) as { start?: { line?: number; character?: number } }
        const 严重度数字 = Number(记录.severity)
        return {
          行: Number(范围.start?.line || 0) + 1,
          列: Number(范围.start?.character || 0) + 1,
          严重度: 严重度数字 === 1 ? '错误' : 严重度数字 === 2 ? '警告' : 严重度数字 === 3 ? '建议' : '信息',
          代码: Number(记录.code) || 0,
          消息: String(转文本(记录.message) || '语言服务器诊断').slice(0, 600)
        }
      }))
    }
  }

  请求(方法: string, 参数: unknown): Promise<unknown> {
    if (this.关闭中) return Promise.reject(new Error('语言服务器已关闭'))
    const id = this.序号++
    return new Promise((完成, 失败) => {
      const 定时 = setTimeout(() => {
        this.待响应.delete(id)
        失败(new Error(`语言服务器请求超时：${方法}`))
      }, 请求超时)
      this.待响应.set(id, { 完成, 失败, 定时 })
      this.写({ jsonrpc: '2.0', id, method: 方法, params: 参数 })
    })
  }

  通知(方法: string, 参数: unknown): void {
    if (this.关闭中) return
    this.写({ jsonrpc: '2.0', method: 方法, params: 参数 })
  }

  private 写(包: unknown): void {
    try {
      const 体 = Buffer.from(JSON.stringify(包), 'utf8')
      this.进程.stdin.write(`Content-Length: ${体.length}\r\n\r\n`)
      this.进程.stdin.write(体)
    } catch {
      // 子进程已退出时写失败，调用方会收到请求超时或退出错误
    }
  }

  async 同步文档(文件: string, 内容: string): Promise<void> {
    const uri = pathToFileURL(文件).href
    if (!this.已打开.has(uri)) {
      this.已打开.add(uri)
      this.版本.set(uri, 1)
      this.通知('textDocument/didOpen', {
        textDocument: { uri, languageId: 语言标识(this.配置, 文件), version: 1, text: 内容 }
      })
      return
    }
    const 版本 = (this.版本.get(uri) || 1) + 1
    this.版本.set(uri, 版本)
    this.通知('textDocument/didChange', {
      textDocument: { uri, version: 版本 },
      contentChanges: [{ text: 内容 }]
    })
  }

  取诊断(相对: string) {
    return this.诊断.get(相对) || []
  }

  async 关闭(): Promise<void> {
    if (this.关闭中) return
    try {
      await this.请求('shutdown', null)
      this.通知('exit', null)
    } catch {
      // 服务器不支持优雅关闭时直接结束进程
    }
    this.关闭中 = true
    for (const [id, 待] of this.待响应) {
      clearTimeout(待.定时)
      待.失败(new Error('语言服务器已关闭'))
      this.待响应.delete(id)
    }
    setTimeout(() => {
      const 进程号 = this.进程.pid
      if (process.platform === 'win32' && 进程号) {
        try {
          spawn('taskkill', ['/pid', String(进程号), '/T', '/F'], { windowsHide: true }).on('error', () => {
            //
          })
        } catch {
          try {
            this.进程.kill()
          } catch {
            // 进程可能已经退出
          }
        }
        return
      }
      try {
        this.进程.kill()
      } catch {
        // 进程可能已经退出
      }
    }, 300)
  }
}

const 客户端缓存 = new Map<string, LSP客户端>()

function 取客户端(根: string, 配置: LSP服务器配置): LSP客户端 {
  const 键 = `${根}\0${配置.命令}\0${(配置.参数 || []).join('\0')}`
  const 已有 = 客户端缓存.get(键)
  if (已有) return 已有
  // Windows 下 npm 安装的语言服务器常是 .cmd；交给 shell 启动能让 cmd.exe
  // 处理 .cmd 和 %~dp0，直接 CreateProcess 会报 EINVAL。命令在首次使用时
  // 已经过用户确认；自动发现的命令参数固定，不接受工作区自定义参数。
  const 是批处理 = process.platform === 'win32' && /\.(cmd|bat)$/i.test(配置.命令)
  // 批处理路径和参数用引号包住，兼容含空格的安装目录；两种来源在首次使用
  // 时已让用户看到完整命令。普通 exe 仍直接 spawn，不经过 shell。
  const 启动命令 = 是批处理 ? `"${配置.命令}"` : 配置.命令
  const 启动参数 = 是批处理 ? (配置.参数 || []).map((项) => `"${项}"`) : 配置.参数 || []
  const 进程 = spawn(启动命令, 启动参数, {
    cwd: 根,
    windowsHide: true,
    shell: 是批处理,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const 客户端 = new LSP客户端(根, 配置, 进程)
  客户端.设退出回调(() => {
    if (客户端缓存.get(键) === 客户端) 客户端缓存.delete(键)
    广播全部('运行时:变化', { 键: '编码', 时间: Date.now() })
  })
  客户端缓存.set(键, 客户端)
  广播全部('运行时:变化', { 键: '编码', 时间: Date.now() })
  return 客户端
}

/** 查询配置了 LSP 的非 TS/JS 文件；未配置时返回 ok=false，不伪造语义结果 */
export async function 查询LSP能力(
  根: string,
  相对: string,
  动作: 编码LSP动作,
  行: number,
  列: number,
  内容?: string,
  用户配置: LSP服务器配置[] = []
): Promise<编码LSP结果> {
  const 基础: 编码LSP结果 = {
    ok: false,
    说明: '',
    动作,
    路径: String(相对 ?? ''),
    行: Number(行) || 1,
    列: Number(列) || 1,
    悬停: '',
    补全: [],
    定义: [],
    引用: [],
    诊断: [],
    错误: ''
  }
  if (!根) return { ...基础, 说明: '尚未选择编码工作区', 错误: '尚未选择编码工作区' }
  const 工作区根 = path.resolve(根)
  const 文件 = path.resolve(工作区根, String(相对 ?? ''))
  const 相对文件 = path.relative(工作区根, 文件)
  if (!相对文件 || 相对文件.startsWith('..') || path.isAbsolute(相对文件)) {
    return { ...基础, 说明: '文件不在当前编码工作区内', 错误: '文件不在当前编码工作区内' }
  }
  const 相对键 = 相对文件.replace(/\\/g, '/')
  const 配置 = 选择配置(工作区根, 文件, 用户配置)
  if (!配置) return { ...基础, 说明: '这个扩展名没有配置语言服务器', 错误: '这个扩展名没有配置语言服务器' }
  const 行号 = Math.floor(Number(行))
  const 列号 = Math.floor(Number(列))
  if (!Number.isFinite(行号) || !Number.isFinite(列号) || 行号 < 1 || 列号 < 1) {
    return { ...基础, 说明: '光标位置不合法', 错误: '光标位置不合法' }
  }
  let 文本 = ''
  try {
    文本 = typeof 内容 === 'string' ? 内容 : fs.readFileSync(文件, 'utf8')
  } catch {
    return { ...基础, 说明: '文件不存在或无法读取', 错误: '文件不存在或无法读取' }
  }
  try {
    const 客户端 = 取客户端(工作区根, 配置)
    await 客户端.初始化()
    await 客户端.同步文档(文件, 文本)
    const 位置 = { line: 行号 - 1, character: 列号 - 1 }
    if (动作 === '悬停') {
      const 结果 = (await 客户端.请求('textDocument/hover', { textDocument: { uri: pathToFileURL(文件).href }, position: 位置 })) as
        | { contents?: unknown }
        | null
      const 内容文本 = 去Markdown(去HTML(转文本(结果?.contents)))
      return { ...基础, ok: true, 说明: 内容文本 ? 'LSP 语义悬停' : '当前位置没有可展示的语义信息', 悬停: 内容文本 }
    }
    if (动作 === '补全') {
      const 结果 = await 客户端.请求('textDocument/completion', {
        textDocument: { uri: pathToFileURL(文件).href },
        position: 位置,
        context: { triggerKind: 1 }
      })
      const 项 = 转补全(结果)
      return { ...基础, ok: true, 说明: 项.length ? `LSP 返回 ${项.length} 个补全候选` : 'LSP 没有返回补全候选', 补全: 项 }
    }
    if (动作 === '诊断') {
      // 诊断由服务器异步 publishDiagnostics 推送；首次为空时给一个短暂的发布窗口。
      let 缓存 = 客户端.取诊断(相对键)
      if (!缓存.length) {
        await new Promise((完成) => setTimeout(完成, 300))
        缓存 = 客户端.取诊断(相对键)
      }
      const 项 = 缓存.map((诊断) => ({ ...诊断, 路径: 相对键, 来源: 'LSP' as const }))
      return { ...基础, ok: true, 说明: 项.length ? `LSP 返回 ${项.length} 条诊断` : 'LSP 没有返回诊断', 诊断: 项 }
    }
    const 结果 = await 客户端.请求('textDocument/definition', { textDocument: { uri: pathToFileURL(文件).href }, position: 位置 })
    const 定义 = 转位置(工作区根, 结果)
    let 引用: 编码语义位置[] = []
    try {
      const 引用结果 = await 客户端.请求('textDocument/references', {
        textDocument: { uri: pathToFileURL(文件).href },
        position: 位置,
        context: { includeDeclaration: true }
      })
      引用 = 转位置(工作区根, 引用结果)
    } catch {
      // 一些服务器不支持 references；定义结果仍然返回，不把整次查询判失败。
    }
    const 说明 = 定义.length
      ? `LSP 找到 ${定义.length} 个定义${引用.length ? `、${引用.length} 处引用` : ''}`
      : 引用.length
        ? `LSP 没有找到定义，返回 ${引用.length} 处引用`
        : 'LSP 没有找到定义'
    return { ...基础, ok: true, 说明, 定义, 引用 }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '语言服务器查询失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}

/** 当前存活的语言服务器；只返回可展示的元信息，不暴露子进程句柄 */
export function 读取LSP运行状态(根?: string): { 数量: number; 命令: string[]; 根目录: string[] } {
  const 命令 = new Set<string>()
  const 根目录 = new Set<string>()
  let 数量 = 0
  for (const 客户端 of 客户端缓存.values()) {
    if (!客户端.是否存活()) continue
    if (根 && !同根(客户端.取根(), 根)) continue
    数量 += 1
    命令.add(客户端.取命令())
    根目录.add(客户端.取根())
  }
  return {
    数量,
    命令: [...命令].sort(),
    根目录: [...根目录].sort()
  }
}

/**
 * 关闭语言服务器；传根目录时只关闭该工作区的客户端，不误伤其它会话。
 * 返回实际关闭的数量，便于界面显示真实结果。
 */
export function 关闭LSP服务(根?: string): number {
  let 关闭数 = 0
  for (const [键, 客户端] of [...客户端缓存]) {
    if (根 && !同根(客户端.取根(), 根)) continue
    const 存活 = 客户端.是否存活()
    void 客户端.关闭()
    客户端缓存.delete(键)
    if (存活) 关闭数 += 1
  }
  if (关闭数) 广播全部('运行时:变化', { 键: '编码', 时间: Date.now() })
  return 关闭数
}
