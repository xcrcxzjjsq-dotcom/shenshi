/**
 * 编码工作区的 LSP 语义跳转。
 *
 * TypeScript 7 起官方包不再提供旧版 LanguageService，改用原生 tsgo 的
 * `typescript/unstable/sync` API：建立 snapshot 后，由 checker 直接给出
 * 光标处符号、类型、定义声明和引用节点。这里使用的是 TypeScript 自己的
 * 语义引擎，不是按 import 文本猜测；只对工作区内的 TS/JS/TSX/JSX 生效。
 */
import fs from 'node:fs'
import path from 'node:path'
import { API, CompletionItemKind, DiagnosticCategory, SymbolFlags, type NodeHandle, type Project, type Snapshot } from 'typescript/unstable/sync'
import { getTokenAtPosition } from 'typescript/unstable/ast'
import type {
  编码语义位置,
  编码语义跳转结果,
  编码补全结果,
  编码补全项,
  编码诊断结果,
  编码诊断项,
  编码重命名结果,
  编码悬停结果
} from '../../共享/符号图'
import { 广播全部 } from '../基础/事件总线'

const 支持扩展名 = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'])
const 忽略目录 = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
  'dist-main',
  'dist-renderer',
  '发布包',
  '.skills',
  '__pycache__',
  '.venv',
  'venv',
  '.next',
  '.cache',
  'coverage'
])
const 最多文件 = 4000
const 最大文件字节 = 2 * 1024 * 1024
const 缓存毫秒 = 4000

interface 语义缓存 {
  根: string
  接口: API
  快照: Snapshot
  文件们: string[]
  建立时间: number
  草稿: Map<string, string>
}

let 缓存: 语义缓存 | null = null

function 相对路径(根: string, 文件: string): string {
  return path.relative(根, 文件).replace(/\\/g, '/')
}

