import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const 根 = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const 读 = (相对) => fs.readFileSync(path.join(根, 相对), 'utf-8')
const 错们 = []

const 包 = JSON.parse(读('package.json'))
const 版本 = String(包.version || '')
if (!/^\d+\.\d+\.\d+$/.test(版本)) 错们.push(`package.json 版本不是 x.y.z：${版本 || '空'}`)

const 锁 = JSON.parse(读('package-lock.json'))
if (String(锁.version || '') !== 版本) 错们.push(`package-lock.json 根版本 ${锁.version} 与 package.json ${版本} 不一致`)

const 说明 = 读('docs/更新日志.md')
if (!说明.includes(`## ${版本}（当前）`)) 错们.push(`docs/更新日志.md 顶部没有“## ${版本}（当前）”`)

const 地图 = 读('docs/功能地图.md')
if (!地图.startsWith(`# 神识 ${版本} 功能地图`)) 错们.push(`docs/功能地图.md 标题不是“# 神识 ${版本} 功能地图”`)

const 读我 = 读('README.md')
if (!读我.includes(`当前版本：**${版本}**`)) 错们.push(`README.md 没有“当前版本：**${版本}**”`)

if (!fs.existsSync(path.join(根, 'docs', `${版本}-交付说明.md`))) 错们.push(`缺少 docs/${版本}-交付说明.md`)

if (错们.length) {
  console.error('版本一致性检查失败：')
  for (const 错 of 错们) console.error(`- ${错}`)
  process.exit(1)
}

console.log(`版本一致性检查通过：${版本}（package.json 为唯一事实源）`)
