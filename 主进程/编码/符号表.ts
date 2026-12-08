import fs from 'node:fs'
import path from 'node:path'
import { Parser, Language, type Node as 语法节点 } from 'web-tree-sitter'
import type { 源码符号, 文件符号, 符号索引, 符号引用结果, 测试映射项, 测试映射结果 } from '../../共享/符号图'

/**
 * 阶段 4 遗留 A1/A2：仓库图第二批——符号表与测试映射。
 *
 * 范围与取舍（实测口径）：
 * - 用 web-tree-sitter 0.27.2 + tree-sitter-typescript 0.23.2 官方包自带 wasm（随 extraResources 放 `语法/`）。
 * - 0.27 的运行时 wasm 文件名是 `web-tree-sitter.wasm`，旧版的 `tree-sitter.wasm` 已不存在。
 * - 语法包由官方 tree-sitter-typescript 发布包提供，ABI 15，能被 0.27 运行时直接加载。
 * - 索引 TypeScript 与 TSX/JSX 源文件；tsx 语法包缺失时只跳过 .tsx/.jsx 并明确计数，绝不用 ts 语法假装解析。
 * - 「引用」按导入关系算：谁 import 了这个文件，就是这个文件里的符号的引用者；不做跨文件符号级解析
 *   （那需要 TypeScript 语言服务），避免把近似结果当精确结果。
 * - LSP 诊断不在本批（见清单 A3 的评估结论）；这里只报语法错误节点（hasError），这是语法层事实。
 */

export class 符号表错误 extends Error {}

export type { 源码符号, 文件符号, 符号索引, 符号引用结果, 测试映射项, 测试映射结果 }
export interface 索引选项 {
  文件上限?: number
  跳过目录?: string[]
}

const 默认跳过目录 = [
  'node_modules',
  'dist-main',
  'dist-renderer',
  '发布包',
  '构建日志',
  '设置',
  '.git',
  'docs',
  '资源',
  '网关',
  'MCP服务器',
  '技能模板'
]

const 可解析扩展 = ['.ts', '.mts', '.cts', '.tsx', '.jsx']
const TSX扩展 = new Set(['.tsx', '.jsx'])

type 解析器类型 = 'ts' | 'tsx'
const 解析器承诺 = new Map<解析器类型, Promise<Parser>>()
let 运行时初始化: Promise<void> | null = null

function 语法目录(): string {
  const 环境指定 = String(process.env.XM_语法目录 || '').trim()
  if (环境指定) return 环境指定
  const 资源根 = (process as unknown as { resourcesPath?: string }).resourcesPath
  if (资源根 && fs.existsSync(path.join(资源根, '语法', 'tree-sitter-typescript.wasm'))) {
    return path.join(资源根, '语法')
  }
  return path.join(process.cwd(), '资源', '语法')
}

async function 取解析器(类型: 解析器类型 = 'ts'): Promise<Parser> {
  const 已有 = 解析器承诺.get(类型)
  if (已有) return 已有
  const 承诺 = (async () => {
    const 核心原路径 = require.resolve('web-tree-sitter/web-tree-sitter.wasm')
    // asar 里的路径可读，但 emscripten 的 locateFile 会走 fetch；打包后优先指向
    // asar.unpacked 的真实文件，避免把虚拟路径交给 wasm 运行时。
    const 核心解包路径 = 核心原路径.includes('app.asar') && !核心原路径.includes('app.asar.unpacked')
      ? 核心原路径.replace('app.asar', 'app.asar.unpacked')
      : 核心原路径
    const ts核心 = fs.existsSync(核心解包路径) ? 核心解包路径 : 核心原路径
    const 文件名 = 类型 === 'tsx' ? 'tree-sitter-tsx.wasm' : 'tree-sitter-typescript.wasm'
    const 语法 = path.join(语法目录(), 文件名)
    if (!fs.existsSync(ts核心)) throw new 符号表错误('缺少 tree-sitter 运行时（web-tree-sitter/web-tree-sitter.wasm），请重新安装依赖')
    if (!fs.existsSync(语法)) {
      throw new 符号表错误(
        类型 === 'tsx'
          ? `缺少 TSX 语法包：${语法}；.tsx/.jsx 会保持未索引，不会用 ts 语法假装解析`
          : `缺少 TypeScript 语法包：${语法}，请检查安装包里的「语法」目录`
      )
    }
    运行时初始化 = 运行时初始化 || Parser.init({ locateFile: () => ts核心 })
    await 运行时初始化
    const 语言 = await Language.load(语法)
    const 解析器 = new Parser()
    解析器.setLanguage(语言)
    return 解析器
  })()
  解析器承诺.set(类型, 承诺)
  try {
    return await 承诺
  } catch (错误) {
    解析器承诺.delete(类型)
    throw 错误
  }
}

