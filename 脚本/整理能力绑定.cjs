/**
 * 整理能力绑定位置：把 `const xxx = 取能力<...>(...)` 及其上方注释
 * 统一挪到文件最后一个 import 之后。
 *
 * 只为可读性：绑定块插在原 import 位置虽然合法，但会把 import 区切断，
 * 读起来像事故。跑一次即可，重复执行无副作用。
 */

const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')

function 遍历(目录, 结果 = []) {
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 全 = path.join(目录, 项.name)
    if (项.isDirectory()) 遍历(全, 结果)
    else if (项.name.endsWith('.ts')) 结果.push(全)
  }
  return 结果
}

let 处理文件 = 0
let 移动块 = 0

for (const 文件 of 遍历(主进程)) {
  const 行 = fs.readFileSync(文件, 'utf8').split('\n')
  const 跳过 = new Set()
  const 块们 = []

  for (let i = 0; i < 行.length; i++) {
    if (!/^const \S+ = 取能力</.test(行[i])) continue
    const 本块 = [行[i]]
    跳过.add(i)
    let j = i - 1
    while (j >= 0 && !跳过.has(j)) {
      const 文本 = 行[j].trim()
      if (文本 === '' || 文本.startsWith('//')) {
        本块.unshift(行[j])
        跳过.add(j)
        j--
        continue
      }
      break
    }
    块们.push(本块)
  }

  if (块们.length === 0) continue

  const 保留 = []
  for (let i = 0; i < 行.length; i++) if (!跳过.has(i)) 保留.push(行[i])

  let 最大import = -1
  for (let i = 0; i < 保留.length; i++) {
    if (/^import /.test(保留[i])) 最大import = i
    // 多行 import 的结束行：} from '...'。不认这一行，绑定块会被插进 import 中间
    if (/^\s*\}\s*from\s+['"]/.test(保留[i])) 最大import = i
  }
  if (最大import < 0) {
    console.log(`跳过（没有 import 行）：${path.relative(主进程, 文件)}`)
    continue
  }

  // 去掉块首尾多余空行，统一用一行空行与 import 区隔开
  const 整理块 = 块们.map((块) => {
    const 去空 = [...块]
    while (去空.length && 去空[0].trim() === '') 去空.shift()
    while (去空.length && 去空[去空.length - 1].trim() === '') 去空.pop()
    return 去空
  })

  const 新行 = [
    ...保留.slice(0, 最大import + 1),
    '',
    ...整理块.flatMap((块, 序) => (序 === 0 ? 块 : ['', ...块])),
    ...保留.slice(最大import + 1)
  ]

  fs.writeFileSync(文件, 新行.join('\n'), 'utf8')
  处理文件 += 1
  移动块 += 块们.length
  console.log(`整理 ${path.relative(主进程, 文件)}：${块们.length} 个绑定块`)
}

console.log(`完成：${处理文件} 个文件，${移动块} 个绑定块`)
