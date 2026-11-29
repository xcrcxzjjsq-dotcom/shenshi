/**
 * 阶段 4 遗留 C1/C2：仓库级任务基准运行器。
 *
 * 规则（与清单贯穿项一致）：
 * - mode=assert 的项由本机命令真实执行，失败就算失败；
 * - mode=model 的项必须真跑模型；当前数据根里没有可用模型时一律记「未跑」，绝不记为通过；
 * - 结果写成 JSON（docs/基准/结果-<时间>.json），供每次阶段交付前对照。
 *
 * 用法：node 脚本\基准.mjs [--基准确认=全部]
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const 根 = process.cwd()
const 基准文件 = path.join(根, 'docs', '基准', '仓库级任务基准.json')
const 结果目录 = path.join(根, 'docs', '基准')

function 跑命令(命令, 参数, 超时毫秒 = 600000) {
  const 结果 = spawnSync(命令, 参数, { cwd: 根, encoding: 'utf8', timeout: 超时毫秒, maxBuffer: 32 * 1024 * 1024 })
  return { 状态: 结果.status, 输出: `${结果.stdout || ''}${结果.stderr || ''}`, 错误: 结果.error ? String(结果.error.message) : '' }
}

function 解析断言数(输出) {
  const 匹配 = 输出.match(/通过\s*(\d+)[，,]\s*失败\s*(\d+)/g) || []
  if (!匹配.length) {
    const 单行 = 输出.match(/通过\s*(\d+)\s*项/g) || []
    const 数 = 单行.map((项) => Number(项.match(/\d+/)[0]))
    return { 通过: 数.reduce((合, 值) => 合 + 值, 0), 失败: 0, 有断言: 数.length > 0 }
  }
  let 通过 = 0
  let 失败 = 0
  for (const 行 of 匹配) {
    const 数 = 行.match(/\d+/g) || []
    通过 += Number(数[0] || 0)
    失败 += Number(数[1] || 0)
  }
  return { 通过, 失败, 有断言: true }
}

function 检测模型() {
  const 结果 = 跑命令(path.join(根, 'node_modules', 'electron', 'dist', 'electron.exe'), ['docs/audit/dev-查模型.js'], 120000)
  const 行 = (结果.输出.match(/模型: (\[[^\]]*\])/) || [])[1] || ''
  let 列表 = []
  try {
    列表 = JSON.parse(行 || '[]')
  } catch {
    列表 = []
  }
  const 有密钥 = 列表.filter((项) => 项.有密钥).length
  return { 可用: 有密钥 > 0, 数量: 列表.length, 有密钥 }
}

if (!fs.existsSync(基准文件)) {
  console.log(`找不到基准清单：${基准文件}`)
  process.exit(1)
}
const 清单 = JSON.parse(fs.readFileSync(基准文件, 'utf8'))
if (!fs.existsSync(结果目录)) fs.mkdirSync(结果目录, { recursive: true })

const 模型 = 检测模型()
console.log(`模型可用=${模型.可用}（配置 ${模型.数量} 个，带密钥 ${模型.有密钥} 个）`)
if (!模型.可用) console.log('→ mode=model 的项将记为「未跑」（不得记为通过）')

const 记录 = []
for (const 项 of 清单.基准 || []) {
  if (项.mode === 'model') {
    const 状态 = 模型.可用 ? '待跑' : '未跑'
    记录.push({ id: 项.id, 名称: 项.名称, mode: 'model', 状态, 通过: 0, 失败: 0, 说明: 模型.可用 ? '有可用模型，需要人工/定时跑' : '没有可用模型，按规则记未跑' })
    console.log(`[${状态}] ${项.id} ${项.名称}${模型.可用 ? '' : ' —— 没有可用模型'}`)
    continue
  }
  const 命令 = 项.命令 === 'electron' ? path.join(根, 'node_modules', 'electron', 'dist', 'electron.exe') : 'node'
  const 结果 = 跑命令(命令, [项.脚本], 600000)
  const 数 = 解析断言数(结果.输出)
  const 失败 = 数.失败 + (结果.状态 === 0 ? 0 : 1)
  const 状态 = 失败 === 0 ? '通过' : '失败'
  记录.push({
    id: 项.id,
    名称: 项.名称,
    mode: 'assert',
    状态,
    通过: 数.通过,
    失败,
    退出码: 结果.状态,
    说明: 数.有断言 ? `${数.通过}/${数.通过 + 数.失败}` : `退出码 ${结果.状态}`
  })
  console.log(`[${状态}] ${项.id} ${项.名称} —— 通过 ${数.通过}，失败 ${失败}（exit ${结果.状态}）`)
  if (状态 === '失败') console.log((结果.输出 || '').slice(-600))
}

const 时间 = new Date()
const 文件名 = `结果-${时间.getFullYear()}${String(时间.getMonth() + 1).padStart(2, '0')}${String(时间.getDate()).padStart(2, '0')}-${String(时间.getHours()).padStart(2, '0')}${String(时间.getMinutes()).padStart(2, '0')}${String(时间.getSeconds()).padStart(2, '0')}.json`
const 汇总 = {
  时间: 时间.toISOString(),
  版本: 清单.版本,
  模型: 模型,
  统计: {
    总数: 记录.length,
    通过: 记录.filter((项) => 项.状态 === '通过').length,
    失败: 记录.filter((项) => 项.状态 === '失败').length,
    未跑: 记录.filter((项) => 项.状态 === '未跑').length,
    待跑: 记录.filter((项) => 项.状态 === '待跑').length
  },
  项: 记录
}
const 结果路径 = path.join(结果目录, 文件名)
fs.writeFileSync(结果路径, JSON.stringify(汇总, null, 2), 'utf8')
console.log(`\n汇总：总数 ${汇总.统计.总数}，通过 ${汇总.统计.通过}，失败 ${汇总.统计.失败}，未跑 ${汇总.统计.未跑}，待跑 ${汇总.统计.待跑}`)
console.log(`结果文件：${结果路径}`)
process.exit(汇总.统计.失败 > 0 ? 1 : 0)