function 去引号(文本: string): string {
  const 值 = String(文本 || '').trim()
  if ((值.startsWith("'") && 值.endsWith("'")) || (值.startsWith('"') && 值.endsWith('"')) || (值.startsWith('`') && 值.endsWith('`'))) {
    return 值.slice(1, -1)
  }
  return 值
}

function 子名(节点: 语法节点): string {
  const 名节点 = 节点.childForFieldName('name')
  return 名节点 ? 名节点.text.trim() : ''
}

/** namedChildren 在类型定义里可能含 null，统一过滤成干净的节点数组 */
function 子节点们(节点: 语法节点): 语法节点[] {
  return (节点.namedChildren || []).filter((项): 项 is 语法节点 => Boolean(项))
}

function 展开导出(节点: 语法节点): { 节点: 语法节点; 导出: boolean } {
  if (节点.type === 'export_statement') {
    const 内部 = 子节点们(节点).find((项) => 项.type !== 'comment')
    if (内部) return { 节点: 内部, 导出: true }
  }
  return { 节点, 导出: false }
}

function 种类映射(类型: string): 源码符号['种类'] | null {
  if (类型 === 'function_declaration' || 类型 === 'function_signature') return '函数'
  if (类型 === 'class_declaration' || 类型 === 'abstract_class_declaration') return '类'
  if (类型 === 'interface_declaration') return '接口'
  if (类型 === 'type_alias_declaration') return '类型'
  if (类型 === 'enum_declaration') return '枚举'
  if (类型 === 'method_definition' || 类型 === 'method_signature') return '方法'
  return null
}

function 收集声明(节点: 语法节点, 导出: boolean, 所属类: string, 输出: 源码符号[], 深度 = 0): void {
  if (深度 > 3) return
  const { 节点: 实体, 导出: 是导出 } = 展开导出(节点)
  const 导出标记 = 导出 || 是导出
  const 种类 = 种类映射(实体.type)
  if (种类 && 种类 !== '方法') {
    const 名 = 子名(实体)
    if (名) 输出.push({ 名称: 名, 种类, 行: 实体.startPosition.row + 1, 导出: 导出标记 })
  }
  if (实体.type === 'lexical_declaration' || 实体.type === 'variable_declaration') {
    const 是常量 = /^const\b/.test(实体.text)
    for (const 声明 of 子节点们(实体).filter((项) => 项.type === 'variable_declarator')) {
      const 名 = 子名(声明)
      if (名) 输出.push({ 名称: 名, 种类: 是常量 ? '常量' : '变量', 行: 声明.startPosition.row + 1, 导出: 导出标记 })
    }
  }
  if (种类 === '类') {
    const 类名 = 子名(实体)
    const 体 = 实体.childForFieldName('body')
    for (const 成员 of 体 ? 子节点们(体) : []) {
      if (成员.type !== 'method_definition' && 成员.type !== 'method_signature') continue
      const 方法名 = 子名(成员)
      if (方法名) 输出.push({ 名称: 方法名, 种类: '方法', 行: 成员.startPosition.row + 1, 导出: 导出标记, 所属: 类名 || 所属类 })
    }
  }
  if (实体.type === 'internal_module' || 实体.type === 'module') {
    for (const 子 of 子节点们(实体)) {
      if (子.type === 'module_body' || 子.type === 'statement_block') {
        for (const 孙 of 子节点们(子)) 收集声明(孙, 导出标记, 所属类, 输出, 深度 + 1)
      }
    }
  }
}

/** 解析一段源码，返回符号与导入。纯函数（除 wasm 初始化），不读盘。 */
export async function 提取文件符号(
  源码: string,
  扩展 = '.ts'
): Promise<{ 符号: 源码符号[]; 导入: string[]; 语法错误: boolean }> {
  const 解析器 = await 取解析器(TSX扩展.has(扩展.toLowerCase()) ? 'tsx' : 'ts')
  const 树 = 解析器.parse(String(源码 || ''))
  if (!树) throw new 符号表错误('语法解析没有返回结果，请重试')
  const 根 = 树.rootNode
  const 符号: 源码符号[] = []
  const 导入: string[] = []
  for (const 节点 of 子节点们(根)) {
    收集声明(节点, false, '', 符号, 0)
    if (节点.type === 'import_statement') {
      const 源 = 节点.childForFieldName('source')
      if (源) 导入.push(去引号(源.text))
    } else if (节点.type === 'export_statement') {
      const 源 = 节点.childForFieldName('source')
      if (源) 导入.push(去引号(源.text))
    }
  }
  // 同名重载（方法重载、函数重载）去重，保留第一处
  const 去重 = new Map<string, 源码符号>()
  for (const 项 of 符号) {
    const 键 = `${项.种类}|${项.所属 || ''}|${项.名称}`
    if (!去重.has(键)) 去重.set(键, 项)
  }
  return { 符号: [...去重.values()], 导入: [...new Set(导入)], 语法错误: 根.hasError }
}

