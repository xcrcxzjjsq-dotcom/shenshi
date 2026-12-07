#!/usr/bin/env node
/**
 * 跨层契约自检：把「IPC 通道写了没人接」「事件发了没人收」从运行时静默失败
 * 变成可执行的检查项。
 *
 * 检查四件事：
 *   1. preload 调用的 invoke 通道，主进程是否注册了 handler
 *   2. 主进程注册的 handler，preload 是否有调用方（孤儿通道）
 *   3. 主进程发送的事件，preload 是否暴露、渲染层是否真的订阅
 *   4. preload 暴露的事件，主进程是否真的发送过（死订阅）
 *
 * 无法静态判定的少数通道写在 脚本/契约白名单.json 里，必须写明原因。
 * 用法：node 脚本/契约检查.mjs
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const 根 = join(dirname(fileURLToPath(import.meta.url)), '..')
const 主进程目录 = join(根, '主进程')
const 渲染目录 = join(根, '渲染进程')
const 白名单路径 = join(根, '脚本', '契约白名单.json')

function 遍历(目录, 后缀们) {
  const 结果 = []
  for (const 名 of readdirSync(目录)) {
    const 全 = join(目录, 名)
    const 状态 = statSync(全)
    if (状态.isDirectory()) 结果.push(...遍历(全, 后缀们))
    else if (后缀们.some((后缀) => 名.endsWith(后缀))) 结果.push(全)
  }
  return 结果
}

function 读(文件) {
  return readFileSync(文件, 'utf8')
}

function 采集(文本们, 正则) {
  const 结果 = []
  for (const { 文件, 文本 } of 文本们) {
    for (const 匹配 of 文本.matchAll(正则)) {
      const 值 = 匹配[1] || 匹配[2]
      if (值) 结果.push({ 频道: 值, 文件: relative(根, 文件) })
    }
  }
  return 结果
}

const 主进程文件 = 遍历(主进程目录, ['.ts']).map((文件) => ({ 文件, 文本: 读(文件) }))
const 渲染文件 = 遍历(渲染目录, ['.ts', '.tsx']).map((文件) => ({ 文件, 文本: 读(文件) }))
const preload文件 = 主进程文件.find((项) => 项.文件.endsWith('preload.ts'))
if (!preload文件) {
  console.error('找不到 主进程/preload.ts，终止检查')
  process.exit(2)
}

// ---------- 1/2. invoke 通道双向差集 ----------
const 已注册 = 采集(主进程文件, /注册通道\(\s*'([^']+)'/g)
const 已注册原生 = 采集(主进程文件, /ipcMain\.handle\(\s*'([^']+)'/g)
// 办公文档、桌宠等独立窗口有各自的预加载脚本，凡是主进程里的 ipcRenderer.invoke 都算调用方
const 已调用 = 采集(主进程文件, /ipcRenderer\.invoke\(\s*'([^']+)'/g)

const 注册集合 = new Set([...已注册, ...已注册原生].map((项) => 项.频道))
const 调用集合 = new Set(已调用.map((项) => 项.频道))

const 缺处理器 = [...调用集合].filter((频道) => !注册集合.has(频道)).sort()
const 孤兒通道 = [...注册集合].filter((频道) => !调用集合.has(频道)).sort()

// ---------- 3/4. 事件通道 ----------
// 主进程发送：广播('x') / 广播全部('x') / webContents.send('x') / 广播(频道.X)
const 频道映射 = new Map()
const 总线 = 主进程文件.find((项) => 项.文件.endsWith('事件总线.ts'))
if (总线) {
  const 块 = 总线.文本.match(/export const 频道 = \{([\s\S]*?)\}/)
  if (块) {
    for (const 行 of 块[1].split('\n')) {
      const 匹配 = 行.match(/^\s*([\w\u4e00-\u9fa5]+):\s*'([^']+)'/)
      if (匹配) 频道映射.set(匹配[1], 匹配[2])
    }
  }
}

const 已发送 = []
for (const { 文件, 文本 } of 主进程文件) {
  for (const 匹配 of 文本.matchAll(/(?:广播|广播全部)\(\s*频道\.([\w\u4e00-\u9fa5]+)/g)) {
    const 频道 = 频道映射.get(匹配[1])
    if (频道) 已发送.push({ 频道, 文件: relative(根, 文件) })
  }
  for (const 匹配 of 文本.matchAll(/(?:广播|广播全部)\(\s*'([^']+)'/g)) {
    已发送.push({ 频道: 匹配[1], 文件: relative(根, 文件) })
  }
  for (const 匹配 of 文本.matchAll(/webContents\.send\(\s*'([^']+)'/g)) {
    已发送.push({ 频道: 匹配[1], 文件: relative(根, 文件) })
  }
}

// preload 暴露的事件：[{ 键, 频道 }]（不同命名空间可能有同名属性，不能按属性名去重）
const 暴露事件 = []
{
  const 行们 = preload文件.文本.split('\n')
  for (let 序 = 0; 序 < 行们.length; 序 += 1) {
    const 订阅匹配 = 行们[序].match(/订阅<[^>]*>\(\s*'([^']+)'/)
    if (!订阅匹配) continue
    for (let 回看 = 0; 回看 <= 3 && 序 - 回看 >= 0; 回看 += 1) {
      const 键匹配 = 行们[序 - 回看].match(/^\s*([\w\u4e00-\u9fa5]+):\s*\(/)
      if (键匹配) {
        暴露事件.push({ 键: 键匹配[1], 频道: 订阅匹配[1] })
        break
      }
    }
  }
}

const 渲染源码 = 渲染文件.map((项) => 项.文本).join('\n')
const 发送集合 = new Set(已发送.map((项) => 项.频道))
const 已订阅频道 = new Set()

const 事件无接收 = []
for (const { 键, 频道 } of 暴露事件) {
  const 被引用 = new RegExp(`\\.${键}\\s*\\(`).test(渲染源码)
  if (被引用) 已订阅频道.add(频道)
  else 事件无接收.push({ 频道, 键 })
}
const 无发送方 = 暴露事件.filter(({ 频道 }) => !发送集合.has(频道))

// 主进程发送了、但 preload 根本没暴露的频道
const 暴露频道集合 = new Set(暴露事件.map((项) => 项.频道))
const 未暴露 = [...发送集合].filter((频道) => !暴露频道集合.has(频道)).sort()

// ---------- 5. 渲染层调用的桥接方法必须在 preload 中存在 ----------
// preload 用两层对象字面量暴露：桥.命名空间.方法。渲染层写错方法名时
// 运行期只会得到 undefined 调用错误，这里提前拦下来。
const 命名空间表 = new Map()
{
  let 当前命名空间 = ''
  for (const 行 of preload文件.文本.split('\n')) {
    const 命名空间匹配 = 行.match(/^  ([\w\u4e00-\u9fa5]+):\s*\{/)
    if (命名空间匹配) {
      当前命名空间 = 命名空间匹配[1]
      命名空间表.set(当前命名空间, new Set())
      continue
    }
    if (/^  \}/.test(行)) {
      当前命名空间 = ''
      continue
    }
    // 同一行可能声明多个方法（用逗号分隔），逐个抓取
    if (当前命名空间 && /^ {4}\S/.test(行)) {
      // 值为函数或子命名空间（如 系统.窗口控制）都算已暴露
      for (const 方法匹配 of 行.matchAll(/(?:^|,)\s*([\w\u4e00-\u9fa5]+):\s*(?:\(|async\b|function\b|\{)/g)) {
        命名空间表.get(当前命名空间).add(方法匹配[1])
      }
    }
  }
}

const 桥接调用 = []
for (const { 文件, 文本 } of 渲染文件) {
  for (const 匹配 of 文本.matchAll(/(?:桥|window\.神识)\.([\w\u4e00-\u9fa5]+)\.([\w\u4e00-\u9fa5]+)/g)) {
    if (!命名空间表.has(匹配[1])) continue
    桥接调用.push({ 命名空间: 匹配[1], 方法: 匹配[2], 文件: relative(根, 文件) })
  }
}

const 未知桥接 = []
const 已见 = new Set()
for (const 项 of 桥接调用) {
  const 键 = `${项.命名空间}.${项.方法}`
  if (已见.has(键)) continue
  已见.add(键)
  if (!命名空间表.get(项.命名空间).has(项.方法)) {
    未知桥接.push({ 频道: 键, 文件: 项.文件 })
  }
}

// ---------- 白名单 ----------
let 白名单 = []
if (existsSync(白名单路径)) {
  try {
    白名单 = JSON.parse(读(白名单路径)).允许 || []
  } catch (错误) {
    console.error(`白名单解析失败：${错误.message}`)
    process.exit(2)
  }
}
const 已豁免 = (类型, 频道) => 白名单.some((项) => 项.类型 === 类型 && 项.频道 === 频道)

const 分组 = [
  { 类型: '缺少处理器', 列表: 缺处理器.map((频道) => ({ 频道 })) },
  { 类型: '孤儿通道', 列表: 孤兒通道.map((频道) => ({ 频道 })) },
  { 类型: '事件无订阅', 列表: 事件无接收 },
  { 类型: '事件无发送方', 列表: 无发送方 },
  { 类型: '事件未在 preload 暴露', 列表: 未暴露.map((频道) => ({ 频道 })) },
  { 类型: '未知桥接方法', 列表: 未知桥接 }
]

let 未通过 = 0
console.log('跨层契约检查')
console.log(`  主进程：${主进程文件.length} 个文件；渲染层：${渲染文件.length} 个文件`)
console.log(`  invoke：调用 ${调用集合.size} 个 / 注册 ${注册集合.size} 个`)
console.log(`  事件：发送 ${发送集合.size} 个 / preload 暴露 ${暴露事件.length} 个 / 渲染层订阅 ${已订阅频道.size} 个\n`)

for (const { 类型, 列表 } of 分组) {
  const 有效 = 列表.filter((项) => !已豁免(类型, 项.频道))
  if (!有效.length) continue
  未通过 += 有效.length
  console.log(`[${类型}] ${有效.length} 项`)
  for (const 项 of 有效) {
    const 位置 = 项.文件 ? `  ${项.文件}` : ''
    console.log(`  - ${项.频道}${项.键 ? `（preload.事件.${项.键}）` : ''}${位置}`)
  }
  console.log('')
}

if (未通过) {
  console.log(`未通过：${未通过} 项。确认后请写进 脚本/契约白名单.json（需注明原因），或修复对应通道。`)
  process.exit(1)
}

console.log('全部通过：没有未豁免的跨层契约问题。')
