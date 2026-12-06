/**
 * 对每个「连续同前缀」段，统计它引用了 ipc.ts 的哪些顶层符号。
 * 顶层符号只被一个段引用 → 跟着搬走；被多个段引用 → 必须留下或抽公共。
 */

const fs = require('fs')
const path = require('path')

const 行 = fs.readFileSync(path.resolve(__dirname, '..', '主进程', 'ipc.ts'), 'utf8').split(/\r?\n/)

// 顶层符号（ipc.ts 里本地定义的）
const 顶层 = new Map()
const 声明正则 = /^(?:export\s+)?(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_\u4e00-\u9fa5][\w$\u4e00-\u9fa5]*)/
for (let i = 0; i < 行.length; i += 1) {
  if (!/^\S/.test(行[i])) continue // 只认不缩进的顶层声明
  const m = 行[i].match(声明正则)
  if (m && m[1] !== '注册IPC') 顶层.set(m[1], i + 1)
}

// 段
const 段表 = []
let 当前 = null
for (let i = 0; i < 行.length; i += 1) {
  const 匹配 = 行[i].match(/^\s*注册通道\(\s*'([^']+)'/)
  if (匹配) {
    const 前缀 = 匹配[1].includes(':') ? 匹配[1].split(':')[0] : '无前缀'
    if (!当前 || 当前.前缀 !== 前缀) {
      当前 = { 前缀, 起: i, 止: i, 数: 0 }
      段表.push(当前)
    }
    当前.止 = i
    当前.数 += 1
  }
}

// 每个段扫顶层符号
const 符号使用者 = new Map()
for (const 名 of 顶层.keys()) 符号使用者.set(名, new Set())
for (const 段 of 段表) {
  const 文本 = 行.slice(段.起, 段.止 + 1).join('\n')
  for (const 名 of 顶层.keys()) {
    const 正则 = new RegExp(`(?<![\\w$])${名.replace(/[$]/g, '\\$')}(?![\\w$])`, 'g')
    if (正则.test(文本)) 符号使用者.get(名).add(段)
  }
}

console.log('=== 顶层符号 被哪些段引用 ===')
for (const [名, 段集] of 符号使用者) {
  if (段集.size === 0) { console.log(`${名}：无引用（死代码？）`); continue }
  const 列表 = [...段集].map((s) => `${s.前缀}@${s.起 + 1}`).join(' , ')
  console.log(`${名.padEnd(14)} ${段集.size} 段：${列表}`)
}

console.log('\n=== 段 → 依赖的顶层符号 ===')
for (const 段 of 段表) {
  const 依赖 = []
  for (const [名, 段集] of 符号使用者) if (段集.has(段)) 依赖.push(名)
  if (依赖.length > 0) console.log(`${段.前缀.padEnd(8)} ${String(段.起 + 1).padStart(5)}-${String(段.止 + 1).padEnd(5)} ${String(段.数).padStart(2)}个  ← ${依赖.join('、')}`)
}
