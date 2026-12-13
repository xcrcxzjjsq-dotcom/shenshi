#!/usr/bin/env node
/**
 * 把新壳样式装进三层显式层叠，并去掉两类特异性债。
 *
 * - x-基础：原本没有 :root 前缀的普通声明，保留原选择器、源码顺序与特异性；
 * - x-覆盖：原本带 :root 重复前缀的普通声明，放到基础层之后，用层序承担原来的“压过基础样式”；
 * - x-优先：所有原 !important 声明，放到最后，用层序承担原来的最高优先级。
 *
 * 原 :root 重复前缀从选择器里移除；body 作用域保持不变。
 *
 * 用法：
 *   node 脚本/样式分层.mjs           预演
 *   node 脚本/样式分层.mjs --write   写入
 *   node 脚本/样式分层.mjs --restore 从 git 还原清单内样式
 */
import fs from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'

const 根 = path.resolve(import.meta.dirname, '..')
const 新壳 = path.join(根, '渲染进程', '新壳')
const 写回 = process.argv.includes('--write')
const 还原 = process.argv.includes('--restore')

const 层表 = [
  '新壳-基础外壳.css',
  '新壳-对话与工作台.css',
  '新壳-导航与字体.css',
  '新壳-打磨.css',
  '新壳-交互层.css',
  '新壳-统一与内库.css',
  '新壳-令牌与配色.css',
  '新壳-界面重构.css',
  '新壳-重做与自适应.css',
  '新壳-窗口与设置Win11.css',
  '新壳-收口与细节.css',
  '新壳-Agent.css',
  '新壳-字体收口.css',
  '新壳-底部栏.css',
  '工具面板.css',
  '新壳-对话台.css',
  '浮窗.css',
  '页浮窗.css'
]

if (还原) {
  const { execFileSync } = await import('node:child_process')
  for (const 文件 of 层表) execFileSync('git', ['checkout', '--', path.join('渲染进程', '新壳', 文件)], { cwd: 根, stdio: 'inherit' })
  console.log(`已还原 ${层表.length} 个样式文件`)
  process.exit(0)
}

function 去根(选择器) {
  return 选择器
    .replace(/(?::root){2,}(?=\[)/g, '')
    .replace(/(?::root){2,}\s+body/g, 'body')
}

function 有根(选择器) {
  return /(?::root){2,}/.test(选择器)
}

function 上下文链(规则) {
  const 链 = []
  let 父 = 规则.parent
  while (父 && 父.type !== 'root') {
    if (父.type === 'atrule' && !/^layer$/i.test(父.name)) 链.unshift({ name: 父.name, params: 父.params })
    父 = 父.parent
  }
  return 链
}

function 建层(name, before = '\n') {
  const 层 = postcss.atRule({ name: 'layer', params: name })
  层.raws.before = before
  return 层
}

let 改文件 = 0
let 去重要 = 0
let 去根数 = 0
let 覆盖规则 = 0
for (const 文件 of 层表) {
  const 全 = path.join(新壳, 文件)
  if (!fs.existsSync(全)) continue
  const 前 = fs.readFileSync(全, 'utf8')
  if (前.includes('@layer x-基础')) {
    console.log(`${文件}：已分层，跳过`)
    continue
  }
  const 根节点 = postcss.parse(前, { from: 全 })
  const 基础 = 建层('x-基础')
  const 覆盖 = 建层('x-覆盖')
  const 优先 = 建层('x-优先', '\n\n')
  const 覆盖项 = []
  const 优先项 = []

  根节点.walkRules((规则) => {
    if (规则.parent?.type === 'atrule' && /keyframes$/i.test(规则.parent.name)) return
    const 原选择器 = 规则.selector
    const 选择器 = 去根(原选择器)
    const 原是覆盖 = 有根(原选择器)
    if (选择器 !== 原选择器) 去根数 += 1
    规则.selector = 选择器
    const 重要声明 = []
    规则.each((子) => {
      if (子.type !== 'decl' || !子.important) return
      重要声明.push(子.clone({ important: false }))
      子.remove()
      去重要 += 1
    })
    const 上下文 = 上下文链(规则)
    if (重要声明.length) {
      const 克隆 = postcss.rule({ selector: 选择器, raws: { before: '\n', between: ' ', semicolon: true } })
      for (const 声明 of 重要声明) 克隆.append(声明)
      优先项.push({ 规则: 克隆, 上下文 })
    }
    const 还有普通 = 规则.nodes.some((节点) => 节点.type === 'decl')
    if (还有普通) {
      if (原是覆盖) {
        规则.remove()
        覆盖项.push({ 规则, 上下文 })
        覆盖规则 += 1
      }
      return
    }
    if (!规则.nodes.some((节点) => 节点.type === 'comment')) 规则.remove()
  })

  for (const 子 of [...根节点.nodes]) 基础.append(子)
  根节点.append(基础)

  const 装层 = (层, 项们) => {
    for (const 项 of 项们) {
      let 载体 = 层
      for (const 上下文 of 项.上下文) {
        const at = postcss.atRule({ name: 上下文.name, params: 上下文.params, raws: { before: '\n', between: ' ', afterName: ' ' } })
        载体.append(at)
        载体 = at
      }
      载体.append(项.规则)
    }
  }
  装层(覆盖, 覆盖项)
  装层(优先, 优先项)
  if (覆盖项.length) 根节点.append(覆盖)
  if (优先项.length) 根节点.append(优先)

  根节点.prepend(postcss.comment({ text: ' 本文件由 脚本/样式分层.mjs 装入 x-基础 / x-覆盖 / x-优先 三层；层序见 样式层.css。' }))
  根节点.prepend(postcss.atRule({ name: 'layer', params: 'x-基础, x-覆盖, x-优先' }))
  根节点.walkAtRules((规则) => {
    if (规则.nodes && 规则.nodes.length === 0) 规则.remove()
  })
  改文件 += 1
  if (写回) fs.writeFileSync(全, `${根节点.toString().replace(/\s+$/, '')}\n`, 'utf8')
}
console.log(`${写回 ? '已写入' : '预演'}：${改文件} 个文件，覆盖规则 ${覆盖规则} 条，去 !important ${去重要} 处，去 :root 前缀 ${去根数} 处`)
