/**
 * 域边界检查：跨域直接 import 只能减少，不能增加。
 *
 * 为什么用基线而不是直接禁止：
 *   44 万行代码里有 500 多处跨域引用，是历史积累。一次性清零等于重写调用关系，
 *   风险高过收益。基线的作用是「把存量冻结成债务清单」——新增必须走能力派发，
 *   存量可以逐域偿还。
 *
 * 用法：
 *   node 脚本/边界检查.cjs        比对基线，新增即失败
 *   node 脚本/边界检查.cjs --基线  重新生成基线（只应在删掉跨域引用后执行）
 */

const fs = require('node:fs')
const path = require('node:path')

const 主进程 = path.join(__dirname, '..', '主进程')
const 基线文件 = path.join(__dirname, '域依赖基线.json')
const 内核目录 = '内核'

/** 域 = 主进程下一级目录；根目录文件归 (根) */
function 域(相对) {
  const 段 = 相对.split(path.sep)
  return 段.length > 1 ? 段[0] : '(根)'
}

function 收集() {
  const 结果 = new Map()
  const 明细 = new Map()
  const 遍历 = (目录) => {
    for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
      const 全 = path.join(目录, 项.name)
      if (项.isDirectory()) {
        遍历(全)
        continue
      }
      if (!项.name.endsWith('.ts')) continue
      const 相对 = path.relative(主进程, 全)
      const 源域 = 域(相对)
      if (源域 === 内核目录) continue
      const 正文 = fs.readFileSync(全, 'utf8')
      for (const 匹配 of 正文.matchAll(/from\s+'(\.[^']+)'/g)) {
        const 目标绝对 = path.resolve(path.dirname(全), 匹配[1])
        const 目标相对 = path.relative(主进程, 目标绝对)
        if (目标相对.startsWith('..')) continue
        const 目标域 = 域(目标相对)
        if (目标域 === 内核目录 || 目标域 === 源域) continue
        const 键 = `${源域} → ${目标域}`
        结果.set(键, (结果.get(键) ?? 0) + 1)
        if (!明细.has(键)) 明细.set(键, new Set())
        明细.get(键).add(相对)
      }
    }
  }
  遍历(主进程)
  return { 计数: 结果, 明细 }
}

/* ── 内核防膨胀门禁 ────────────────────────────────────────────
 * 内核只保留六件事：注册、依赖、生命周期、能力调用、权限、审计。
 * 业务逻辑一旦进内核，下一个「巨石」就是它自己。所以这里硬卡两条：
 *   1. 内核不得 import 内核以外的实现（node: 内置模块除外）
 *   2. 内核规模设上限，超了直接失败
 * 上限不是拍脑袋：当前 9 个文件合计约 1041 行，单文件最大 241 行，
 * 留出约 50% 余量，够正常演进，又挡得住「顺手往内核塞业务」。
 */
const 内核上限 = { 单文件: 320, 合计: 1600 }

function 检查内核() {
  const 目录 = path.join(主进程, 内核目录)
  const 违规 = []
  let 合计 = 0
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    if (!项.isFile() || !项.name.endsWith('.ts')) continue
    const 全 = path.join(目录, 项.name)
    const 正文 = fs.readFileSync(全, 'utf8')
    const 行数 = 正文.split('\n').length - (正文.endsWith('\n') ? 1 : 0)
    合计 += 行数
    if (行数 > 内核上限.单文件) {
      违规.push(`${项.name}：${行数} 行，超过单文件上限 ${内核上限.单文件}`)
    }
    for (const 匹配 of 正文.matchAll(/from\s+'([^']+)'/g)) {
      const 目标 = 匹配[1]
      if (!目标.startsWith('.')) {
        if (!目标.startsWith('node:')) {
          违规.push(`${项.name}：import 了外部依赖「${目标}」，内核必须是纯逻辑`)
        }
        continue
      }
      const 绝对 = path.resolve(目录, 目标)
      if (绝对 !== 目录 && !绝对.startsWith(目录 + path.sep)) {
        违规.push(`${项.name}：import 了内核以外的实现「${目标}」`)
      }
    }
  }
  if (合计 > 内核上限.合计) {
    违规.push(`内核合计 ${合计} 行，超过总上限 ${内核上限.合计}`)
  }
  return { 违规, 合计 }
}

const 内核检查 = 检查内核()
if (内核检查.违规.length > 0) {
  console.error('内核边界违规（内核只保留六件事，业务逻辑不得进入）：')
  for (const 项 of 内核检查.违规) console.error(`  ${项}`)
  process.exit(1)
}

const { 计数, 明细 } = 收集()
const 总数 = [...计数.values()].reduce((甲, 乙) => 甲 + 乙, 0)

if (process.argv.includes('--基线')) {
  const 对象 = {}
  for (const 键 of [...计数.keys()].sort()) 对象[键] = 计数.get(键)
  fs.writeFileSync(基线文件, JSON.stringify({ 总数, 域对: 对象 }, null, 2) + '\n', 'utf8')
  console.log(`基线已写入：${总数} 次跨域引用，${计数.size} 个域对`)
  process.exit(0)
}

if (!fs.existsSync(基线文件)) {
  console.error('缺少基线文件，先跑：node 脚本/边界检查.cjs --基线')
  process.exit(1)
}

const 基线 = JSON.parse(fs.readFileSync(基线文件, 'utf8'))
const 新增 = []
const 减少 = []

for (const [键, 次] of 计数) {
  const 旧 = 基线.域对[键] ?? 0
  if (次 > 旧) 新增.push({ 键, 旧, 新: 次, 文件: [...(明细.get(键) ?? [])].slice(0, 3) })
}
for (const [键, 次] of Object.entries(基线.域对)) {
  if (!计数.has(键)) 减少.push({ 键, 旧: 次, 新: 0 })
} 
for (const [键, 次] of Object.entries(基线.域对)) {
  const 现在 = 计数.get(键) ?? 0
  if (现在 > 0 && 现在 < 次) 减少.push({ 键, 旧: 次, 新: 现在 })
}

if (新增.length > 0) {
  console.error('跨域引用新增（会破坏模块边界）：')
  for (const 项 of 新增) {
    console.error(`  ${项.键}：${项.旧} → ${项.新}`)
    for (const 文件 of 项.文件) console.error(`     ${文件}`)
  }
  console.error('\n要么改走能力派发，要么先确认这条依赖确实必要，再更新基线。')
  process.exit(1)
}

console.log(`边界检查通过：${总数} 次跨域引用，${计数.size} 个域对，无新增（基线 ${基线.总数}）`)
if (减少.length > 0) {
  console.log(`有 ${减少.length} 个域对减少，可以更新基线：node 脚本/边界检查.cjs --基线`)
  for (const 项 of 减少.slice(0, 10)) console.log(`  ${项.键}：${项.旧} → ${项.新}`)
}