/** Windows 下 tsgo 回调可能给 c:/...，本地路径是 C:\...；统一成小写反斜杠键 */
function 路径键(文件: string): string {
  const 绝对 = path.resolve(文件).replace(/\//g, '\\')
  return process.platform === 'win32' ? 绝对.toLowerCase() : 绝对
}

function 在工作区内(根: string, 文件: string): boolean {
  const 相对 = path.relative(根, 文件)
  return Boolean(相对) && !相对.startsWith('..') && !path.isAbsolute(相对)
}

function 扫描文件(根: string): string[] {
  const 结果: string[] = []
  const 队列: Array<{ 目录: string; 深度: number }> = [{ 目录: 根, 深度: 0 }]
  while (队列.length && 结果.length < 最多文件) {
    const 当前 = 队列.shift()
    if (!当前) break
    let 条目: fs.Dirent[]
    try {
      条目 = fs.readdirSync(当前.目录, { withFileTypes: true })
    } catch {
      continue
    }
    for (const 项 of 条目) {
      if (结果.length >= 最多文件) break
      if (项.isSymbolicLink()) continue
      const 绝对 = path.join(当前.目录, 项.name)
      if (项.isDirectory()) {
        if (当前.深度 >= 12 || 忽略目录.has(项.name)) continue
        队列.push({ 目录: 绝对, 深度: 当前.深度 + 1 })
        continue
      }
      if (!项.isFile()) continue
      const 扩展 = path.extname(项.name).toLowerCase()
      if (!支持扩展名.has(扩展)) continue
      try {
        if (fs.statSync(绝对).size > 最大文件字节) continue
      } catch {
        continue
      }
      结果.push(绝对)
    }
  }
  return 结果
}

/**
 * 把 asar 内的可选平台包改到 app.asar.unpacked。
 * tsgo 是独立可执行文件，不能从 asar 内直接 spawn。
 */
function 解析TS7可执行文件(): string | undefined {
  try {
    const 平台包 = `@typescript/typescript-${process.platform}-${process.arch}`
    const 包文件 = require.resolve(`${平台包}/package.json`)
    let 目录 = path.dirname(包文件)
    if (目录.includes('app.asar')) 目录 = 目录.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
    const 可执行 = path.join(目录, 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc')
    return fs.existsSync(可执行) ? 可执行 : undefined
  } catch {
    return undefined
  }
}

function 建立服务(根: string, 草稿: Map<string, string> = new Map()): 语义缓存 {
  const 文件们 = 扫描文件(根)
  const 可执行 = 解析TS7可执行文件()
  const 接口 = new API({
    cwd: 根,
    ...(可执行 ? { tsserverPath: 可执行 } : {}),
    // 查询时把编辑器里的未保存内容交给 tsgo，避免悬停、补全和自动 lint 读取旧磁盘。
    fs: {
      readFile: (文件) => {
        const 键 = 路径键(文件)
        return 草稿.has(键) ? 草稿.get(键) ?? null : undefined
      },
      fileExists: (文件) => {
        const 键 = 路径键(文件)
        return 草稿.has(键) ? true : undefined
      }
    }
  })
  try {
    const 快照 = 接口.updateSnapshot({ openFiles: 文件们.map((文件) => 相对路径(根, 文件)) })
    return { 根, 接口, 快照, 文件们, 建立时间: Date.now(), 草稿 }
  } catch (错误) {
    try {
      接口.close()
    } catch {
      // 建立失败时清理失败不覆盖原始错误
    }
    throw 错误
  }
}

function 取服务(根: string): 语义缓存 {
  if (缓存 && 缓存.根 === 根 && Date.now() - 缓存.建立时间 < 缓存毫秒) return 缓存
  const 草稿 = 缓存 && 缓存.根 === 根 ? 缓存.草稿 : new Map<string, string>()
  if (缓存) 关闭语义服务()
  缓存 = 建立服务(根, 草稿)
  广播全部('运行时:变化', { 键: '编码', 时间: Date.now() })
  return 缓存
}

/**
 * 把当前文件草稿写进虚拟文件系统，并用 fileChanges 增量刷新 snapshot。
 * 只接受工作区内的绝对路径，避免把任意文件内容带进语义项目。
 */
function 应用草稿(会话: 语义缓存, 文件: string, 内容?: string): 语义缓存 {
  if (typeof 内容 !== 'string') return 会话
  const 绝对 = path.resolve(文件)
  if (!在工作区内(会话.根, 绝对) || 内容.length > 最大文件字节) return 会话
  const 键 = 路径键(绝对)
  const 旧 = 会话.草稿.get(键)
  if (旧 === 内容) return 会话
  会话.草稿.set(键, 内容)
  try {
    const 相对 = 相对路径(会话.根, 绝对)
    let 新快照 = 会话.接口.updateSnapshot({
      closeFiles: [相对],
      fileChanges: { changed: [相对] }
    })
    const 重开 = 会话.接口.updateSnapshot({ openFiles: [相对] })
    try { 新快照.dispose() } catch {}
    新快照 = 重开
    const 临时: 语义缓存 = { ...会话, 快照: 新快照 }
    const 项目 = 取项目(临时, 绝对)
    const 源 = 取源文件(项目, 会话.根, 绝对)
    if (源?.text === 内容) {
      const 旧快照 = 会话.快照
      会话.快照 = 新快照
      会话.建立时间 = Date.now()
      try {
        旧快照.dispose()
      } catch {
        // 旧 snapshot 释放失败不影响新快照
      }
      return 会话
    }
    try { 新快照.dispose() } catch {}
    // 某些 tsgo 版本不会在 updateSnapshot 时重新走虚拟文件系统；退回重建，
    // 保证未保存内容一定参与语义计算。
    const 新会话 = 建立服务(会话.根, 会话.草稿)
    try { 会话.快照.dispose() } catch {}
    try { 会话.接口.close() } catch {}
    缓存 = 新会话
    return 新会话
  } catch (错误) {
    if (旧 === undefined) 会话.草稿.delete(键)
    else 会话.草稿.set(键, 旧)
    throw 错误
  }
}


function 取项目(会话: 语义缓存, 文件: string): Project {
  const 项目 =
    会话.快照.getDefaultProjectForFile(文件) ||
    会话.快照.getDefaultProjectForFile(相对路径(会话.根, 文件))
  if (!项目) throw new Error('TypeScript 没有为这个文件建立语义项目')
  return 项目
}

function 取源文件(项目: Project, 根: string, 文件: string) {
  return 项目.program.getSourceFile(文件) || 项目.program.getSourceFile(相对路径(根, 文件))
}

function 取标识(文本: string, 位置: number): string {
  const 左匹配 = 文本.slice(0, 位置).match(/[\p{L}_$][\p{L}\p{N}_$]*$/u)
  const 右匹配 = 文本.slice(位置).match(/^[\p{L}\p{N}_$]*/u)
  if (!左匹配 && !右匹配?.[0]) return ''
  const 开始 = 左匹配 ? 位置 - 左匹配[0].length : 位置
  const 结束 = 位置 + (右匹配?.[0].length ?? 0)
  const 词 = 文本.slice(开始, 结束)
  // 光标落在关键字上时不是可跳转符号；属性名（前面是点）仍按标识符处理。
  if (关键字集.has(词) && !/[.$\p{L}\p{N}_]$/u.test(文本.slice(0, 开始))) return ''
  return 词
}

const 关键字集 = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import',
  'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'var', 'void', 'while', 'with', 'as', 'async', 'await', 'implements', 'interface',
  'let', 'package', 'private', 'protected', 'public', 'static', 'yield', 'type', 'declare',
  'readonly', 'keyof', 'infer', 'is', 'asserts', 'satisfies', 'namespace', 'module', 'from'
])

