import fs from 'node:fs'
import path from 'node:path'

const 根 = path.resolve('渲染进程/新壳')
const 文件们 = [
  '新壳-色值令牌.css',
  '新壳-字体.css',
  '新壳-调色板.css',
  '新壳-分区.css',
  '新壳-交互.css',
  '新壳-打磨.css',
  '新壳-统一.css',
  '新壳-对话输入.css',
  '内库.css',
  '新壳.css'
]

function 去注释(文本) {
  return 文本.replace(/\/\*[\s\S]*?\*\//g, '')
}

function 规范化(文本) {
  return 去注释(文本)
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};:,>+~])\s*/g, '$1')
    .trim()
}

/** 顶层块扫描：返回 [{原文, 归一, 选择器, 是否规则}]，保留注释与空白 */
function 切块(文本) {
  const 块们 = []
  let 深度 = 0
  let 起 = 0
  let 引号 = ''
  for (let i = 0; i < 文本.length; i += 1) {
    const 字 = 文本[i]
    if (引号) {
      if (字 === '\\') i += 1
      else if (字 === 引号) 引号 = ''
      continue
    }
    if (字 === '"' || 字 === "'") {
      引号 = 字
      continue
    }
    if (字 === '{') 深度 += 1
    else if (字 === '}') {
      深度 -= 1
      if (深度 === 0) {
        const 原文 = 文本.slice(起, i + 1)
        const 头 = 原文.slice(0, 原文.indexOf('{')).trim()
        块们.push({
          原文,
          归一: 规范化(原文),
          选择器: 头,
          是否规则: !头.startsWith('@')
        })
        起 = i + 1
      }
    }
  }
  return 块们
}

const 已见 = new Map()
let 总块 = 0
let 重复块 = 0
let 重复字节 = 0
for (const 文件 of 文件们) {
  const 全 = path.join(根, 文件)
  if (!fs.existsSync(全)) continue
  const 文本 = fs.readFileSync(全, 'utf8')
  const 块们 = 切块(文本)
  let 文件重复 = 0
  let 文件字节 = 0
  for (const 块 of 块们) {
    if (!块.是否规则) continue
    总块 += 1
    if (已见.has(块.归一)) {
      重复块 += 1
      重复字节 += 块.原文.length
      文件重复 += 1
      文件字节 += 块.原文.length
    } else {
      已见.set(块.归一, 文件)
    }
  }
  console.log(`${文件}: 顶层规则 ${块们.filter((项) => 项.是否规则).length}，完全重复 ${文件重复}，${文件字节} B`)
}
console.log(`合计：顶层规则 ${总块}，完全重复 ${重复块}，可删 ${重复字节} B`)
