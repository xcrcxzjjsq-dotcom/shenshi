/**
 * 清理 ipc.ts 里已经没人用的 import。
 *
 * 拆分后，大量符号只在 import 行出现、正文里已搬去 注册/ 目录。
 * TS 不会因为未使用 import 报错，但它们会虚高跨域引用计数，也让文件显得没搬干净。
 *
 * 只删「在非 import 行里出现 0 次」的符号；有任何一处使用就保留。
 */

const fs = require('fs')
const path = require('path')

const 文件 = path.resolve(__dirname, '..', '主进程', 'ipc.ts')
const 行 = fs.readFileSync(文件, 'utf8').split(/\r?\n/)

// 找出所有 import 语句的行区间
const 导入块 = []
for (let i = 0; i < 行.length; i += 1) {
  if (!/^import\s/.test(行[i])) continue
  let j = i
  while (j < 行.length && !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(行[j])) j += 1
  导入块.push({ 起: i, 止: j, 原文: 行.slice(i, j + 1).join('\n') })
  i = j
}

const 导入行集 = new Set()
for (const b of 导入块) for (let i = b.起; i <= b.止; i += 1) 导入行集.add(i)

const 正文 = 行.filter((_, i) => !导入行集.has(i)).join('\n')

function 用到(名) {
  const 正则 = new RegExp(`(?<![\\w$])${名.replace(/[$]/g, '\\$')}(?![\\w$])`)
  return 正则.test(正文)
}

let 删符号 = 0
let 删整块 = 0
const 新行 = []
const 跳过 = new Set()

for (const b of 导入块) {
  const 原文 = b.原文
  const 模块匹配 = 原文.match(/from\s+['"]([^'"]+)['"]/)
  const 模块 = 模块匹配 ? 模块匹配[1] : '?'
  const 默认匹配 = 原文.match(/^import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,|from)/)
  const 具名 = 原文.match(/\{([\s\S]*?)\}/)

  const 保留默认 = 默认匹配 ? 用到(默认匹配[1]) : false
  const 保留具名 = []
  const 删掉具名 = []
  if (具名) {
    for (const 片段 of 具名[1].split(',')) {
      const 原文片段 = 片段.trim()
      if (!原文片段) continue
      const 名 = 原文片段.replace(/^type\s+/, '').split(/\s+as\s+/).pop().trim()
      if (用到(名)) 保留具名.push(原文片段)
      else 删掉具名.push(名)
    }
  }

  if (!保留默认 && 保留具名.length === 0) {
    删整块 += 1
    for (let i = b.起; i <= b.止; i += 1) 跳过.add(i)
    continue
  }

  if (删掉具名.length > 0) 删符号 += 删掉具名.length

  if (删掉具名.length === 0 && 保留默认) continue // 整块原样保留

  // 重建这条 import
  const 是类型 = /^import\s+type\s/.test(原文)
  const 部件 = []
  if (保留默认) 部件.push(默认匹配[1])
  if (保留具名.length > 0) 部件.push(`{ ${保留具名.join(', ')} }`)
  const 新语句 = `import ${是类型 ? 'type ' : ''}${部件.join(', ')} from '${模块}'`
  for (let i = b.起; i <= b.止; i += 1) 跳过.add(i)
  新行.push({ 位置: b.起, 文本: 新语句 })
}

// 组装
const 结果 = []
const 插入表 = new Map()
for (const 项 of 新行) 插入表.set(项.位置, 项.文本)
for (let i = 0; i < 行.length; i += 1) {
  if (插入表.has(i)) 结果.push(插入表.get(i))
  else if (!跳过.has(i)) 结果.push(行[i])
}

// 清理连续空行
const 压缩 = []
for (const l of 结果) {
  if (l.trim() === '' && 压缩.length > 0 && 压缩[压缩.length - 1].trim() === '') continue
  压缩.push(l)
}

fs.writeFileSync(文件, 压缩.join('\n'), 'utf8')
console.log(`删除整条 import ${删整块} 条，删除符号 ${删符号} 个`)
console.log(`行数 ${行.length} → ${压缩.length}`)