function 收集文件(
  根: string,
  目录: string,
  跳过: Set<string>,
  结果: string[],
  tsx: { 数: number },
  上限: number,
  支持tsx: boolean
): void {
  const 项 = fs.readdirSync(目录, { withFileTypes: true })
  for (const 子 of 项) {
    if (结果.length >= 上限) return
    if (子.isDirectory()) {
      if (跳过.has(子.name)) continue
      收集文件(根, path.join(目录, 子.name), 跳过, 结果, tsx, 上限, 支持tsx)
      continue
    }
    if (!子.isFile()) continue
    const 扩展 = path.extname(子.name).toLowerCase()
    if (TSX扩展.has(扩展) && !支持tsx) {
      tsx.数 += 1
      continue
    }
    if (可解析扩展.includes(扩展)) 结果.push(path.join(目录, 子.name))
  }
}

/** 建索引：递归扫描源码根（跳过依赖/产物/资源目录），解析每个 TypeScript 文件的顶层符号。 */
export async function 建立符号索引(根: string, 选项: 索引选项 = {}): Promise<符号索引> {
  const 开始 = Date.now()
  const 目录 = String(根 || '').trim()
  if (!目录) return 空索引('', '没有设置编码工作区目录', 开始)
  if (!fs.existsSync(目录)) return 空索引(目录, '编码工作区目录不存在', 开始)
  if (!fs.statSync(目录).isDirectory()) return 空索引(目录, '编码工作区目录不是文件夹', 开始)
  const 上限 = Math.max(20, Math.min(1200, Math.floor(Number(选项.文件上限) || 400)))
  const 跳过 = new Set([...默认跳过目录, ...(选项.跳过目录 || [])])
  let tsx可用 = true
  try {
    await 取解析器('ts')
  } catch (错误) {
    return 空索引(目录, 错误 instanceof 符号表错误 ? 错误.message : '语法解析器初始化失败，请检查安装包里的「语法」目录', 开始)
  }
  try {
    await 取解析器('tsx')
  } catch {
    // 没有 tsx 语法包时只索引 ts，不拿 ts 语法硬解 tsx。
    tsx可用 = false
  }
  const 文件列表: string[] = []
  const tsx = { 数: 0 }
  try {
    收集文件(目录, 目录, 跳过, 文件列表, tsx, 上限, tsx可用)
  } catch {
    return 空索引(目录, '扫描目录失败，请检查目录权限', 开始)
  }
  const 文件: 文件符号[] = []
  for (const 绝对 of 文件列表) {
    try {
      const 源码 = fs.readFileSync(绝对, 'utf8')
      const 结果 = await 提取文件符号(源码, path.extname(绝对))
      文件.push({
        路径: path.relative(目录, 绝对).split(path.sep).join('/'),
        符号: 结果.符号,
        导入: 结果.导入,
        语法错误: 结果.语法错误
      })
    } catch {
      // 单文件读不了就跳过，不让一个坏文件毁掉整张索引
    }
  }
  const 符号数 = 文件.reduce((合, 项) => 合 + 项.符号.length, 0)
  const tsx文件数 = 文件.filter((项) => TSX扩展.has(path.extname(项.路径).toLowerCase())).length
  return {
    ok: true,
    根: 目录,
    文件,
    文件数: 文件.length,
    符号数,
    跳过: 文件列表.length - 文件.length,
    跳过的tsx: tsx.数,
    截断: 文件列表.length >= 上限,
    耗时毫秒: Date.now() - 开始,
    说明:
      `索引 ${文件.length} 个 TypeScript/TSX 文件、${符号数} 个符号` +
      (tsx文件数 ? `（其中 ${tsx文件数} 个 .tsx/.jsx）` : '') +
      (tsx.数 ? `；另有 ${tsx.数} 个 .tsx/.jsx 未索引（缺少 tsx 语法包，不会用 ts 语法假装解析）` : '')
  }
}

function 空索引(根: string, 错误: string, 开始: number): 符号索引 {
  return { ok: false, 错误, 根, 文件: [], 文件数: 0, 符号数: 0, 跳过: 0, 跳过的tsx: 0, 截断: false, 耗时毫秒: Date.now() - 开始, 说明: 错误 }
}

