// 统计主进程全部注册通道的前缀分布，用于判断「未托管」的构成
const fs = require('fs')
const path = require('path')

const 根 = path.resolve(__dirname, '..', '主进程')
const 文件表 = []
function 遍历(目录) {
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 全 = path.join(目录, 项.name)
    if (项.isDirectory()) 遍历(全)
    else if (项.name.endsWith('.ts')) 文件表.push(全)
  }
}
遍历(根)

const 正则 = /注册通道\(\s*'([^']+)'/g
const 计数 = new Map()
let 总 = 0
const 明细 = new Map()

for (const 文件 of 文件表) {
  const 文本 = fs.readFileSync(文件, 'utf8')
  let 匹配
  while ((匹配 = 正则.exec(文本))) {
    总 += 1
    const 通道 = 匹配[1]
    const 冒号 = 通道.indexOf(':')
    const 前缀 = 冒号 >= 0 ? 通道.slice(0, 冒号) : '(无前缀)'
    计数.set(前缀, (计数.get(前缀) || 0) + 1)
    if (!明细.has(前缀)) 明细.set(前缀, new Set())
    明细.get(前缀).add(path.relative(根, 文件).replace(/\\/g, '/'))
  }
}

const 排序 = [...计数.entries()].sort((a, b) => b[1] - a[1])
console.log(`注册通道总计：${总} 个，前缀 ${排序.length} 种\n`)
for (const [前缀, 数] of 排序) {
  const 文件们 = [...明细.get(前缀)].join(' , ')
  console.log(`${String(数).padStart(4)}  ${前缀.padEnd(8)}  ${文件们}`)
}
