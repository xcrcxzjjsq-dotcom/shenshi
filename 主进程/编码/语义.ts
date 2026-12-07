/**
 * 编码工作区的 LSP 语义跳转。
 *
 * 直接复用 TypeScript 官方 LanguageService（VS Code / tsserver 使用同一套引擎），
 * 因此定义、引用和类型信息都来自真实语义分析，而不是按 import 文本猜测。
 * 只对工作区内的 TS/JS/TSX/JSX 生效；其它语言在界面里会明确提示不支持。
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { 读取编码概览 } from './工作区'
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
  服务: ts.LanguageService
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

function 读取编译选项(根: string): ts.CompilerOptions {
  const 默认: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    allowJs: true,
    checkJs: false,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    resolveJsonModule: true,
    forceConsistentCasingInFileNames: true
  }
  const 配置路径 = ts.findConfigFile(根, ts.sys.fileExists, 'tsconfig.json')
  if (!配置路径) return 默认
  try {
    const 读取 = ts.readConfigFile(配置路径, ts.sys.readFile)
    if (读取.error || !读取.config) return 默认
    const 解析 = ts.parseJsonConfigFileContent(读取.config, ts.sys, 根)
    return {
      ...默认,
      ...解析.options,
      allowJs: true,
      checkJs: false,
      noEmit: true,
      skipLibCheck: true
    }
  } catch {
    return 默认
  }
}

function 建立服务(根: string): 语义缓存 {
  const 文件们 = 扫描文件(根)
  const 选项 = 读取编译选项(根)
  const 文件集 = new Set(文件们)
  const 版本表 = new Map<string, string>()

  function 文件版本(文件: string): string {
    try {
      const 信息 = fs.statSync(文件)
      return `${信息.mtimeMs}:${信息.size}`
    } catch {
      return '0:0'
    }
  }

  const 宿主: ts.LanguageServiceHost = {
    getScriptFileNames: () => [...文件集],
    getScriptVersion: (文件) => {
      const 版本 = 文件版本(文件)
      if (版本表.get(文件) !== 版本) 版本表.set(文件, 版本)
      return 版本
    },
    getScriptSnapshot: (文件) => {
      try {
        const 内容 = fs.readFileSync(文件, 'utf8')
        return ts.ScriptSnapshot.fromString(内容)
      } catch {
        return undefined
      }
    },
    getCurrentDirectory: () => 根,
    getCompilationSettings: () => 选项,
    getDefaultLibFileName: (编译选项) => ts.getDefaultLibFilePath(编译选项),
    fileExists: (文件) => ts.sys.fileExists(文件),
    readFile: (文件) => ts.sys.readFile(文件),
    readDirectory: (目录, 扩展名, 排除, 包含, 深度) => ts.sys.readDirectory(目录, 扩展名, 排除, 包含, 深度),
    directoryExists: (目录) => ts.sys.directoryExists(目录),
    getDirectories: (目录) => ts.sys.getDirectories(目录),
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getNewLine: () => ts.sys.newLine
  }

  const 服务 = ts.createLanguageService(宿主, ts.createDocumentRegistry())
  return { 根, 服务, 文件们, 建立时间: Date.now() }
}

function 取服务(根: string): 语义缓存 {
  if (缓存 && 缓存.根 === 根 && Date.now() - 缓存.建立时间 < 缓存毫秒) return 缓存
  if (缓存) {
    try {
      缓存.服务.dispose()
    } catch {
      // 旧服务释放失败不影响新服务
    }
  }
  缓存 = 建立服务(根)
  return 缓存
}

function 取标识(文本: string, 位置: number): string {
  const 左匹配 = 文本.slice(0, 位置).match(/[\p{L}_$][\p{L}\p{N}_$]*$/u)
  const 右匹配 = 文本.slice(位置).match(/^[\p{L}\p{N}_$]*/u)
  if (!左匹配 && !右匹配?.[0]) return ''
  const 开始 = 左匹配 ? 位置 - 左匹配[0].length : 位置
  const 结束 = 位置 + (右匹配?.[0].length ?? 0)
  return 文本.slice(开始, 结束)
}

function 行内预览(文本: string, 行: number): string {
  const 行文本 = 文本.split(/\r?\n/)[Math.max(0, 行 - 1)] ?? ''
  return 行文本.trim().slice(0, 120)
}

function 位置对象(根: string, 文件: string, 起始: number, 长度: number, 源文本: string): 编码语义位置 {
  const 源 = ts.createSourceFile(文件, 源文本, ts.ScriptTarget.Latest, false)
  const 位置 = 源.getLineAndCharacterOfPosition(起始)
  return {
    路径: 相对路径(根, 文件),
    行: 位置.line + 1,
    列: 位置.character + 1,
    预览: 行内预览(源文本, 位置.line + 1)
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
  const 文件 = path.resolve(根, String(相对 ?? ''))
  if (!在工作区内(根, 文件)) {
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
    const 语义 = 取服务(根)
    const 源文本 = 读取源文本(文件)
    const 源 = 语义.服务.getProgram()?.getSourceFile(文件)
    if (!源) {
      return { ...基础, 说明: 'TypeScript 语言服务没有加载这个文件', 错误: 'TypeScript 语言服务没有加载这个文件' }
    }
    const 偏移 = ts.getPositionOfLineAndCharacter(源, 行号 - 1, 列号 - 1)
    if (偏移 < 0 || 偏移 > 源文本.length) {
      return { ...基础, 说明: '光标位置超出文件范围', 错误: '光标位置超出文件范围' }
    }
    const 符号 = 取标识(源文本, 偏移)
    const 快速 = 语义.服务.getQuickInfoAtPosition(文件, 偏移)
    const 类型 = 快速?.displayParts?.map((段) => 段.text).join('')?.trim().replace(/\s+/g, ' ') ?? ''
    const 定义结果 = 语义.服务.getDefinitionAtPosition(文件, 偏移) ?? []
    const 定义: 编码语义位置[] = []
    for (const 项 of 定义结果) {
      if (!在工作区内(根, 项.fileName)) continue
      const 文本 = 读取源文本(项.fileName)
      if (!文本) continue
      定义.push(位置对象(根, 项.fileName, 项.textSpan.start, 项.textSpan.length, 文本))
    }

    const 引用: 编码语义位置[] = []
    const 引用组 = 语义.服务.findReferences(文件, 偏移) ?? []
    for (const 组 of 引用组) {
      for (const 项 of 组.references) {
        if (!在工作区内(根, 项.fileName)) continue
        const 文本 = 读取源文本(项.fileName)
        if (!文本) continue
        引用.push(位置对象(根, 项.fileName, 项.textSpan.start, 项.textSpan.length, 文本))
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
  return 查询语义位置(读取编码概览().根目录, 相对, 行, 列)
}
