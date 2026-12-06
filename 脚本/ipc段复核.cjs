/**
 * 独立复核：对每个「连续同前缀」段，看段内是否有语句级关键字。
 * 只要出现 const / let / if / for / try / return / await 开头的行，就不是纯注册段。
 */

const fs = require('fs')
const path = require('path')

const 行 = fs.readFileSync(path.resolve(__dirname, '..', '主进程', 'ipc.ts'), 'utf8').split(/\r?\n/)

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

const 语句正则 = /^(const|let|var|if|for|while|switch|try|catch|return|await|throw|function|class)\b/
const 结论 = []
for (const 段 of 段表) {
  const 脏行 = []
  for (let i = 段.起; i <= 段.止; i += 1) {
    const 去空白 = 行[i].trim()
    if (!去空白) continue
    if (去空白.startsWith('//') || 去空白.startsWith('*') || 去空白.startsWith('/*')) continue
    if (/^注册通道\(/.test(去空白)) continue
    // 语句级关键字出现在任何位置都算脏（参数续行不会以这些开头）
    if (语句正则.test(去空白)) 脏行.push(`${i + 1}: ${去空白.slice(0, 80)}`)
  }
  结论.push({ ...段, 脏行 })
}

const 干净 = 结论.filter((r) => r.脏行.length === 0)
const 脏 = 结论.filter((r) => r.脏行.length > 0)

console.log(`段 ${段表.length} 个`)
console.log(`干净 ${干净.length} 段，${干净.reduce((a, b) => a + b.数, 0)} 个通道`)
console.log(`含语句 ${脏.length} 段，${脏.reduce((a, b) => a + b.数, 0)} 个通道\n`)

for (const r of 脏) {
  console.log(`${r.前缀}  ${r.起 + 1}-${r.止 + 1}  ${r.数} 个`)
  for (const x of r.脏行.slice(0, 6)) console.log(`    ${x}`)
}

console.log('\n=== 干净段清单 ===')
for (const r of 干净) console.log(`${r.前缀.padEnd(8)} ${String(r.起 + 1).padStart(5)}-${String(r.止 + 1).padEnd(5)} ${String(r.数).padStart(3)}`)
