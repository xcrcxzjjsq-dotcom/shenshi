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
import { API, SymbolFlags, type NodeHandle, type Project, type Snapshot } from 'typescript/unstable/sync'
import { getTokenAtPosition } from 'typescript/unstable/ast'
import type { 编码语义位置, 编码语义跳转结果 } from '../../共享/符号图'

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
}

let 缓存: 语义缓存 | null = null

function 相对路径(根: string, 文件: string): string {
  return path.relative(根, 文件).replace(/\\/g, '/')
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

function 建立服务(根: string): 语义缓存 {
  const 文件们 = 扫描文件(根)
  const 可执行 = 解析TS7可执行文件()
  const 接口 = new API({
    cwd: 根,
    ...(可执行 ? { tsserverPath: 可执行 } : {})
  })
  try {
    const 快照 = 接口.updateSnapshot({ openFiles: 文件们.map((文件) => 相对路径(根, 文件)) })
    return { 根, 接口, 快照, 文件们, 建立时间: Date.now() }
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
  if (缓存) 关闭语义服务()
  缓存 = 建立服务(根)
  return 缓存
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
export function 查询语义位置(根: string, 相对: string, 行: number, 列: number): 编码语义跳转结果 {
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
    const 语义 = 取服务(工作区根)
    const 源文本 = 读取源文本(文件)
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

/** 从当前编码工作区读取根目录后查询，供 IPC 使用 */
export function 查询编码语义(相对: string, 行: number, 列: number): 编码语义跳转结果 {
  // 延迟到实际查询时再取工作区能力，保证纯函数语义查询可独立测试
  const { 读取编码概览 } = require('./工作区') as typeof import('./工作区')
  return 查询语义位置(读取编码概览().根目录, 相对, 行, 列)
}

/** 退出时关闭 tsgo 子进程与 snapshot；重复调用安全 */
export function 关闭语义服务(): void {
  if (!缓存) return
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
}
