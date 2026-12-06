/**
 * 用 TypeScript AST 精确拆分 ipc.ts 剩余通道。
 *
 * 上一版用正则找括号闭合，在系统那个 516 行的调用上失准，
 * 导致后面 125 个通道被整段跳过。AST 能给出每个 CallExpression
 * 的精确 start/end，不存在括号计数问题。
 *
 * 默认演练，加 --执行 才写文件。
 */

const fs = require('fs')
const path = require('path')
const ts = require('typescript')

const 项目根 = path.resolve(__dirname, '..')
const 源文件 = path.join(项目根, '主进程', 'ipc.ts')
const 目标目录 = path.join(项目根, '主进程', '注册')
const 执行 = process.argv.includes('--执行')

const 原文 = fs.readFileSync(源文件, 'utf8')
const 源 = ts.createSourceFile('ipc.ts', 原文, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

// 行首偏移表，用于把字符偏移换成行号
const 行首 = [0]
for (let i = 0; i < 原文.length; i += 1) if (原文[i] === '\n') 行首.push(i + 1)
function 转行号(偏移) {
  let lo = 0
  let hi = 行首.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (行首[mid] <= 偏移) lo = mid
    else hi = mid - 1
  }
  return lo
}

// ---- 收集所有 注册通道(...) 调用 ----
const 调用 = []
function 访问(节点) {
  if (ts.isCallExpression(节点)) {
    const 表达式 = 节点.expression
    if (ts.isIdentifier(表达式) && 表达式.text === '注册通道') {
      const 首参 = 节点.arguments[0]
      if (首参 && ts.isStringLiteral(首参)) {
        调用.push({
          通道: 首参.text,
          前缀: 首参.text.includes(':') ? 首参.text.split(':')[0] : '无前缀',
          起: 节点.getStart(源),
          止: 节点.end
        })
      }
    }
  }
  ts.forEachChild(节点, 访问)
}
访问(源)

// ---- 按连续同前缀分段 ----
const 段表 = []
let 当前 = null
for (const 项 of 调用) {
  if (!当前 || 当前.前缀 !== 项.前缀) {
    当前 = { 前缀: 项.前缀, 项们: [] }
    段表.push(当前)
  }
  当前.项们.push(项)
}

// 每个段覆盖的字符区间：首个调用起点 到 末个调用终点
for (const 段 of 段表) {
  段.起 = 段.项们[0].起
  段.止 = 段.项们[段.项们.length - 1].止
  段.起行 = 转行号(段.起)
  段.止行 = 转行号(段.止)
}

// ---- 共享符号：顶层声明 + 注册IPC 内缩进 2 空格的局部 ----
const 共享符号 = new Set()
function 访问声明(节点) {
  const 是变量 = ts.isVariableStatement(节点)
  const 是函数 = ts.isFunctionDeclaration(节点)
  if ((是变量 || 是函数) && 节点.parent === 源) {
    if (是函数 && 节点.name) 共享符号.add(节点.name.text)
    if (是变量) {
      for (const d of 节点.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) 共享符号.add(d.name.text)
      }
    }
  }
  ts.forEachChild(节点, 访问声明)
}
访问声明(源)

// 注册IPC 内的局部声明
let 入口节点 = null
function 找入口(节点) {
  if (ts.isFunctionDeclaration(节点) && 节点.name && 节点.name.text === '注册IPC') 入口节点 = 节点
  ts.forEachChild(节点, 找入口)
}
找入口(源)

if (入口节点 && 入口节点.body) {
  for (const 语句 of 入口节点.body.statements) {
    if (ts.isVariableStatement(语句)) {
      for (const d of 语句.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) 共享符号.add(d.name.text)
      }
    }
    if (ts.isFunctionDeclaration(语句) && 语句.name) 共享符号.add(语句.name.text)
  }
}

// ---- import 表 ----
const 具名导入 = new Map() // 名 → { 模块, 是类型 }
const 默认导入 = new Map()
for (const 语句 of 源.statements) {
  if (!ts.isImportDeclaration(语句) || !语句.importClause) continue
  const 模块 = 语句.moduleSpecifier.text
  const 子句 = 语句.importClause
  if (子句.name) 默认导入.set(子句.name.text, 模块)
  if (子句.namedBindings && ts.isNamedImports(子句.namedBindings)) {
    for (const 元素 of 子句.namedBindings.elements) {
      const 是类型 = Boolean(子句.isTypeOnly || 元素.isTypeOnly)
      具名导入.set(元素.name.text, { 模块, 是类型 })
    }
  }
}

/** ipc.ts 的模块路径换算成 注册/ 目录下的相对路径 */
function 换算路径(模块) {
  if (模块 === './注册/基础') return './基础'
  if (模块.startsWith('./注册/')) return '.' + 模块.slice('./注册'.length)
  if (模块.startsWith('./')) return '.' + 模块
  if (模块.startsWith('../')) return '../' + 模块
  return 模块
}

/** 已抽到 基础.ts 的共享导出 */
const 基础导出 = new Set(['取浏览器窗口'])

