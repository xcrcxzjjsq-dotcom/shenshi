/**
 * 检查 ipc.ts 里每个「连续同前缀」段是否纯净：
 * 段内每一行要么是 注册通道 的一部分，要么是空行/注释。
 * 纯净 = 可以按行整段切走；不纯净 = 必须人工处理。
 */

const fs = require('fs')
const path = require('path')

const 文件 = path.resolve(__dirname, '..', '主进程', 'ipc.ts')
const 行 = fs.readFileSync(文件, 'utf8').split(/\r?\n/)

const 段表 = []
let 当前 = null

for (let i = 0; i < 行.length; i += 1) {
  const 文本 = 行[i]
  const 匹配 = 文本.match(/^(\s*)注册通道\(\s*'([^']+)'/)
  if (匹配) {
    const 前缀 = 匹配[2].includes(':') ? 匹配[2].split(':')[0] : '(无前缀)'
    if (!当前 || 当前.前缀 !== 前缀) {
      当前 = { 前缀, 起: i, 止: i, 数: 0 }
      段表.push(当前)
    }
    当前.止 = i
    当前.数 += 1
  }
}

// 逐段检查纯净度：从段首到段尾之间，是否有非注册通道语句
const 结果 = []
for (const 段 of 段表) {
  const 异常 = []
  // 段首到段尾的所有行；注册通道可能跨多行，用括号深度跟踪
  let 深 = 0
  let 在调用内 = false
  for (let i = 段.起; i <= 段.止; i += 1) {
    const 文本 = 行[i]
    const 去空白 = 文本.trim()
    if (去空白 === '' || 去空白.startsWith('//') || 去空白.startsWith('/*') || 去空白.startsWith('*')) {
      if (深 === 0 && !在调用内) continue
    }
    if (深 === 0 && !在调用内 && !/^\s*注册通道\(/.test(文本)) {
      异常.push(`${i + 1}: ${去空白.slice(0, 90)}`)
      continue
    }
    // 逐字符跟踪括号
    for (let k = 0; k < 文本.length; k += 1) {
      const c = 文本[k]
      if (c === '/' && 文本[k + 1] === '/') break
      if (c === '(') { 深 += 1; 在调用内 = true }
      else if (c === ')') { 深 -= 1; if (深 <= 0) { 深 = 0; 在调用内 = false } }
    }
  }
  结果.push({ ...段, 异常 })
}

console.log(`共 ${段表.length} 段\n`)
const 纯净 = 结果.filter((r) => r.异常.length === 0)
const 不纯 = 结果.filter((r) => r.异常.length > 0)
console.log(`纯净段 ${纯净.length} 个，合计 ${纯净.reduce((a, b) => a + b.数, 0)} 个通道`)
console.log(`不纯段 ${不纯.length} 个，合计 ${不纯.reduce((a, b) => a + b.数, 0)} 个通道\n`)

console.log('=== 不纯段明细 ===')
for (const r of 不纯) {
  console.log(`\n${r.前缀}  ${r.起 + 1}-${r.止 + 1}  ${r.数} 个通道`)
  for (const x of r.异常) console.log(`    ${x}`)
}

console.log('\n=== 纯净段（可整段切） ===')
for (const r of 纯净) {
  console.log(`${r.前缀.padEnd(8)} ${String(r.起 + 1).padStart(5)}-${String(r.止 + 1).padEnd(5)} ${String(r.数).padStart(3)} 个`)
}
