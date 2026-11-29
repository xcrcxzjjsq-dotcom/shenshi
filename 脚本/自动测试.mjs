#!/usr/bin/env node
/**
 * 自举门槛：自动测试入口。
 *
 * 只跑「纯 node 可执行、不依赖 electron / 不依赖用户数据」的核心回归脚本，
 * 跑在 build 之后，用 dist-main 的产物验证真实行为。
 * 用法：
 *   node 脚本/自动测试.mjs                跑全部
 *   node 脚本/自动测试.mjs --只跑 a,b     只跑指定脚本（排障用）
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 门槛清单：都在 docs/audit 下，都是纯 node 可跑 */
const 清单 = [
  { 文件: 'poc-5-taskgraph.js', 名称: '任务图校验' },
  { 文件: 'poc-5-scheduler.js', 名称: '子任务调度器' },
  { 文件: 'poc-5-merge.js', 名称: '子工作区合并' },
  { 文件: 'poc-5-subworkspace.js', 名称: '子工作区副本与清理' }
]

const 参数 = process.argv.slice(2)
let 只跑 = []
const 只跑参数 = 参数.find((项) => 项.startsWith('--只跑='))
if (只跑参数) 只跑 = 只跑参数.slice('--只跑='.length).split(',').map((项) => item(项))

// 排障用：把额外脚本临时拉进门槛，验证「断言失败 → 门槛不通过」确实生效
const 注入参数 = 参数.find((项) => 项.startsWith('--注入='))
if (注入参数) {
  const 注入文件 = item(注入参数.slice('--注入='.length))
  if (注入文件) 清单.push({ 文件: 注入文件, 名称: '注入脚本' })
  if (只跑.length === 0) 只跑 = [注入文件]
}

function item(值) {
  return String(值 || '').trim()
}

const 目标 = 只跑.length > 0 ? 清单.filter((项) => 只跑.includes(项.文件)) : 清单
const 缺失 = 只跑.filter((项) => !清单.some((候选) => 候选.文件 === 项))
if (缺失.length > 0) {
  console.error(`❌ 自动测试没有这些脚本：${缺失.join('、')}`)
  process.exit(1)
}
if (!fs.existsSync(path.join(根, 'dist-main', '主进程'))) {
  console.error('❌ 自动测试需要先构建：dist-main 不存在，请先跑 npm run build:main')
  process.exit(1)
}

const 结果 = []
let 失败 = 0

for (const 项 of 目标) {
  const 全路径 = path.join(根, 'docs', 'audit', 项.文件)
  if (!fs.existsSync(全路径)) {
    console.error(`❌ 自动测试找不到脚本：docs/audit/${项.文件}`)
    失败 += 1
    结果.push({ 项, 通过: 0, 失败: 1, 行: '脚本不存在' })
    continue
  }
  process.stdout.write(`▶ ${项.名称}（${项.文件}）… `)
  const 开始 = Date.now()
  const 进程 = spawnSync(process.execPath, [全路径], { cwd: 根, timeout: 120000, encoding: 'utf8' })
  const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
  const 输出 = `${进程.stdout || ''}${进程.stderr || ''}`
  const 合计行 = 输出.match(/合计\s*(\d+)\s*项，通过\s*(\d+)\s*，失败\s*(\d+)/)
  const 总数 = 合计行 ? Number(合计行[1]) : 0
  const 通过数 = 合计行 ? Number(合计行[2]) : 0
  const 失败数 = 合计行 ? Number(合计行[3]) : 0
  const 退码 = 进程.status === null ? -1 : 进程.status
  const 真失败 = 退码 !== 0 || 失败数 > 0 || !合计行
  if (真失败) {
    失败 += 1
    console.log('失败')
    const 尾部 = 输出.split(/\r?\n/).filter((行) => /FAIL|异常|错误|Error/.test(行)).slice(0, 8)
    for (const 行 of 尾部) console.log(`    ${行.trim()}`)
    if (尾部.length === 0) console.log(`    退出码 ${退码}，末行：${输出.split(/\r?\n/).filter(Boolean).slice(-3).join(' | ')}`)
  } else {
    console.log(`通过（${通过数}/${总数}，${耗时}s）`)
  }
  结果.push({ 项, 通过: 通过数, 失败: 真失败 ? Math.max(1, 失败数) : 0, 行: 合计行 ? 合计行[0] : '无合计行' })
}

console.log('')
for (const 项 of 结果) {
  console.log(`  ${项.失败 > 0 ? '✗' : '✓'} ${项.项.名称}：${项.失败 > 0 ? '未通过' : `通过 ${项.通过} 项`}`)
}

if (失败 > 0) {
  console.error(`\n❌ 自动测试未通过：${失败}/${结果.length} 个脚本失败，自举门槛不满足`)
  process.exit(1)
}
const 总项数 = 结果.reduce((和, 项) => 和 + 项.通过, 0)
console.log(`\n✅ 自动测试全部通过：${结果.length} 个脚本，${总项数} 个断言`)
process.exit(0)
