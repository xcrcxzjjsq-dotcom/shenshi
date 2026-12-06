// 分析 ipc.ts 结构：函数边界、前缀分组起止行、组间是否夹杂非通道代码
const fs = require('fs')
const path = require('path')

const 文件 = path.resolve(__dirname, '..', '主进程', 'ipc.ts')
const 行 = fs.readFileSync(文件, 'utf8').split(/\r?\n/)

console.log(`总行数：${行.length}\n`)

// 顶层声明（不缩进）
console.log('=== 顶层声明 ===')
for (let i = 0; i < 行.length; i += 1) {
  const 文本 = 行[i]
  if (/^(export\s+)?(async\s+)?function\s|^(export\s+)?const\s|^(export\s+)?let\s|^(export\s+)?interface\s|^import\s|^type\s/.test(文本)) {
    console.log(`  ${String(i + 1).padStart(5)}  ${文本.slice(0, 110)}`)
  }
}

// 通道分组：连续同一前缀算一组，记录起止
console.log('\n=== 通道分组（连续同前缀） ===')
const 注册正则 = /^(\s*)注册通道\(\s*'([^']+)'/
let 组 = null
const 组表 = []
for (let i = 0; i < 行.length; i += 1) {
  const 匹配 = 行[i].match(注册正则)
  if (匹配) {
    const 前缀 = 匹配[2].includes(':') ? 匹配[2].split(':')[0] : '(无前缀)'
    if (!组 || 组.前缀 !== 前缀) {
      组 = { 前缀, 起: i + 1, 止: i + 1, 数: 0 }
      组表.push(组)
    }
    组.止 = i + 1
    组.数 += 1
  }
}
for (const g of 组表) {
  console.log(`  ${String(g.起).padStart(5)}-${String(g.止).padEnd(5)}  ${g.前缀.padEnd(8)} ${g.数} 个`)
}
console.log(`\n共 ${组表.length} 段，${组表.reduce((a, b) => a + b.数, 0)} 个通道`)
