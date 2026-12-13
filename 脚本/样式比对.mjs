#!/usr/bin/env node
/**
 * 样式快照对比：按元素路径比较两份计算样式快照。
 *
 * 用法：
 *   node 脚本/样式比对.mjs 基线目录 对照目录 [标签]
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

const 基线目录 = path.resolve(process.argv[2] || '样式基线')
const 对照目录 = path.resolve(process.argv[3] || '样式对照')
const 标签们 = process.argv[4] ? [process.argv[4]] : ['chat-agent', 'canvas', 'settings', 'agents']

let 总差异 = 0
for (const 标签 of 标签们) {
  let 前
  let 后
  try {
    前 = JSON.parse(readFileSync(path.join(基线目录, `${标签}.json`), 'utf8'))
    后 = JSON.parse(readFileSync(path.join(对照目录, `${标签}.json`), 'utf8'))
  } catch {
    console.log(`- ${标签}：缺少快照，跳过`)
    continue
  }
  const 前表 = new Map(前.元素.map((项) => [项.键, 项]))
  const 后表 = new Map(后.元素.map((项) => [项.键, 项]))
  const 差异 = []
  for (const [键, 甲] of 前表) {
    const 乙 = 后表.get(键)
    if (!乙) {
      差异.push(`${键} :: 元素消失`)
      continue
    }
    const 字段 = []
    for (const 名 of Object.keys(甲)) {
      if (名 === '键' || 名 === '文本') continue
      if (名 === '盒') {
        for (const 子 of ['x', 'y', 'w', 'h']) {
          if (Math.abs(Number(甲.盒[子]) - Number(乙.盒[子])) > 0.6) 字段.push(`盒.${子} ${甲.盒[子]}→${乙.盒[子]}`)
        }
        continue
      }
      if (String(甲[名]) !== String(乙[名])) 字段.push(`${名} ${甲[名]}→${乙[名]}`)
    }
    if (字段.length) 差异.push(`${键} :: ${字段.slice(0, 8).join(' ; ')}${字段.length > 8 ? ` ; +${字段.length - 8}` : ''}`)
  }
  for (const 键 of 后表.keys()) if (!前表.has(键)) 差异.push(`${键} :: 新增元素`)
  总差异 += 差异.length
  console.log(`\n## ${标签}：${差异.length} 个元素有差异（基线 ${前.元素.length}，对照 ${后.元素.length}）`)
  for (const 项 of 差异.slice(0, 28)) console.log(`- ${项}`)
  if (差异.length > 28) console.log(`- …还有 ${差异.length - 28} 条`)
}
console.log(`\n合计差异元素：${总差异}`)
process.exitCode = 总差异 > 0 ? 1 : 0
