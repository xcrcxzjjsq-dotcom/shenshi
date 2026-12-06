/**
 * ipc.ts 拆分可行性分析（只读，不改文件）。
 *
 * 1. 找出 ipc.ts 的顶层声明（局部函数/变量）——这些不能跟着通道搬走
 * 2. 找出所有顶层 注册通道(...) 调用，按前缀分组
 * 3. 对每个调用块，扫描引用的标识符，判断是否碰了顶层声明
 * 4. 输出：可搬 / 必须留下，及其原因
 */

const fs = require('fs')
const path = require('path')

const 文件 = path.resolve(__dirname, '..', '主进程', 'ipc.ts')
const 源 = fs.readFileSync(文件, 'utf8')

// ---- 1. 顶层声明 ----
const 顶层符号 = new Set()
const 顶层正则 = /^(?:export\s+)?(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*)/gm
let 匹配
while ((匹配 = 顶层正则.exec(源))) 顶层符号.add(匹配[1])

// ---- 2. 提取 注册IPC 函数体，扫描顶层 注册通道 调用 ----
const 入口位置 = 源.indexOf('export function 注册IPC(): void {')
if (入口位置 < 0) {
  console.log('找不到 注册IPC 入口')
  process.exit(1)
}

function 跳过字符串(文本, 位置) {
  const 引号 = 文本[位置]
  let i = 位置 + 1
  while (i < 文本.length) {
    if (文本[i] === '\\') { i += 2; continue }
    if (文本[i] === 引号) return i + 1
    if (引号 === '`' && 文本[i] === '$' && 文本[i + 1] === '{') {
      // 模板插值：跳到配对的 }
      let 深 = 1
      i += 2
      while (i < 文本.length && 深 > 0) {
        if (文本[i] === '{') 深 += 1
        else if (文本[i] === '}') 深 -= 1
        else if (文本[i] === '"' || 文本[i] === "'" || 文本[i] === '`') i = 跳过字符串(文本, i) - 1
        i += 1
      }
      continue
    }
    i += 1
  }
  return i
}

function 提取调用(文本, 起点) {
  // 起点指向 '注册通道('，返回 [完整片段, 结束位置]
  let i = 起点 + '注册通道'.length
  while (i < 文本.length && 文本[i] !== '(') i += 1
  let 深 = 0
  const 始 = 起点
  while (i < 文本.length) {
    const c = 文本[i]
    if (c === '"' || c === "'" || c === '`') { i = 跳过字符串(文本, i); continue }
    if (c === '(') 深 += 1
    else if (c === ')') {
      深 -= 1
      if (深 === 0) return [文本.slice(始, i + 1), i + 1]
    }
    i += 1
  }
  return [文本.slice(始), 文本.length]
}

const 调用表 = []
let 扫描位 = 入口位置
while (true) {
  const 位置 = 源.indexOf('注册通道(', 扫描位)
  if (位置 < 0) break
  const [片段, 结束] = 提取调用(源, 位置)
  const 名匹配 = 片段.match(/^注册通道\(\s*'([^']+)'/)
  调用表.push({
    起点: 位置,
    终点: 结束,
    通道: 名匹配 ? 名匹配[1] : '(解析失败)',
    片段
  })
  扫描位 = 结束
}

// ---- 3. 判断每个调用块是否碰顶层符号 ----
const 关键字 = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'await', 'async', 'new', 'typeof', 'function', 'const', 'let', 'var', 'true', 'false', 'null', 'undefined', 'this', 'String', 'Number', 'Boolean', 'Array', 'Object', 'Promise', 'Error', 'JSON', 'Math', 'Date', 'RegExp', 'try'])

function 引用顶层(片段) {
  const 命中 = new Set()
  const 标识符 = /[A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*/g
  let m
  while ((m = 标识符.exec(片段))) {
    const 名 = m[0]
    if (关键字.has(名)) continue
    if (顶层符号.has(名)) 命中.add(名)
  }
  return [...命中]
}

const 分组 = new Map()
for (const 项 of 调用表) {
  const 前缀 = 项.通道.includes(':') ? 项.通道.split(':')[0] : '(无前缀)'
  const 依赖 = 引用顶层(项.片段)
  if (!分组.has(前缀)) 分组.set(前缀, { 可搬: [], 需留下: [] })
  const 组 = 分组.get(前缀)
  if (依赖.length === 0) 组.可搬.push(项.通道)
  else 组.需留下.push({ 通道: 项.通道, 依赖 })
}

console.log(`顶层声明 ${顶层符号.size} 个：${[...顶层符号].join('、')}\n`)
console.log(`注册通道调用 ${调用表.length} 个，${分组.size} 种前缀\n`)

let 可搬总 = 0
let 留下总 = 0
const 排序 = [...分组.entries()].sort((a, b) => (b[1].可搬.length + b[1].需留下.length) - (a[1].可搬.length + a[1].需留下.length))
for (const [前缀, 组] of 排序) {
  可搬总 += 组.可搬.length
  留下总 += 组.需留下.length
  const 标记 = 组.需留下.length === 0 ? '✔ 可整块搬' : `⚠ ${组.需留下.length} 个要留`
  console.log(`${前缀.padEnd(8)} 可搬 ${String(组.可搬.length).padStart(2)} / 留 ${String(组.需留下.length).padStart(2)}  ${标记}`)
  for (const 项 of 组.需留下) console.log(`            ↳ ${项.通道}  依赖：${项.依赖.join('、')}`)
}
console.log(`\n合计：可搬 ${可搬总}，需留下 ${留下总}`)