/** 白名单：依赖运行时状态的域先不搬，其余按前缀整体搬 */
const 只搬参数 = (process.argv.find((a) => a.startsWith('--只搬=')) || '').slice(5)
const 只搬集 = 只搬参数 ? new Set(只搬参数.split(',').map((s) => s.trim()).filter(Boolean)) : null

// ---- 按前缀整体判定：同前缀所有段一起搬或一起留 ----
const 前缀合并 = new Map()
for (const 段 of 段表) {
  if (!前缀合并.has(段.前缀)) 前缀合并.set(段.前缀, [])
  前缀合并.get(段.前缀).push(段)
}

const 可搬 = []
const 留下 = []
for (const [前缀, 段们] of 前缀合并) {
  const 文本 = 段们.map((s) => 原文.slice(s.起, s.止)).join('\n')
  const 依赖 = []
  for (const 名 of 共享符号) {
    if (基础导出.has(名)) continue
    const 正则 = new RegExp(`(?<![\\w$])${名.replace(/[$]/g, '\\$')}(?![\\w$])`)
    if (正则.test(文本)) 依赖.push(名)
  }
  const 已有文件 = fs.existsSync(path.join(目标目录, `${前缀}.ts`))
  const 强制搬 = 只搬集 ? 只搬集.has(前缀) : false
  const 项 = { 前缀, 段们, 依赖, 已有文件, 强制搬 }
  if ((依赖.length === 0 || 强制搬) && !已有文件) 可搬.push(项)
  else 留下.push(项)
}

console.log(`AST 找到 注册通道 调用 ${调用.length} 个，${段表.length} 段，${前缀合并.size} 个前缀`)
console.log(`可搬 ${可搬.length} 个前缀 ${可搬.reduce((a, b) => a + b.段们.reduce((x, y) => x + y.项们.length, 0), 0)} 个通道`)
console.log(`留下 ${留下.length} 个前缀 ${留下.reduce((a, b) => a + b.段们.reduce((x, y) => x + y.项们.length, 0), 0)} 个通道\n`)

for (const r of 留下) {
  const 数 = r.段们.reduce((a, b) => a + b.项们.length, 0)
  const 原因 = r.已有文件 ? '文件已存在' : r.依赖.slice(0, 4).join('、') + (r.依赖.length > 4 ? ` 等${r.依赖.length}个` : '')
  console.log(`  留下 ${r.前缀.padEnd(6)} ${String(数).padStart(3)} 个  ← ${原因}`)
}

console.log('\n=== 可搬 ===')
for (const r of 可搬) {
  const 数 = r.段们.reduce((a, b) => a + b.项们.length, 0)
  console.log(`  ${r.前缀.padEnd(8)} ${String(数).padStart(3)} 个  行 ${r.段们.map((s) => `${s.起行 + 1}-${s.止行 + 1}`).join(' + ')}`)
}

if (!执行) {
  console.log('\n（演练模式，未写文件）')
  process.exit(0)
}

// ---- 执行 ----
fs.mkdirSync(目标目录, { recursive: true })

function 换算代码内路径(代码) {
  return 代码
    .replace(/\b(require|import)\('\.\.\/([^']+)'\)/g, "$1('../../$2')")
    .replace(/\b(require|import)\('\.\/([^']+)'\)/g, "$1('../$2')")
    .replace(/\b(require|import)\(`\.\.\/([^`]+)`\)/g, "$1(`../../$2`)")
    .replace(/\b(require|import)\(`\.\/([^`]+)`\)/g, "$1(`../$2`)")
}

const 行 = 原文.split(/\r?\n/)
const 删行 = new Set()
const 插入表 = new Map()
const 新增导入 = []

/**
 * --带符号=系统:截图前全屏,运行时版本;数据:挂起的重启定时器
 * 把注册IPC() 内部的局部状态一并搬进对应域文件，变成模块级。
 */
const 带符号参数 = (process.argv.find((a) => a.startsWith('--带符号=')) || '').slice(6)
const 带符号表 = new Map()
if (带符号参数) {
  for (const 组 of 带符号参数.split(';')) {
    const [前缀, 名单] = 组.split(':')
    if (前缀 && 名单) 带符号表.set(前缀, 名单.split(',').map((s) => s.trim()).filter(Boolean))
  }
}

/** 在 AST 里找这些名字的声明，递归进函数体 */
function 找声明(名字集) {
  const 命中 = []
  function 遍历(节点) {
    if (ts.isFunctionDeclaration(节点) && 节点.name && 名字集.has(节点.name.text)) {
      命中.push({ 名: 节点.name.text, 起: 节点.getStart(), 止: 节点.end })
    } else if (ts.isVariableStatement(节点)) {
      for (const 声明 of 节点.declarationList.declarations) {
        if (ts.isIdentifier(声明.name) && 名字集.has(声明.name.text)) {
          命中.push({ 名: 声明.name.text, 起: 节点.getStart(), 止: 节点.end })
        }
      }
    }
    ts.forEachChild(节点, 遍历)
  }
  遍历(源)
  return 命中
}