function 行内预览(文本: string, 行: number): string {
  const 行文本 = 文本.split(/\r?\n/)[Math.max(0, 行 - 1)] ?? ''
  return 行文本.trim().slice(0, 120)
}

function 句柄位置(根: string, 句柄: NodeHandle): 编码语义位置 | null {
  let 节点
  try {
    节点 = 句柄.resolve()
  } catch {
    return null
  }
  if (!节点) return null
  const 源 = 节点.getSourceFile()
  const 文件 = 源.fileName
  if (!在工作区内(根, path.resolve(文件))) return null
  const 起始 = 节点.getStart(源)
  const 位置 = 源.getLineAndCharacterOfPosition(起始)
  const 文本 = 源.text || 读取源文本(文件)
  return {
    路径: 相对路径(根, 文件),
    行: 位置.line + 1,
    列: 位置.character + 1,
    预览: 行内预览(文本, 位置.line + 1)
  }
}

/** TS7 的 RemoteNode 在关键字、注释等非标识符位置会抛错；这类位置按“无符号”处理。 */
function 安全取<T>(任务: () => T, 兜底: T): T {
  try {
    return 任务()
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    if (/RemoteNode|getNodeId|NodeHandle/i.test(文本)) return 兜底
    throw 错误
  }
}

function 去重位置(列表: 编码语义位置[]): 编码语义位置[] {
  const 已见 = new Set<string>()
  return 列表.filter((项) => {
    const 键 = `${项.路径}:${项.行}:${项.列}`
    if (已见.has(键)) return false
    已见.add(键)
    return true
  })
}

function 读取源文本(文件: string): string {
  try {
    return fs.readFileSync(文件, 'utf8')
  } catch {
    return ''
  }
}

