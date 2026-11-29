/**
 * S5-6 验收（不接模型的部分）：一次任务拆 4 个节点、两个分支真并行、各自在自己的副本里改文件，
 * 全部完成后按依赖序合并回源码根，最后能整目录回滚。
 * 执行器是桩，但它写的是真实文件系统；被替换掉的只有「模型思考」这一环。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 模块根 = path.join(__dirname, '..', '..', 'dist-main', '主进程', '智能体')
const { 派生子智能体 } = require(path.join(模块根, '子智能体.js'))
const { 合并子工作区, 回滚合并 } = require(path.join(模块根, '合并器.js'))

const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件 })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-e2e-'))
const 源 = path.join(临时, '源码')
const 备份根 = path.join(临时, '备份')
const 工作区根 = path.join(临时, '子工作区')
const A = '主进程/a.ts'
const B = '共享/b.ts'
const C = '主进程/新增.ts'

function 造源码() {
  fs.mkdirSync(path.join(源, '主进程'), { recursive: true })
  fs.mkdirSync(path.join(源, '共享'), { recursive: true })
  fs.writeFileSync(path.join(源, A), 'export const a = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, B), 'export const b = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, 'package.json'), '{"name":"e2e-poc"}\n', 'utf8')
}

const 读 = (相对) => fs.readFileSync(path.join(源, 相对), 'utf8')

;(async () => {
try {
  造源码()
  const 前哈希 = JSON.stringify({
    a: 读(A),
    b: 读(B),
    c: fs.existsSync(path.join(源, C)) ? 读(C) : null
  })

  const 图 = [
    { id: '入口', 目标: '确认两处要改的位置', 验收标准: '给出两个文件路径', 依赖: [], 工作区模式: '共享只读' },
    { id: '改A', 目标: '改 a.ts', 验收标准: 'a.ts 内容变成 A1', 依赖: ['入口'], 工作区模式: '隔离副本' },
    { id: '改B', 目标: '改 b.ts 并新增 c.ts', 验收标准: 'b.ts 变成 B1 且 c.ts 存在', 依赖: ['入口'], 工作区模式: '隔离副本' },
    { id: '汇总', 目标: '汇总两处改动', 验收标准: '给出合并结论', 依赖: ['改A', '改B'], 工作区模式: '隔离副本' }
  ]

  const 观察 = []
  const 派生 = await 派生子智能体({
    源码根: 源,
    工作区根,
    父runId: 'e2e-run',
    任务图: 图,
    并行上限: 2,
    保留工作区: true,
    执行器: async (节点, 上下文) => {
      观察.push({ id: 节点.id, 隔离: 上下文.隔离, 工作区: 上下文.工作区, 开始: Date.now() })
      if (节点.id === '改A') {
        fs.writeFileSync(path.join(上下文.工作区, A), 'export const a = "A1"\n', 'utf8')
      } else if (节点.id === '改B') {
        fs.writeFileSync(path.join(上下文.工作区, B), 'export const b = "B1"\n', 'utf8')
        fs.writeFileSync(path.join(上下文.工作区, C), 'export const 新增 = true\n', 'utf8')
      }
      await new Promise((解决) => setTimeout(解决, 200))
      return { ok: true, 摘要: `${节点.id} 完成` }
    }
  })

  console.log('[1] 四个子任务并行完成')
  断言('整体 ok', 派生.ok === true, 派生.错误)
  断言('四个节点全部已完成', 派生.子任务.length === 4 && 派生.子任务.every((项) => 项.状态 === '已完成'), 派生.子任务.map((项) => 项.状态))
  断言('三个写节点各用独立副本', new Set(观察.filter((项) => 项.隔离).map((项) => 项.工作区)).size === 3)
  断言('入口不在副本里跑', 观察.find((项) => 项.id === '入口').隔离 === false)
  断言('两分支真并行（改A 与 改B 的启动时间差 < 150ms）', Math.abs(观察.find((项) => 项.id === '改A').开始 - 观察.find((项) => 项.id === '改B').开始) < 150, Math.abs(观察.find((项) => 项.id === '改A').开始 - 观察.find((项) => 项.id === '改B').开始))
  断言('源码根此时仍是原始', 读(A).includes('原始') && 读(B).includes('原始') && !fs.existsSync(path.join(源, C)))

  console.log('[2] 按依赖序合并')
  const 分支 = 派生.子任务
    .filter((项) => 项.基线 && Object.keys(项.基线).length > 0)
    .map((项) => ({ id: 项.id, 目录: 项.工作区, 依赖: 项.依赖, 基线: 项.基线 }))
  const 合并 = 合并子工作区({ 源码根: 源, 备份根, 分支, 清理副本: true })
  断言('合并 ok 且无冲突', 合并.ok === true && 合并.冲突.length === 0, { 错误: 合并.错误, 冲突: 合并.冲突 })
  断言('a.ts 变成 A1', 读(A).includes('A1'), 读(A))
  断言('b.ts 变成 B1', 读(B).includes('B1'))
  断言('新增 c.ts 已落盘', fs.existsSync(path.join(源, C)))
  断言('应用记录覆盖修改与新增', 合并.应用.filter((项) => 项.类型 === '修改').length === 2 && 合并.应用.some((项) => 项.类型 === '新增' && 项.相对路径 === C), 合并.应用.map((项) => `${项.类型}:${项.相对路径}`))
  断言('副本已随合并清理', 分支.every((项) => !fs.existsSync(项.目录)))

  console.log('[3] 整目录回滚')
  const 回滚 = 回滚合并(源, 合并.备份目录)
  const 后哈希 = JSON.stringify({
    a: 读(A),
    b: 读(B),
    c: fs.existsSync(path.join(源, C)) ? 读(C) : null
  })
  断言('回滚 ok', 回滚.ok === true, 回滚.错误)
  断言('源码根回到合并前字节', 后哈希 === 前哈希, { 前: 前哈希.length, 后: 后哈希.length })
} catch (错误) {
  项.push({ 名: '脚本异常', 过: false })
  console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
}

const 过 = 项.filter((项) => 项.过).length
console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
try { fs.rmSync(临时, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响判定 */ }
process.exit(过 === 项.length ? 0 : 1)
})()