function 规范化相对(值: string): string {
  return String(值 || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .trim()
}

/** 解析 import 目标到索引内的相对路径；解析不到返回空。 */
function 解析导入目标(引用文件: string, 目标: string): string {
  // 这里不能用 规范化相对：它会先吃掉 './'，导致 './甲' 被误判成包名
  const 原 = String(目标 || '')
    .replace(/\\/g, '/')
    .trim()
  if (!原.startsWith('./') && !原.startsWith('../')) return ''
  const 基准 = path.posix.dirname(规范化相对(引用文件))
  const 拼接 = path.posix.normalize(path.posix.join(基准 === '.' ? '' : 基准, 原))
  const 候选 = [
    拼接,
    `${拼接}.ts`,
    `${拼接}.mts`,
    `${拼接}.cts`,
    `${拼接}.tsx`,
    `${拼接}.jsx`,
    `${拼接}/index.ts`,
    `${拼接}/index.tsx`,
    `${拼接}/index.jsx`
  ]
  return 候选.find((项) => 项 && !项.startsWith('..')) || ''
}

function 去源码扩展(值: string): string {
  return String(值 || '').replace(/\.(ts|mts|cts|tsx|jsx|js)$/, '')
}

/** A1 的「引用」：按导入关系反查。找不到定义时明确说没找到，不猜。 */
export function 查找符号引用(索引: 符号索引, 名称: string, 上限 = 40): 符号引用结果 {
  const 目标 = String(名称 || '').trim()
  if (!目标) return { 名称: '', 定义在: [], 引用者: [], 说明: '请输入要查的符号名' }
  const 定义在 = 索引.文件
    .flatMap((文件) => 文件.符号.filter((符) => 符.名称 === 目标).map((符) => ({ 路径: 文件.路径, 行: 符.行, 种类: 符.种类 })))
    .slice(0, 上限)
  if (!定义在.length) return { 名称: 目标, 定义在, 引用者: [], 说明: `索引里没有名为「${目标}」的符号` }
  const 定义文件 = new Set(定义在.map((项) => 项.路径))
  const 引用者: Array<{ 路径: string; 导入: string }> = []
  for (const 文件 of 索引.文件) {
    for (const 导入 of 文件.导入) {
      const 解析 = 解析导入目标(文件.路径, 导入)
      if (!解析) continue
      const 命中 = [...定义文件].find(
        (项) => 项 === 解析 || 去源码扩展(项) === 去源码扩展(解析)
      )
      if (命中 && !定义文件.has(文件.路径)) 引用者.push({ 路径: 文件.路径, 导入: 解析 })
    }
  }
  const 去重引用 = [...new Map(引用者.map((项) => [项.路径, 项])).values()].slice(0, 上限)
  return {
    名称: 目标,
    定义在,
    引用者: 去重引用,
    说明: `「${目标}」定义在 ${定义在.length} 处，被 ${去重引用.length} 个文件导入${!去重引用.length ? '（可能只在同文件内使用）' : ''}`
  }
}

function 测试候选(变更路径: string, 索引: 符号索引): string[] {
  const 相对 = 规范化相对(变更路径)
  const 主干 = path.posix.basename(相对).replace(/\.(ts|mts|cts|tsx|jsx|js)$/, '')
  const 去扩展 = (值: string) => 值.replace(/\.(ts|mts|cts|tsx|jsx|js)$/, '')
  const 目标 = 去扩展(相对)
  return 索引.文件
    .filter((项) => {
      if (项.路径 === 相对) return false
      const 名 = path.posix.basename(项.路径)
      const 是测试 = /\.(test|spec)\.(ts|mts|cts|tsx|jsx)$/.test(名) || 项.路径.includes('__tests__/')
      if (!是测试) return false
      // 同名测试最相关（甲.ts → 甲.test.ts）
      if (名.startsWith(`${主干}.`)) return true
      // 同目录测试必须真的 import 了这个变更文件才算相关；只是同目录不算，否则永远兜底不了
      return 项.导入.some((导) => {
        const 解析 = 解析导入目标(项.路径, 导)
        return Boolean(解析) && 去扩展(解析) === 目标
      })
    })
    .map((项) => 项.路径)
    .slice(0, 8)
}

/**
 * A2 测试映射：变更文件 → 相关测试（同名 .test/.spec、同目录 __tests__/tests/）。
 * 没有候选时明确给「兜底全量」，不产生空结果让调用方误以为不用测。
 */
export function 映射测试文件(变更路径们: string[], 索引: 符号索引): 测试映射结果 {
  const 项 = (变更路径们 || []).map((原始) => {
    const 候选 = 测试候选(原始, 索引)
    return { 变更: 规范化相对(原始), 候选测试: 候选, 兜底全量: 候选.length === 0 }
  })
  const 兜底数 = 项.filter((条) => 条.兜底全量).length
  return {
    项,
    说明: 项.length ? `${项.length} 个变更文件，${项.length - 兜底数} 个有对应测试，${兜底数} 个需要跑全量兜底` : '没有变更文件'
  }
}
