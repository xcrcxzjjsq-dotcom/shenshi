#!/usr/bin/env node
/**
 * 样式令牌门禁（stylelint 禁裸色值 + 基线棘轮）
 *
 * 规则：CSS 里的颜色必须走 var(--x-*) 语义令牌，不允许直接写 hex / rgb() / hsl()。
 * 现状：历史文件里仍有一批裸色值没来得及收敛，若一次性全量报错会淹没真实新增问题。
 * 做法：把"每个文件当前允许的裸色值条数"记在 脚本/样式基线.json 里。
 *   - 文件条数超过基线 → 失败（新增裸色值会被拦住）
 *   - 文件条数低于基线 → 通过，并提示可以下调基线
 *   - 新文件不在基线里 → 基线视作 0，必须全部用令牌
 *
 * 用法：
 *   node 脚本/样式检查.mjs            只检查，超基线即失败
 *   node 脚本/样式检查.mjs --更新基线   把当前条数写成新基线（收敛后执行）
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import stylelint from 'stylelint'

const 根 = join(dirname(fileURLToPath(import.meta.url)), '..')
const 渲染目录 = join(根, '渲染进程')
const 配置路径 = join(根, '.stylelintrc.json')
const 基线路径 = join(根, '脚本', '样式基线.json')
const 规则名 = 'declaration-property-value-disallowed-list'
const 更新基线 = process.argv.includes('--更新基线')

function 遍历(目录) {
  const 结果 = []
  for (const 名 of readdirSync(目录)) {
    const 全 = join(目录, 名)
    const 状态 = statSync(全)
    if (状态.isDirectory()) 结果.push(...遍历(全))
    else if (名.endsWith('.css')) 结果.push(全)
  }
  return 结果
}

// 调色板文件是令牌的唯一来源，允许写裸色值
const 是调色板 = (文件) => /调色板/.test(文件)
const 文件们 = 遍历(渲染目录).filter((文件) => !是调色板(文件))

if (文件们.length === 0) {
  console.error('渲染进程下没有找到 CSS 文件，终止检查')
  process.exit(2)
}

const 结果 = await stylelint.lint({
  configFile: 配置路径,
  files: 文件们,
  formatter: 'json',
})

const 每文件 = {}
const 明细 = []
for (const 项 of 结果.results) {
  const 相对 = relative(根, 项.source).replace(/\\/g, '/')
  每文件[相对] = 每文件[相对] ?? 0
  for (const 警告 of 项.warnings) {
    if (警告.rule !== 规则名) continue
    每文件[相对] += 1
    明细.push(`${相对}:${警告.line}:${警告.column} ${警告.text}`)
  }
}

const 现有基线 = existsSync(基线路径) ? JSON.parse(readFileSync(基线路径, 'utf8')) : { 说明: '', 基线: {} }
const 基线 = 现有基线.基线 ?? {}

if (更新基线) {
  const 新基线 = {}
  for (const 文件 of 文件们) {
    const 相对 = relative(根, 文件).replace(/\\/g, '/')
    if (每文件[相对]) 新基线[相对] = 每文件[相对]
  }
  writeFileSync(
    基线路径,
    `${JSON.stringify(
      {
        说明:
          '样式令牌基线：每个文件允许保留的裸色值条数。只许下调，不许上调；新文件默认 0。收敛后跑 node 脚本/样式检查.mjs --更新基线。',
        基线: 新基线,
      },
      null,
      2
    )}\n`,
    'utf8'
  )
  console.log(`已写入基线：${Object.keys(新基线).length} 个文件 / 共 ${Object.values(新基线).reduce((a, b) => a + b, 0)} 条裸色值`)
  process.exit(0)
}

const 超额 = []
const 可下调 = []
for (const [文件, 条数] of Object.entries(每文件)) {
  const 允许 = 基线[文件] ?? 0
  if (条数 > 允许) 超额.push({ 文件, 条数, 允许 })
  else if (条数 < 允许) 可下调.push({ 文件, 条数, 允许 })
}

const 总条数 = Object.values(每文件).reduce((a, b) => a + b, 0)
console.log(`样式令牌检查：${文件们.length} 个文件，裸色值 ${总条数} 条（基线 ${Object.values(基线).reduce((a, b) => a + b, 0)} 条）`)

for (const { 文件, 条数, 允许 } of 可下调) {
  console.log(`- 可下调基线：${文件} 现 ${条数} 条，基线 ${允许} 条`)
}

if (超额.length > 0) {
  console.error('发现新增裸色值（请改用 var(--x-*) 令牌）：')
  for (const { 文件, 条数, 允许 } of 超额) {
    console.error(`- ${文件}：现 ${条数} 条，基线 ${允许} 条`)
    for (const 行 of 明细.filter((项) => 项.startsWith(`${文件}:`)).slice(0, 6)) console.error(`    ${行}`)
  }
  process.exit(1)
}

console.log('样式令牌检查通过')
