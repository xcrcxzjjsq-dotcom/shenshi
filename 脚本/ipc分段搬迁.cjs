/**
 * 把 ipc.ts 里按前缀成段的通道，整段搬进 主进程/注册/<前缀>.ts。
 *
 * 判据：
 *   - 按「前缀」整体判断，同前缀的所有段一起搬，避免一个域分散两地
 *   - 前缀内只要有一段引用了 ipc.ts 的顶层符号，整个前缀不搬（留给人工）
 *   - 段内的业务逻辑原样带走，不做任何改写
 *
 * 默认演练，加 --执行 才写文件。
 */

const fs = require('fs')
const path = require('path')

const 项目根 = path.resolve(__dirname, '..')
const 源文件 = path.join(项目根, '主进程', 'ipc.ts')
const 目标目录 = path.join(项目根, '主进程', '注册')
const 执行 = process.argv.includes('--执行')

const 行 = fs.readFileSync(源文件, 'utf8').split(/\r?\n/)

// ---- import 表（区分类型导入与值导入） ----
const 具名导入 = new Map() // 名 → { 模块, 是类型 }
const 默认导入 = new Map()
for (let i = 0; i < 行.length; i += 1) {
  if (!/^import\s/.test(行[i])) continue
  let 整段 = 行[i]
  let j = i
  while (!/from\s+'[^']+'\s*$/.test(整段) && j + 1 < 行.length) {
    j += 1
    整段 += '\n' + 行[j]
  }
  const 模块匹配 = 整段.match(/from\s+'([^']+)'/)
  if (!模块匹配) { i = j; continue }
  const 模块 = 模块匹配[1]
  const 整体是类型 = /^import\s+type\s/.test(整段)
  const 具名 = 整段.match(/\{([\s\S]*?)\}/)
  if (具名) {
    for (const 片段 of 具名[1].split(',')) {
      const 原文 = 片段.trim()
      if (!原文) continue
      const 是类型 = 整体是类型 || /^type\s+/.test(原文)
      const 名 = 原文.replace(/^type\s+/, '').split(/\s+as\s+/).pop().trim()
      if (名) 具名导入.set(名, { 模块, 是类型 })
    }
  }
  const 默认匹配 = 整段.match(/^import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s+from/)
  if (默认匹配) 默认导入.set(默认匹配[1], 模块)
  i = j
}

