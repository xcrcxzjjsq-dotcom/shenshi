/**
 * S5-4 验收：合并器（拓扑序 / 同内容去重 / 冲突回退 / 删除 / 备份 / 回滚）。
 * 纯 fs，可直接 node 跑。文件都放 主进程/ 下，因为子工作区只复制白名单目录。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 模块根 = path.join(__dirname, '..', '..', 'dist-main', '主进程', '智能体')
const { 创建子工作区 } = require(path.join(模块根, '子工作区.js'))
const { 合并子工作区, 回滚合并, 取分支基线 } = require(path.join(模块根, '合并器.js'))

const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件 })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-merge-'))
const 源 = path.join(临时, '源码')
const 备份根 = path.join(临时, '备份')

const A = '主进程/a.ts'
const B = '主进程/b.ts'
const C = '主进程/c.ts'
const D = '主进程/d.ts'

function 造源码() {
  fs.mkdirSync(path.join(源, '主进程'), { recursive: true })
  fs.writeFileSync(path.join(源, A), 'export const a = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, B), 'export const b = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, C), 'export const c = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, 'package.json'), '{"name":"merge-poc"}\n', 'utf8')
}

function 建分支(id) {
  const 目录 = path.join(临时, '子工作区', 'run-1', id)
  创建子工作区(源, 目录)
  return { id, 目录, 基线: 取分支基线(目录) }
}

const 读 = (相对) => fs.readFileSync(path.join(源, 相对), 'utf8')
const 写 = (目录, 相对, 内容) => {
  const 全 = path.join(目录, 相对)
  fs.mkdirSync(path.dirname(全), { recursive: true })
  fs.writeFileSync(全, 内容, 'utf8')
}

function 全量哈希() {
  const 结果 = {}
  const 遍历 = (目录, 前缀) => {
    for (const 名 of fs.readdirSync(目录)) {
      const 全 = path.join(目录, 名)
      const 相对 = 前缀 ? `${前缀}/${名}` : 名
      if (fs.statSync(全).isDirectory()) 遍历(全, 相对)
      else 结果[相对] = fs.readFileSync(全).toString('base64')
    }
  }
  遍历(源, '')
  return 结果
}

try {
  造源码()
  const 甲 = 建分支('甲')
  const 乙 = 建分支('乙')
  const 丙 = 建分支('丙')
  断言('副本里带上了 a.ts', fs.existsSync(path.join(甲.目录, A)))
  断言('基线记录了 a.ts 的哈希', typeof 甲.基线[A] === 'string')

  写(甲.目录, A, 'export const a = "甲改的"\n')
  写(乙.目录, B, 'export const b = "乙改的"\n')
  写(乙.目录, D, 'export const d = "乙新增"\n')
  写(丙.目录, A, 'export const a = "甲改的"\n')

  // 1. 拓扑序 + 同内容去重
  console.log('[1] 拓扑序合并与同内容去重')
  const 前哈希 = 全量哈希()
  const 结果 = 合并子工作区({
    源码根: 源,
    备份根,
    分支: [
      { ...丙, 依赖: ['甲'] },
      { ...甲, 依赖: [] },
      { ...乙, 依赖: ['甲'] }
    ]
  })
  断言('整体 ok', 结果.ok === true, { 错误: 结果.错误, 冲突: 结果.冲突 })
  断言('a.ts 是甲改的', 读(A).includes('甲改的'), 读(A))
  断言('b.ts 是乙改的', 读(B).includes('乙改的'))
  断言('d.ts 被新增', fs.existsSync(path.join(源, D)))
  断言('c.ts 保持原样', 读(C).includes('原始'))
  断言('丙与甲内容一致被跳过而非冲突', 结果.跳过.some((项) => 项.includes(A)) && 结果.冲突.length === 0, 结果.跳过)
  断言('应用记录含新增与修改', 结果.应用.some((项) => 项.类型 === '新增' && 项.相对路径 === D) && 结果.应用.some((项) => 项.类型 === '修改' && 项.相对路径 === A), 结果.应用.map((项) => `${项.类型}:${项.相对路径}`))
  断言('备份目录已生成 manifest', fs.existsSync(path.join(结果.备份目录, 'manifest.json')))

  // 2. 回滚
  console.log('[2] 回滚到合并前')
  const 回滚 = 回滚合并(源, 结果.备份目录)
  断言('回滚无错误', 回滚.ok === true, 回滚.错误)
  断言('a.ts 复原', 读(A).includes('原始'))
  断言('b.ts 复原', 读(B).includes('原始'))
  断言('新增的 d.ts 被删除', !fs.existsSync(path.join(源, D)))
  断言('整目录字节与合并前一致', JSON.stringify(全量哈希()) === JSON.stringify(前哈希))

  // 3. 冲突：两分支改同一文件且内容不同
  console.log('[3] 冲突回退到合并前')
  const 丁 = 建分支('丁')
  const 戊 = 建分支('戊')
  写(丁.目录, A, 'export const a = "丁版"\n')
  写(戊.目录, A, 'export const a = "戊版"\n')
  const 冲突结果 = 合并子工作区({
    源码根: 源,
    备份根,
    分支: [
      { ...丁, 依赖: [] },
      { ...戊, 依赖: ['丁'] }
    ]
  })
  断言('整体 ok=false', 冲突结果.ok === false)
  断言('报一条冲突', 冲突结果.冲突.length === 1 && 冲突结果.冲突[0].相对路径 === A, 冲突结果.冲突)
  断言('冲突双方都被记录', 冲突结果.冲突[0].分支.includes('丁') && 冲突结果.冲突[0].分支.includes('戊'))
  断言('冲突文件回到原始（先写的那版也撤掉）', 读(A).includes('原始'), 读(A))
  断言('冲突路径不在应用记录里', !冲突结果.应用.some((项) => 项.相对路径 === A), 冲突结果.应用)

  // 4. 删除文件
  console.log('[4] 删除文件')
  const 己 = 建分支('己')
  fs.rmSync(path.join(己.目录, C))
  const 删除结果 = 合并子工作区({ 源码根: 源, 备份根, 分支: [{ ...己, 依赖: [] }] })
  断言('删除合并 ok', 删除结果.ok === true, 删除结果.错误)
  断言('c.ts 已删除', !fs.existsSync(path.join(源, C)))
  断言('应用类型记为删除', 删除结果.应用.some((项) => 项.类型 === '删除' && 项.相对路径 === C))
  回滚合并(源, 删除结果.备份目录)
  断言('回滚后 c.ts 恢复', fs.existsSync(path.join(源, C)) && 读(C).includes('原始'))

  // 5. 非法输入
  console.log('[5] 非法输入')
  const 空 = 合并子工作区({ 源码根: 源, 备份根, 分支: [] })
  断言('空分支中文拒绝', 空.ok === false && 空.错误[0].includes('没有需要合并的分支'))
  const 环 = 合并子工作区({
    源码根: 源,
    备份根,
    分支: [
      { id: '子', 目录: 甲.目录, 依赖: ['戌'], 基线: 甲.基线 },
      { id: '戌', 目录: 乙.目录, 依赖: ['子'], 基线: 乙.基线 }
    ]
  })
  断言('环中文拒绝', 环.ok === false && 环.错误[0].includes('顺序'), 环.错误)
} catch (错误) {
  项.push({ 名: '脚本异常', 过: false })
  console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
}

const 过 = 项.filter((项) => 项.过).length
console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
try { fs.rmSync(临时, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响判定 */ }
process.exit(过 === 项.length ? 0 : 1)
