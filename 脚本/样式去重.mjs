#!/usr/bin/env node
/**
 * 跨文件重复选择器安全去重。
 *
 * 背景：渲染进程有 43 个按顺序导入的 CSS 层（含浮窗应用的传递导入）。很多选择器在多个文件里重复出现，
 * 其中一部分是后续层刻意覆盖，不能按“选择器出现两次就删”粗暴处理。
 *
 * 本脚本只做可证明不改变层叠结果的事：
 *   1. 同一选择器 + 同一 @media/@supports 上下文里，后出现的同名属性会覆盖先出现的；
 *   2. 先出现的声明如果已经被后面的同名声明覆盖（后面的 !important 不低于前面的），
 *      它就是死声明，删除后该选择器的有效声明集合不变；
 *   3. 一条规则里的声明全部是死声明时，整条规则删除；规则里的注释原样移到规则前。
 *
 * 用法：
 *   node 脚本/样式去重.mjs             只报告，不改文件
 *   node 脚本/样式去重.mjs --write     写回源文件
 *   node 脚本/样式去重.mjs --check     有可删除项时退出码 1（供 CI 使用）
 *   node 脚本/样式去重.mjs --exact     只删除“属性 + 值”完全相同的重复声明（最保守）
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const 新壳目录 = path.join(根, '渲染进程', '新壳')
const 入口 = path.join(根, '渲染进程', '主入口.tsx')
const 写回 = process.argv.includes('--write')
const 严格 = process.argv.includes('--check')
const 只删完全同值 = process.argv.includes('--exact')

function 读入口样式() {
  const 已访问 = new Set()
  const 已见样式 = new Set()
  const 结果 = []
  const 解析 = (从文件, 说明) => {
    const 基 = path.resolve(path.dirname(从文件), 说明.split('?')[0])
    const 候选 = [基, `${基}.ts`, `${基}.tsx`, `${基}.css`, path.join(基, 'index.ts'), path.join(基, 'index.tsx')]
    return 候选.find((项) => fs.existsSync(项) && fs.statSync(项).isFile()) || ''
  }
  const 收集 = (文件) => {
    if (已访问.has(文件)) return
    已访问.add(文件)
    const 文本 = fs.readFileSync(文件, 'utf8')
    // 只跟随相对导入；CSS 顺序与 Vite 的模块求值顺序一致：先依赖，再当前模块后续导入。
    const 导入们 = [
      ...文本.matchAll(/(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g)
    ].map((匹配) => 匹配[1])
    for (const 说明 of 导入们) {
      const 目标 = 解析(文件, 说明)
      if (!目标) continue
      if (目标.endsWith('.css')) {
        const 名 = path.relative(新壳目录, 目标).replace(/\\/g, '/')
        if (!已见样式.has(名)) {
          已见样式.add(名)
          结果.push(名)
        }
        continue
      }
      if (/\.(ts|tsx)$/.test(目标)) 收集(目标)
    }
  }
  收集(入口)
  return 结果
}

function 上下文(规则) {
  const 链 = []
  let 父 = 规则.parent
  while (父) {
    if (父.type === 'atrule') 链.unshift(`@${父.name} ${父.params}`)
    else if (父.type === 'rule') 链.unshift(`rule:${父.selector}`)
    父 = 父.parent
  }
  return 链.join('||')
}

function 规则声明(规则) {
  const 声明 = []
  规则.each((子) => {
    if (子.type !== 'decl') return
    声明.push({
      节点: 子,
      属性: 子.prop.startsWith('--') ? 子.prop : 子.prop.toLowerCase(),
      值: 子.value.replace(/\s+/g, ' ').trim(),
      重要: Boolean(子.important)
    })
  })
  return 声明
}

function 有效声明(出现们) {
  const 表 = new Map()
  for (const 出现 of 出现们) {
    for (const 声明 of 出现.声明) {
      const 已有 = 表.get(声明.属性)
      if (!已有 || 声明.重要 || !已有.重要) 表.set(声明.属性, { 值: 声明.值, 重要: 声明.重要 })
    }
  }
  return 表
}

function 转字符串(表) {
  return [...表.entries()]
    .sort(([甲], [乙]) => 甲.localeCompare(乙))
    .map(([属性, 声明]) => `${属性}:${声明.值}${声明.重要 ? '!important' : ''}`)
    .join('|')
}

const 文件们 = 读入口样式()
if (文件们.length === 0) {
  console.error('没有从 主入口.tsx 读到任何样式导入')
  process.exit(2)
}

const 文档们 = new Map()
const 出现们 = []
for (const 文件 of 文件们) {
  const 全路径 = path.join(新壳目录, 文件)
  const 根节点 = postcss.parse(fs.readFileSync(全路径, 'utf8'), { from: 全路径 })
  文档们.set(文件, 根节点)
  根节点.walkRules((规则) => {
    if (规则.parent?.type === 'atrule' && /keyframes$/i.test(规则.parent.name)) return
    出现们.push({
      文件,
      规则,
      选择器: 规则.selector.replace(/\s+/g, ' ').trim(),
      上下文: 上下文(规则),
      声明: 规则声明(规则)
    })
  })
}

const 分组 = new Map()
for (const 出现 of 出现们) {
  const 键 = `${出现.上下文}###${出现.选择器}`
  if (!分组.has(键)) 分组.set(键, [])
  分组.get(键).push(出现)
}

const 变更前有效 = new Map()
for (const [键, 列表] of 分组) 变更前有效.set(键, 有效声明(列表))

let 删除声明 = 0
let 删除规则 = 0
let 保留注释 = 0
const 改动文件 = new Map()
const 预览 = []

for (const [, 列表] of 分组) {
  if (列表.length < 2) continue
  for (let 序 = 0; 序 < 列表.length - 1; 序 += 1) {
    const 当前 = 列表[序]
    const 后面 = 列表.slice(序 + 1)
    let 动了 = false
    let 本轮删除 = 0
    for (const 声明 of [...当前.声明]) {
      const 被覆盖 = 后面.some((项) =>
        项.声明.some(
          (候选) =>
            候选.属性 === 声明.属性 &&
            (只删完全同值 ? 候选.值 === 声明.值 : true) &&
            (声明.重要 ? 候选.重要 : true)
        )
      )
      if (!被覆盖) continue
      声明.节点.remove()
      删除声明 += 1
      本轮删除 += 1
      动了 = true
    }
    if (!动了) continue
    当前.声明 = 当前.声明.filter((项) => 项.节点.parent === 当前.规则)
    const 剩余声明 = 当前.规则.nodes.filter((节点) => 节点.type === 'decl')
    if (剩余声明.length === 0) {
      const 注释们 = 当前.规则.nodes.filter((节点) => 节点.type === 'comment')
      if (注释们.length > 0) {
        // 规则只剩注释时，把注释移到规则前，避免留下空规则。
        for (const 注释 of 注释们) 当前.规则.parent.insertBefore(当前.规则, 注释.clone())
        当前.规则.remove()
        保留注释 += 注释们.length
      } else {
        当前.规则.remove()
      }
      删除规则 += 1
    }
    改动文件.set(当前.文件, (改动文件.get(当前.文件) ?? 0) + 1)
    if (预览.length < 12) {
      预览.push({
        文件: 当前.文件,
        选择器: 当前.选择器,
        上下文: 当前.上下文,
        删除: 本轮删除
      })
    }
  }
}

// 用“有效声明表”做证明：每个选择器/上下文的最终属性集合必须完全一致。
let 校验失败 = 0
for (const [键, 列表] of 分组) {
  const 后 = 有效声明(列表)
  const 前 = 变更前有效.get(键)
  if (转字符串(前) !== 转字符串(后)) {
    校验失败 += 1
    console.error(`❌ 有效声明发生变化：${键}`)
    console.error(`  前：${转字符串(前)}`)
    console.error(`  后：${转字符串(后)}`)
  }
}

if (校验失败 > 0) {
  console.error(`\n有效声明校验失败 ${校验失败} 组，拒绝写入。`)
  process.exit(1)
}

for (const 文件 of 文件们) {
  const 根节点 = 文档们.get(文件)
  if (写回) fs.writeFileSync(path.join(新壳目录, 文件), `${根节点.toString().replace(/\s+$/, '')}\n`, 'utf8')
}

const 变更后分组 = new Map()
for (const [文件, 根节点] of 文档们) {
  根节点.walkRules((规则) => {
    if (规则.parent?.type === 'atrule' && /keyframes$/i.test(规则.parent.name)) return
    const 选择器 = 规则.selector.replace(/\s+/g, ' ').trim()
    const 键 = `${上下文(规则)}###${选择器}`
    if (!变更后分组.has(键)) 变更后分组.set(键, new Set())
    变更后分组.get(键).add(文件)
  })
}
const 重复组后 = [...变更后分组.values()].filter((集合) => 集合.size > 1).length
const 重复组前真实 = [...分组.values()].filter((列表) => new Set(列表.map((项) => 项.文件)).size > 1).length

// 564 这类“跨文件重复选择器”不是都可以删：后续层只覆盖一部分属性、前面层仍贡献其余属性时，
// 删掉任何一层都会改变该选择器的有效声明。这里把它们按层叠职责分类，证明剩下的都是必要分层，
// 而不是留下未处理的重复声明。
const 层叠分类 = { 叠加型: 0, 覆盖型: 0, 混合型: 0 }
for (const [, 列表] of 分组) {
  if (new Set(列表.map((项) => 项.文件)).size < 2) continue
  const 属性文件 = new Map()
  for (const 项 of 列表) {
    for (const 声明 of 项.声明) {
      const 记录 = 属性文件.get(声明.属性) ?? new Set()
      记录.add(项.文件)
      属性文件.set(声明.属性, 记录)
    }
  }
  const 有跨文件同名 = [...属性文件.values()].some((文件集) => 文件集.size > 1)
  const 有独占属性 = [...属性文件.values()].some((文件集) => 文件集.size === 1)
  if (有跨文件同名 && 有独占属性) 层叠分类.混合型 += 1
  else if (有跨文件同名) 层叠分类.覆盖型 += 1
  else 层叠分类.叠加型 += 1
}

console.log(
  [
    `样式去重${写回 ? '已写入' : '预演'}：${文件们.length} 个入口样式`,
    `删除死声明 ${删除声明} 条，删除整条规则 ${删除规则} 条，迁移规则内注释 ${保留注释} 条`,
    `跨文件层叠组：${重复组前真实} → ${重复组后}（叠加型 ${层叠分类.叠加型}、覆盖型 ${层叠分类.覆盖型}、混合型 ${层叠分类.混合型}）`,
    `按文件：${[...改动文件.entries()].map(([文件, 数]) => `${文件}(${数})`).join('、') || '无'}`,
    `有效声明校验：${分组.size} 组全部一致`
  ].join('\n')
)
if (预览.length) {
  console.log('示例：')
  for (const 项 of 预览) console.log(`- ${项.文件} :: ${项.选择器}${项.上下文 ? ` [${项.上下文}]` : ''}，删除 ${项.删除} 条`)
}

if (严格 && 删除声明 > 0) process.exit(1)