// ---- 顶层符号（含注册IPC 函数体内、缩进 2 空格的局部声明） ----
const 顶层符号 = new Set()
for (let i = 0; i < 行.length; i += 1) {
  if (!/^\S/.test(行[i])) continue
  const m = 行[i].match(/^(?:export\s+)?(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*)/)
  if (m && m[1] !== '注册IPC') 顶层符号.add(m[1])
}
// 注册IPC 函数体里缩进正好 2 空格的声明，是函数级共享，同样不能跟着段走。
// 只扫注册IPC 内部——顶层辅助函数体内的局部变量不属于此列。
const 入口行 = 行.findIndex((l) => /^export function 注册IPC\(\): void \{/.test(l))
for (let i = Math.max(0, 入口行); i < 行.length; i += 1) {
  const m = 行[i].match(/^  (?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*)/)
  if (m) 顶层符号.add(m[1])
}

/** 已抽到 注册/基础.ts 的共享导出；域文件直接从基础层引，不算阻断依赖 */
const 共享导出 = new Set(['取浏览器窗口'])

/** ipc.ts 的模块路径换算成 注册/ 目录下的相对路径 */
function 换算路径(模块) {
  if (模块 === './注册/基础') return './基础'
  if (模块.startsWith('./注册/')) return '.' + 模块.slice('./注册'.length)
  if (模块.startsWith('./')) return '.' + 模块
  if (模块.startsWith('../')) return '../' + 模块
  return 模块
}

// ---- 分段（每段止于最后一个调用的真实闭合行） ----
function 找调用结束行(起行) {
  let 深 = 0
  let 在字符串 = null
  let 在块注释 = false
  for (let i = 起行; i < 行.length; i += 1) {
    const 文本 = 行[i]
    for (let k = 0; k < 文本.length; k += 1) {
      const c = 文本[k]
      const 下一个 = 文本[k + 1]
      if (在块注释) {
        if (c === '*' && 下一个 === '/') { 在块注释 = false; k += 1 }
        continue
      }
      if (在字符串) {
        if (c === '\\') { k += 1; continue }
        if (c === 在字符串) 在字符串 = null
        continue
      }
      if (c === '/' && 下一个 === '/') break
      if (c === '/' && 下一个 === '*') { 在块注释 = true; k += 1; continue }
      if (c === "'" || c === '"' || c === '`') { 在字符串 = c; continue }
      if (c === '(') 深 += 1
      else if (c === ')') {
        深 -= 1
        if (深 === 0) return i
      }
    }
  }
  return 行.length - 1
}

const 调用表 = []
for (let i = 0; i < 行.length; i += 1) {
  const 匹配 = 行[i].match(/^\s*注册通道\(\s*'([^']+)'/)
  if (!匹配) continue
  const 前缀 = 匹配[1].includes(':') ? 匹配[1].split(':')[0] : '无前缀'
  const 止 = 找调用结束行(i)
  调用表.push({ 前缀, 起: i, 止 })
  i = 止
}

const 段表 = []
let 当前 = null
for (const 项 of 调用表) {
  if (!当前 || 当前.前缀 !== 项.前缀) {
    当前 = { 前缀: 项.前缀, 起: 项.起, 止: 项.止, 数: 0 }
    段表.push(当前)
  }
  当前.止 = 项.止
  当前.数 += 1
}

// ---- 按前缀聚合，判断依赖 ----
const 前缀段 = new Map()
for (const 段 of 段表) {
  if (!前缀段.has(段.前缀)) 前缀段.set(段.前缀, [])
  前缀段.get(段.前缀).push(段)
}

const 可搬 = []
const 留下 = []
for (const [前缀, 段们] of 前缀段) {
  const 文本 = 段们.map((s) => 行.slice(s.起, s.止 + 1).join('\n')).join('\n')
  const 依赖 = []
  for (const 名 of 顶层符号) {
    if (共享导出.has(名)) continue
    const 正则 = new RegExp(`(?<![\\w$])${名.replace(/[$]/g, '\\$')}(?![\\w$])`)
    if (正则.test(文本)) 依赖.push(名)
  }
  if (依赖.length === 0) 可搬.push({ 前缀, 段们 })
  else 留下.push({ 前缀, 段们, 依赖 })
}

可搬.sort((a, b) => a.段们[0].起 - b.段们[0].起)

console.log(`可整体搬走 ${可搬.length} 个前缀，${可搬.reduce((a, b) => a + b.段们.reduce((x, y) => x + y.数, 0), 0)} 个通道`)
console.log(`留下 ${留下.length} 个前缀，${留下.reduce((a, b) => a + b.段们.reduce((x, y) => x + y.数, 0), 0)} 个通道\n`)
for (const r of 留下) console.log(`  留下 ${r.前缀.padEnd(6)} ${String(r.段们.reduce((a, b) => a + b.数, 0)).padStart(2)} 个  ← ${r.依赖.join('、')}`)

console.log('\n=== 可搬前缀 ===')
for (const r of 可搬) console.log(`  ${r.前缀.padEnd(8)} ${String(r.段们.reduce((a, b) => a + b.数, 0)).padStart(3)} 个  段 ${r.段们.map((s) => `${s.起 + 1}-${s.止 + 1}`).join(' + ')}`)

if (!执行) {
  console.log('\n（演练模式，未写文件）')
  process.exit(0)
}

// ---- 执行 ----
fs.mkdirSync(目标目录, { recursive: true })

const 待删行 = new Set()
const 插入 = new Map()

for (const r of 可搬) {
  const 代码行 = []
  for (const 段 of r.段们) {
    for (let i = 段.起; i <= 段.止; i += 1) 代码行.push(行[i])
  }
  // 内联类型导入 import('../X') 在 注册/ 目录下要多一层
  const 代码 = 代码行
    .join('\n')
    .replace(/import\('\.\.\//g, "import('../../")

  const 需要 = new Set()
  const 标识符 = /[A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*/g
  let m
  while ((m = 标识符.exec(代码))) {
    const 名 = m[0]
    if (具名导入.has(名) || 默认导入.has(名)) 需要.add(名)
  }

  const 按模块 = new Map()
  for (const 名 of 需要) {
    const 元 = 具名导入.get(名)
    const 是默认 = 默认导入.has(名)
    const 模块 = 元 ? 元.模块 : 默认导入.get(名)
    const 是类型 = 元 ? 元.是类型 : false
    const 键 = `${模块}|${是类型 ? 'type' : 'value'}`
    if (!按模块.has(键)) 按模块.set(键, { 模块, 是类型, 具名: [], 默认: [] })
    const 桶 = 按模块.get(键)
    if (是默认) 桶.默认.push(名)
    else 桶.具名.push(名)
  }
  const 导入行 = []
  for (const 桶 of 按模块.values()) {
    const 新路径 = 换算路径(桶.模块)
    for (const 默认名 of 桶.默认) 导入行.push(`import ${默认名} from '${新路径}'`)
    if (桶.具名.length > 0) {
      const 排好 = [...桶.具名].sort()
      导入行.push(`import ${桶.是类型 ? 'type ' : ''}{ ${排好.join(', ')} } from '${新路径}'`)
    }
  }
  // 用到共享导出时，从基础层引
  const 用到共享 = [...共享导出].filter((名) => {
    const 正则 = new RegExp(`(?<![\\w$])${名}(?![\\w$])`)
    return 正则.test(代码) && !导入行.some((l) => l.includes(`{ ${名}`) || l.includes(`, ${名}`))
  })
  if (用到共享.length > 0) 导入行.push(`import { ${用到共享.join(', ')} } from './基础'`)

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
    ...代码.split('\n'),
    '}',
    ''
  ].join('\n')

  fs.writeFileSync(path.join(目标目录, `${r.前缀}.ts`), 内容, 'utf8')

  for (const 段 of r.段们) for (let i = 段.起; i <= 段.止; i += 1) 待删行.add(i)
  const 首行 = Math.min(...r.段们.map((s) => s.起))
  if (!插入.has(首行)) 插入.set(首行, [])
  插入.get(首行).push({ 函数名, 前缀: r.前缀 })
}

// 生成新 ipc.ts
const 新行 = []
for (let i = 0; i < 行.length; i += 1) {
  if (插入.has(i)) for (const 项 of 插入.get(i)) 新行.push(`  ${项.函数名}(注册通道)`)
  if (!待删行.has(i)) 新行.push(行[i])
}

// 加 import
let 插入位 = 0
for (let i = 0; i < 新行.length; i += 1) {
  if (/^import\s/.test(新行[i])) {
    // 找到这个 import 语句的结束行
    let j = i
    while (j < 新行.length && !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(新行[j])) j += 1
    插入位 = j + 1
    i = j
  }
}
const 新增导入 = 可搬.map((r) => `import { 注册${r.前缀.replace(/[^\w\u4e00-\u9fa5]/g, '')}通道 } from './注册/${r.前缀}'`)
新行.splice(插入位, 0, ...新增导入)

fs.writeFileSync(源文件, 新行.join('\n'), 'utf8')
console.log(`\n已写入 ${可搬.length} 个域文件`)
console.log(`ipc.ts：${行.length} → ${新行.length} 行`)