/** 查询指定工作区文件行列处的定义和引用；行列从 1 开始 */
export function 查询语义位置(根: string, 相对: string, 行: number, 列: number, 内容?: string): 编码语义跳转结果 {
  const 基础: 编码语义跳转结果 = {
    ok: false,
    说明: '',
    路径: String(相对 ?? ''),
    行: Number(行) || 1,
    列: Number(列) || 1,
    符号: '',
    类型: '',
    定义: [],
    引用: [],
    错误: ''
  }
  if (!根) {
    return { ...基础, 说明: '尚未选择编码工作区', 错误: '尚未选择编码工作区' }
  }
  const 工作区根 = path.resolve(根)
  const 文件 = path.resolve(工作区根, String(相对 ?? ''))
  if (!在工作区内(工作区根, 文件)) {
    return { ...基础, 说明: '文件不在当前编码工作区内', 错误: '文件不在当前编码工作区内' }
  }
  if (!支持扩展名.has(path.extname(文件).toLowerCase())) {
    return {
      ...基础,
      说明: '当前文件不是 TypeScript/JavaScript，暂不支持 LSP 语义跳转',
      错误: '当前文件不是 TypeScript/JavaScript，暂不支持 LSP 语义跳转'
    }
  }
  if (!fs.existsSync(文件) || !fs.statSync(文件).isFile()) {
    return { ...基础, 说明: '文件不存在，请刷新文件树', 错误: '文件不存在，请刷新文件树' }
  }
  const 行号 = Math.floor(Number(行))
  const 列号 = Math.floor(Number(列))
  if (!Number.isFinite(行号) || !Number.isFinite(列号) || 行号 < 1 || 列号 < 1) {
    return { ...基础, 说明: '光标位置不合法', 错误: '光标位置不合法' }
  }

  try {
    const 语义 = 准备语义(工作区根, 文件, 内容)
    const 源文本 = typeof 内容 === 'string' ? 内容 : 读取源文本(文件)
    const 项目 = 取项目(语义, 文件)
    const 源 = 取源文件(项目, 工作区根, 文件)
    if (!源) {
      return { ...基础, 说明: 'TypeScript 语义项目没有加载这个文件', 错误: 'TypeScript 语义项目没有加载这个文件' }
    }
    const 偏移 = 源.getPositionOfLineAndCharacter(行号 - 1, 列号 - 1)
    if (偏移 < 0 || 偏移 > 源文本.length) {
      return { ...基础, 说明: '光标位置超出文件范围', 错误: '光标位置超出文件范围' }
    }
    const 符号 = 取标识(源文本, 偏移)
    const 符号对象 = 安全取(() => 项目.checker.getSymbolAtPosition(文件, 偏移), undefined)
    const 类型对象 = 安全取(() => 项目.checker.getTypeAtPosition(文件, 偏移), undefined)
    const 类型 = 类型对象 ? 项目.checker.typeToString(类型对象).trim().replace(/\s+/g, ' ') : ''

    const 标记 = 安全取(() => getTokenAtPosition(源, 偏移), undefined)
    const 引用组 = 标记
      ? 安全取(() => 项目.checker.getReferencedSymbolsForNode(标记, 偏移) ?? [], [] as ReturnType<typeof 项目.checker.getReferencedSymbolsForNode>)
      : []

    const 定义句柄: NodeHandle[] = []
    if (符号对象) {
      let 目标 = 符号对象
      if ((符号对象.flags & SymbolFlags.Alias) !== 0) {
        try {
          目标 = 项目.checker.getAliasedSymbol(符号对象)
        } catch {
          // 别名目标解析失败时退回别名自身的声明
        }
      }
      for (const 项 of 目标.declarations ?? []) 定义句柄.push(项)
    }
    if (定义句柄.length === 0) {
      for (const 组 of 引用组) 定义句柄.push(组.definition)
    }

    const 定义: 编码语义位置[] = []
    for (const 句柄 of 定义句柄) {
      const 位置 = 句柄位置(工作区根, 句柄)
      if (位置) 定义.push(位置)
    }

    const 引用: 编码语义位置[] = []
    for (const 组 of 引用组) {
      for (const 句柄 of 组.references) {
        const 位置 = 句柄位置(工作区根, 句柄)
        if (位置) 引用.push(位置)
      }
    }

    const 去重定义 = 去重位置(定义)
    const 去重引用 = 去重位置(引用)
    return {
      ...基础,
      ok: true,
      说明: 符号
        ? `已定位 ${符号}：${去重定义.length} 个定义，${去重引用.length} 个引用`
        : `已查询当前位置：${去重定义.length} 个定义，${去重引用.length} 个引用`,
      符号,
      类型,
      定义: 去重定义,
      引用: 去重引用
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '语义查询失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}

function 准备语义(根: string, 文件: string, 内容?: string): 语义缓存 {
  const 会话 = 取服务(根)
  if (typeof 内容 === 'string') return 应用草稿(会话, 文件, 内容)
  // 没有携带草稿的调用（例如重命名）要用磁盘版本，先撤掉之前残留的覆盖。
  if (会话.草稿.has(路径键(文件))) return 应用草稿(会话, 文件, 读取源文本(文件))
  return 会话
}

interface 已打开语义文件 {
  根: string
  文件: string
  项目: Project
  源: NonNullable<ReturnType<Project['program']['getSourceFile']>>
  文本: string
  偏移: number
}

function 打开语义文件(根: string, 相对: string, 行: number, 列: number, 内容?: string): 已打开语义文件 | string {
  if (!根) return '尚未选择编码工作区'
  const 工作区根 = path.resolve(根)
  const 文件 = path.resolve(工作区根, String(相对 ?? ''))
  if (!在工作区内(工作区根, 文件)) return '文件不在当前编码工作区内'
  if (!支持扩展名.has(path.extname(文件).toLowerCase())) return '当前文件不是 TypeScript/JavaScript，暂不支持这项 LSP 能力'
  if (!fs.existsSync(文件) || !fs.statSync(文件).isFile()) return '文件不存在，请刷新文件树'
  if (typeof 内容 === 'string' && 内容.length > 最大文件字节) return '当前文件超过语义查询大小上限'
  const 行号 = Math.floor(Number(行))
  const 列号 = Math.floor(Number(列))
  if (!Number.isFinite(行号) || !Number.isFinite(列号) || 行号 < 1 || 列号 < 1) return '光标位置不合法'
  try {
    const 语义 = 准备语义(工作区根, 文件, 内容)
    const 项目 = 取项目(语义, 文件)
    const 源 = 取源文件(项目, 工作区根, 文件)
    if (!源) return 'TypeScript 语义项目没有加载这个文件'
    const 文本 = typeof 内容 === 'string' ? 内容 : 读取源文本(文件)
    const 偏移 = 源.getPositionOfLineAndCharacter(行号 - 1, 列号 - 1)
    if (偏移 < 0 || 偏移 > 文本.length) return '光标位置超出文件范围'
    return { 根: 工作区根, 文件, 项目, 源, 文本, 偏移 }
  } catch (错误) {
    return 错误 instanceof Error ? 错误.message : '语义服务不可用'
  }
}

function 补全种类(value: CompletionItemKind | undefined): string {
  const 表: Partial<Record<CompletionItemKind, string>> = {
    [CompletionItemKind.Method]: '方法',
    [CompletionItemKind.Function]: '函数',
    [CompletionItemKind.Constructor]: '构造函数',
    [CompletionItemKind.Field]: '字段',
    [CompletionItemKind.Variable]: '变量',
    [CompletionItemKind.Class]: '类',
    [CompletionItemKind.Interface]: '接口',
    [CompletionItemKind.Module]: '模块',
    [CompletionItemKind.Property]: '属性',
    [CompletionItemKind.Enum]: '枚举',
    [CompletionItemKind.EnumMember]: '枚举成员',
    [CompletionItemKind.Keyword]: '关键字',
    [CompletionItemKind.Snippet]: '代码片段',
    [CompletionItemKind.Text]: '文本',
    [CompletionItemKind.TypeParameter]: '类型参数'
  }
  return value === undefined ? '符号' : 表[value] || '符号'
}

/** 光标处的 TypeScript 补全；只返回可读候选，不替用户自动采纳 */
function 补全前缀(文本: string, 偏移: number): string {
  const 左 = 文本.slice(0, Math.max(0, 偏移)).match(/[\p{L}_$][\p{L}\p{N}_$]*$/u)
  return 左?.[0] || ''
}

/**
 * TS7 的 sync API 在 import 行会抛 “completion list needs auto imports”；
 * 这不是普通补全失败，而是该 API 未开放 auto-import 偏好。这里回退为工作区
 * 标识符索引，保证用户输入 import 时仍能拿到可用名字，并明确标成“索引”。
 */
function 关键词补全(准备: 已打开语义文件, 基础: 编码补全结果): 编码补全结果 {
  const 前缀 = 补全前缀(准备.文本, 准备.偏移)
  const 名称 = new Set<string>(关键字集)
  for (const 文件 of [准备.文件, ...扫描文件(准备.根)]) {
    if (名称.size > 3000) break
    const 文本 = 文件 === 准备.文件 ? 准备.文本 : 读取源文本(文件)
    for (const 匹配 of 文本.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)) {
      if (匹配[0].length <= 80) 名称.add(匹配[0])
      if (名称.size > 3000) break
    }
  }
  const 项 = [...名称]
    .filter((项) => !前缀 || 项.startsWith(前缀))
    .sort((甲, 乙) => 甲.length - 乙.length || 甲.localeCompare(乙, 'zh-CN'))
    .slice(0, 200)
    .map((项) => ({ 名称: 项, 种类: '索引' }))
  return {
    ...基础,
    ok: true,
    说明: 项.length ? `工作区索引补全 ${项.length} 项` : '没有匹配的工作区标识符',
    项
  }
}

export function 查询语义补全(相对: string, 行: number, 列: number, 触发字符?: string, 根覆盖?: string, 内容?: string): 编码补全结果 {
  const 基础: 编码补全结果 = {
    ok: false,
    说明: '',
    路径: String(相对 ?? ''),
    行: Number(行) || 1,
    列: Number(列) || 1,
    项: [],
    错误: ''
  }
  const { 读取编码概览 } = require('./工作区') as typeof import('./工作区')
  const 准备 = 打开语义文件(根覆盖 || 读取编码概览().根目录, 相对, 行, 列, 内容)
  if (typeof 准备 === 'string') return { ...基础, 说明: 准备, 错误: 准备 }
  try {
    let 信息: ReturnType<typeof 准备.项目.checker.getCompletionsAtPosition> = undefined
    let 补全错误 = ''
    try {
      信息 = 准备.项目.checker.getCompletionsAtPosition(准备.文件, 准备.偏移, {
        triggerCharacter: 触发字符 ? String(触发字符).slice(0, 2) : undefined,
        includeSymbol: true
      })
    } catch (错误) {
      补全错误 = 错误 instanceof Error ? 错误.message : String(错误)
    }
    if (!信息 && /auto imports/i.test(补全错误)) return 关键词补全(准备, 基础)
    if (!信息) {
      return { ...基础, ok: true, 说明: '当前位置没有补全建议' }
    }
    const 项: 编码补全项[] = []
    const 已见 = new Set<string>()
    for (const 候选 of 信息.entries) {
      const 名称 = String(候选.name || '').trim()
      if (!名称 || 已见.has(名称)) continue
      已见.add(名称)
      const 详情 = String(候选.detail || 候选.labelDetails?.detail || 候选.labelDetails?.description || '').trim()
      项.push({
        名称,
        种类: 补全种类(候选.kind),
        ...(详情 ? { 详情: 详情.slice(0, 160) } : {}),
        ...(候选.insertText ? { 插入文本: String(候选.insertText).slice(0, 400) } : {})
      })
      if (项.length >= 200) break
    }
    return {
      ...基础,
      ok: true,
      说明: 项.length ? `找到 ${项.length} 个补全候选${信息.isIncomplete ? '（结果可能不完整）' : ''}` : '当前位置没有补全建议',
      项
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '补全查询失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}

function 诊断严重度(值: DiagnosticCategory): 编码诊断项['严重度'] {
  if (值 === DiagnosticCategory.Error) return '错误'
  if (值 === DiagnosticCategory.Warning) return '警告'
  if (值 === DiagnosticCategory.Suggestion) return '建议'
  return '信息'
}

/** 单个 TS/JS 文件的语法、类型和快速建议；不把项目级配置错误算到当前文件 */
export function 查询语义诊断(相对: string, 根覆盖?: string, 内容?: string): 编码诊断结果 {
  const 基础: 编码诊断结果 = {
    ok: false,
    说明: '',
    路径: String(相对 ?? ''),
    项: [],
    错误: ''
  }
  const { 读取编码概览 } = require('./工作区') as typeof import('./工作区')
  const 准备 = 打开语义文件(根覆盖 || 读取编码概览().根目录, 相对, 1, 1, 内容)
  if (typeof 准备 === 'string') return { ...基础, 说明: 准备, 错误: 准备 }
  try {
    const 原始 = [
      ...准备.项目.program.getSyntacticDiagnostics(准备.文件),
      ...准备.项目.program.getSemanticDiagnostics(准备.文件),
      ...准备.项目.program.getSuggestionDiagnostics(准备.文件)
    ]
    const 项: 编码诊断项[] = []
    const 已见 = new Set<string>()
    for (const 诊断 of 原始) {
      if (诊断.fileName) {
        const 诊断文件 = path.isAbsolute(诊断.fileName)
          ? path.resolve(诊断.fileName)
          : path.resolve(准备.根, 诊断.fileName)
        if (诊断文件.toLowerCase() !== path.resolve(准备.文件).toLowerCase()) continue
      }
      const 位置 = 准备.源.getLineAndCharacterOfPosition(Math.max(0, Math.min(诊断.pos, 准备.文本.length)))
      const 键 = `${诊断.code}:${诊断.pos}:${诊断.text}`
      if (已见.has(键)) continue
      已见.add(键)
      项.push({
        路径: 相对路径(准备.根, 准备.文件),
        行: 位置.line + 1,
        列: 位置.character + 1,
        严重度: 诊断严重度(诊断.category),
        代码: Number(诊断.code) || 0,
        消息: String(诊断.text || '未知诊断').slice(0, 600)
      })
      if (项.length >= 200) break
    }
    项.sort((甲, 乙) => 甲.行 - 乙.行 || 甲.列 - 乙.列)
    const 错误数 = 项.filter((诊断) => 诊断.严重度 === '错误').length
    return {
      ...基础,
      ok: true,
      说明: 项.length ? `发现 ${项.length} 条诊断${错误数 ? `，其中 ${错误数} 条错误` : ''}` : '没有发现诊断',
      项
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '诊断查询失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}

function 是标识符(名称: string): boolean {
  return /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(名称) && !关键字集.has(名称)
}

/** 用 TypeScript 引用图做跨文件重命名；写入前先校验所有位置，失败则回滚已写文件 */
export function 重命名语义符号(相对: string, 行: number, 列: number, 新名称输入: unknown, 根覆盖?: string): 编码重命名结果 {
  const 新名称 = String(新名称输入 ?? '').trim()
  const 基础: 编码重命名结果 = {
    ok: false,
    说明: '',
    旧名称: '',
    新名称,
    修改: [],
    错误: ''
  }
  if (!是标识符(新名称)) {
    return { ...基础, 说明: '新名称不是合法标识符，或命中了 TypeScript 关键字', 错误: '新名称不是合法标识符，或命中了 TypeScript 关键字' }
  }
  const { 读取编码概览 } = require('./工作区') as typeof import('./工作区')
  const 准备 = 打开语义文件(根覆盖 || 读取编码概览().根目录, 相对, 行, 列)
  if (typeof 准备 === 'string') return { ...基础, 说明: 准备, 错误: 准备 }
  try {
    const 旧名称 = 取标识(准备.文本, 准备.偏移)
    if (!旧名称 || !是标识符(旧名称)) {
      return { ...基础, 说明: '光标处没有可重命名的 TypeScript/JavaScript 符号', 错误: '光标处没有可重命名的符号' }
    }
    if (旧名称 === 新名称) {
      return { ...基础, ok: true, 旧名称, 说明: '新名称与旧名称相同，没有改动' }
    }
    const 标记 = 安全取(() => getTokenAtPosition(准备.源, 准备.偏移), undefined)
    if (!标记) return { ...基础, 旧名称, 说明: '光标处没有可重命名的语法节点', 错误: '光标处没有可重命名的语法节点' }
    const 引用组 = 安全取(
      () => 准备.项目.checker.getReferencedSymbolsForNode(标记, 准备.偏移) ?? [],
      [] as ReturnType<typeof 准备.项目.checker.getReferencedSymbolsForNode>
    )
    const 句柄们: NodeHandle[] = []
    for (const 组 of 引用组) {
      句柄们.push(组.definition)
      for (const 引用 of 组.references) 句柄们.push(引用)
    }
    if (!句柄们.length) {
      return { ...基础, 旧名称, 说明: '没有找到可安全重命名的引用位置', 错误: '没有找到可安全重命名的引用位置' }
    }
    const 按文件 = new Map<string, Array<{ 开始: number; 结束: number }>>()
    for (const 句柄 of 句柄们) {
      let 节点
      try {
        节点 = 句柄.resolve()
      } catch {
        continue
      }
      if (!节点) continue
      const 源 = 节点.getSourceFile()
      const 文件 = path.resolve(源.fileName)
      if (!在工作区内(准备.根, 文件)) continue
      const 开始 = 节点.getStart(源)
      const 结束 = 节点.getEnd()
      if (开始 < 0 || 结束 <= 开始 || 源.text.slice(开始, 结束) !== 旧名称) continue
      const 列表 = 按文件.get(文件) || []
      if (!列表.some((范围) => 范围.开始 === 开始 && 范围.结束 === 结束)) 列表.push({ 开始, 结束 })
      按文件.set(文件, 列表)
    }
    if (!按文件.size) {
      return { ...基础, 旧名称, 说明: '引用位置不在当前工作区，未做改动', 错误: '引用位置不在当前工作区' }
    }
    const 计划: Array<{ 文件: string; 相对: string; 原文: string; 新文: string; 替换数: number }> = []
    for (const [文件, 范围们] of 按文件) {
      const 原文 = fs.readFileSync(文件, 'utf8')
      let 新文 = 原文
      let 替换数 = 0
      for (const 范围 of [...范围们].sort((甲, 乙) => 乙.开始 - 甲.开始)) {
        if (新文.slice(范围.开始, 范围.结束) !== 旧名称) continue
        新文 = 新文.slice(0, 范围.开始) + 新名称 + 新文.slice(范围.结束)
        替换数 += 1
      }
      if (替换数 > 0) 计划.push({ 文件, 相对: 相对路径(准备.根, 文件), 原文, 新文, 替换数 })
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
          // 回滚失败时在错误里明确告知，不假装没有发生
        }
      }
      const 信息 = `写入失败，已尝试回滚：${错误 instanceof Error ? 错误.message : String(错误)}`
      return { ...基础, 旧名称, 说明: 信息, 错误: 信息 }
    }
    关闭语义服务()
    return {
      ...基础,
      ok: true,
      旧名称,
      修改: 计划.map((项) => ({ 路径: 项.相对, 替换数: 项.替换数 })),
      说明: `已把 ${旧名称} 重命名为 ${新名称}，修改 ${计划.length} 个文件、${计划.reduce((和, 项) => 和 + 项.替换数, 0)} 处`
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : '重命名失败'
    return { ...基础, 说明: 信息, 错误: 信息 }
  }
}

/** 从当前编码工作区读取根目录后查询，供 IPC 使用 */
export function 查询编码语义(相对: string, 行: number, 列: number, 内容?: string): 编码语义跳转结果 {
  // 延迟到实际查询时再取工作区能力，保证纯函数语义查询可独立测试
  const { 读取编码概览 } = require('./工作区') as typeof import('./工作区')
  return 查询语义位置(读取编码概览().根目录, 相对, 行, 列, 内容)
}

/** 光标悬停内容：符号、类型和第一处定义；不返回 HTML，渲染层按纯文本展示 */
export function 查询语义悬停(相对: string, 行: number, 列: number, 根覆盖?: string, 内容?: string): 编码悬停结果 {
  const 根 = 根覆盖 || (require('./工作区') as typeof import('./工作区')).读取编码概览().根目录
  const 位置 = 查询语义位置(根, 相对, 行, 列, 内容)
  if (!位置.ok) return { ok: false, 说明: 位置.说明, 内容: '', 错误: 位置.错误 || 位置.说明 }
  const 行们: string[] = []
  if (位置.符号) {
    行们.push(`${位置.符号}${位置.类型 ? `: ${位置.类型}` : ''}`)
  } else if (位置.类型) {
    行们.push(位置.类型)
  }
  const 定义 = 位置.定义[0]
  if (定义) {
    行们.push(`定义：${定义.路径}:${定义.行}:${定义.列}`)
    if (定义.预览) 行们.push(定义.预览)
  }
  return {
    ok: true,
    说明: 行们.length ? '语义悬停' : '当前位置没有可展示的语义信息',
    内容: 行们.join('\n')
  }
}

/** 读取当前 TypeScript/JavaScript 语义服务状态；不启动服务 */
export function 读取语义运行状态(): { 运行中: boolean; 根目录: string; 建立时间: number } {
  return 缓存
    ? { 运行中: true, 根目录: 缓存.根, 建立时间: 缓存.建立时间 }
    : { 运行中: false, 根目录: '', 建立时间: 0 }
}

/** 退出时关闭 tsgo 子进程与 snapshot；传根目录时只关闭同一工作区，重复调用安全 */
export function 关闭语义服务(根?: string): boolean {
  if (!缓存) return false
  if (根 && 路径键(缓存.根) !== 路径键(根)) return false
  const 旧 = 缓存
  缓存 = null
  try {
    旧.快照.dispose()
  } catch {
    // snapshot 可能已随进程退出
  }
  try {
    旧.接口.close()
  } catch {
    // API 已关闭时重复 close 不抛错
  }
  广播全部('运行时:变化', { 键: '编码', 时间: Date.now() })
  return true
}
