import fs from 'node:fs'
import path from 'node:path'

const 根 = path.resolve('渲染进程/新壳')
const 主入口 = path.resolve('渲染进程/主入口.tsx')
const 文件顺序 = [
  '新壳.css',
  '新壳-字体.css',
  '新壳-分区.css',
  '新壳-打磨.css',
  '新壳-交互.css',
  '新壳-统一.css',
  '内库.css',
  '新壳-对话输入.css',
  '新壳-调色板.css',
  '新壳-色值令牌.css'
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

/** 返回顶层块范围；只处理花括号层级 0 的块 */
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
        const 止 = i + 1
        const 原文 = 文本.slice(起, 止)
        const 头 = 原文.slice(0, 原文.indexOf('{')).trim()
        块们.push({
          起,
          止,
          原文,
          归一: 规范化(原文),
          是否规则: !头.startsWith('@')
        })
        起 = 止
      }
    }
  }
  return 块们
}

function 删除重复规则(文本, 已见) {
  const 删除范围 = []
  for (const 块 of 切块(文本)) {
    if (!块.是否规则) continue
    if (已见.has(块.归一)) {
      删除范围.push([块.起, 块.止])
    } else {
      已见.set(块.归一, true)
    }
  }
  if (!删除范围.length) return { 文本, 删除: 0, 字节: 0 }
  let 出 = ''
  let 上次 = 0
  let 字节 = 0
  for (const [起, 止] of 删除范围) {
    出 += 文本.slice(上次, 起)
    字节 += 止 - 起
    上次 = 止
  }
  出 += 文本.slice(上次)
  return { 文本: 出, 删除: 删除范围.length, 字节 }
}

const 已见 = new Map()
let 总删除 = 0
let 总字节 = 0
for (const 文件 of 文件顺序) {
  const 全 = path.join(根, 文件)
  const 原文 = fs.readFileSync(全, 'utf8')
  const 结果 = 删除重复规则(原文, 已见)
  if (结果.删除) {
    fs.writeFileSync(全, 结果.文本, 'utf8')
    总删除 += 结果.删除
    总字节 += 结果.字节
    console.log(`${文件}: 删除完全重复规则 ${结果.删除} 条，${结果.字节} B`)
  }
}

// 把最大的 新壳.css 按顶层分区拆成三份；先备份到临时文件
const 大文件 = path.join(根, '新壳.css')
const 大文本 = fs.readFileSync(大文件, 'utf8')
const 标记1 = '/* ============================== 编排画布 ============================== */'
const 标记2 = '/* ------------------------------ 编码工作区 ------------------------------ */'
const 位置1 = 大文本.indexOf(标记1)
const 位置2 = 大文本.indexOf(标记2, 位置1 + 1)
if (位置1 < 0 || 位置2 < 0) throw new Error('找不到 新壳.css 的分区标记')

const 外壳 = 大文本.slice(0, 位置1)
const 工作区 = 大文本.slice(位置1, 位置2)
const 模型与编码 = 大文本.slice(位置2)
fs.writeFileSync(path.join(根, '新壳-外壳.css'), 外壳, 'utf8')
fs.writeFileSync(path.join(根, '新壳-工作区.css'), 工作区, 'utf8')
fs.writeFileSync(path.join(根, '新壳-模型与编码.css'), 模型与编码, 'utf8')

const 入口文本 = fs.readFileSync(主入口, 'utf8')
const 入口新 = 入口文本.replace(
  "import './新壳/新壳.css'",
  "import './新壳/新壳-外壳.css'\nimport './新壳/新壳-工作区.css'\nimport './新壳/新壳-模型与编码.css'"
)
if (入口新 === 入口文本) throw new Error('主入口.tsx 没有找到 新壳.css 导入')
fs.writeFileSync(主入口, 入口新, 'utf8')
fs.unlinkSync(大文件)

console.log(`CSS 完全重复规则删除 ${总删除} 条，${总字节} B`)
console.log(`新壳.css 拆分为：外壳 ${外壳.length} B / 工作区 ${工作区.length} B / 模型与编码 ${模型与编码.length} B`)