function 行区间(起, 止) {
  const 起行 = 原文.slice(0, 起).split(/\r?\n/).length - 1
  const 止行 = 原文.slice(0, 止).split(/\r?\n/).length - 1
  return [起行, 止行]
}

for (const r of 可搬) {
  const 段们 = r.段们
  let 代码片段 = 换算代码内路径(段们.map((s) => 原文.slice(s.起, s.止)).join('\n\n'))

  const 额外 = 带符号表.get(r.前缀)
  if (额外 && 额外.length > 0) {
    const 声明 = 找声明(new Set(额外))
    if (声明.length !== 额外.length) {
      console.error(`✗ ${r.前缀}：只找到 ${声明.length}/${额外.length} 个状态（${额外.join('、')}）`)
      process.exit(1)
    }
    声明.sort((a, b) => a.起 - b.起)
    代码片段 = 声明.map((d) => 原文.slice(d.起, d.止)).join('\n\n') + '\n\n' + 代码片段
    for (const d of 声明) {
      const [a, b] = 行区间(d.起, d.止)
      for (let i = a; i <= b; i += 1) 删行.add(i)
    }
    console.log(`  ${r.前缀} 附带状态：${额外.join('、')}`)
  }

  const 需要 = new Set()
  for (const m of 代码片段.matchAll(/[A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*/g)) {
    const 名 = m[0]
    if (具名导入.has(名) || 默认导入.has(名)) 需要.add(名)
  }

  const 按模块 = new Map()
  for (const 名 of 需要) {
    const 元 = 具名导入.get(名)
    const 是默认 = 默认导入.has(名)
    const 模块 = 元 ? 元.模块 : 默认导入.get(名)
    const 是类型 = 元 ? 元.是类型 : false
    const 键 = `${模块}|${是类型}`
    if (!按模块.has(键)) 按模块.set(键, { 模块, 是类型, 具名: [], 默认: [] })
    const 桶 = 按模块.get(键)
    if (是默认) 桶.默认.push(名)
    else 桶.具名.push(名)
  }

  const 导入行 = []
  for (const 桶 of 按模块.values()) {
    const 新路径 = 换算路径(桶.模块)
    for (const 名 of 桶.默认) 导入行.push(`import ${名} from '${新路径}'`)
    if (桶.具名.length > 0) 导入行.push(`import ${桶.是类型 ? 'type ' : ''}{ ${[...桶.具名].sort().join(', ')} } from '${新路径}'`)
  }
  const 用到基础 = [...基础导出].filter((名) => new RegExp(`(?<![\\w$])${名}(?![\\w$])`).test(代码片段) && !导入行.some((l) => l.includes(`{ ${名}`) || l.includes(`, ${名}`)))
  if (用到基础.length > 0) 导入行.push(`import { ${用到基础.join(', ')} } from './基础'`)

  const 函数名 = `注册${r.前缀.replace(/[^\w\u4e00-\u9fa5]/g, '')}通道`
  const 内容 = [
    '/**',
    ` * ${r.前缀} 域通道注册。`,
    ' *',
    ' * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。',
    ' */',
    '',
    ...导入行,
    "import type { 注册器 } from './基础'",
    '',
    `export function ${函数名}(注册通道: 注册器): void {`,
    代码片段,
    '}',
    ''
  ].join('\n')

  fs.writeFileSync(path.join(目标目录, `${r.前缀}.ts`), 内容, 'utf8')
  console.log(`写入 注册/${r.前缀}.ts`)

  for (const s of 段们) for (let i = s.起行; i <= s.止行; i += 1) 删行.add(i)
  新增导入.push(`import { ${函数名} } from './注册/${r.前缀}'`)
}

// 同前缀只在第一段位置插入一次调用
for (const r of 可搬) {
  const 首段 = r.段们[0]
  const 函数名 = `注册${r.前缀.replace(/[^\w\u4e00-\u9fa5]/g, '')}通道`
  if (!插入表.has(首段.起行)) 插入表.set(首段.起行, [])
  插入表.get(首段.起行).push(`  ${函数名}(注册通道)`)
}

const 新行 = []
for (let i = 0; i < 行.length; i += 1) {
  if (插入表.has(i)) 新行.push(...插入表.get(i))
  if (!删行.has(i)) 新行.push(行[i])
}

// 在最后一条 import 之后插入新 import
let 导入末尾 = 0
for (let i = 0; i < 新行.length; i += 1) {
  if (/^import\s/.test(新行[i])) {
    let j = i
    while (j < 新行.length && !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(新行[j])) j += 1
    导入末尾 = j + 1
    i = j
  } else if (/^\S/.test(新行[i]) && !/^\s*$/.test(新行[i]) && !/^\s*(\/\/|\/\*|\*)/.test(新行[i])) {
    break
  }
}
新行.splice(导入末尾, 0, ...新增导入)

fs.writeFileSync(源文件, 新行.join('\n'), 'utf8')
console.log(`\nipc.ts：${行.length} → ${新行.length} 行`)
