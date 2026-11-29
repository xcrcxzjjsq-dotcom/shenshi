/**
 * S5-5b 验收：自改造隔离化。
 * 核心不变量：门槛没过时，源码根一个字节都不许变；过了才收拢，收拢失败要回滚。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')

const 模块根 = path.join(__dirname, '..', '..', 'dist-main', '主进程')
const { 准备隔离改造, 校验并收拢, 放弃隔离改造 } = require(path.join(模块根, '自改造', '隔离改造.js'))

const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件 })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-selfmod-'))
const 源 = path.join(临时, '源码')
const 备份根 = path.join(临时, '备份')
const A = '主进程/a.ts'
const B = '共享/b.ts'

function 造源码() {
  fs.mkdirSync(path.join(源, '主进程'), { recursive: true })
  fs.mkdirSync(path.join(源, '共享'), { recursive: true })
  fs.writeFileSync(path.join(源, A), 'export const a = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, B), 'export const b = "原始"\n', 'utf8')
  fs.writeFileSync(path.join(源, 'package.json'), '{"name":"selfmod-poc"}\n', 'utf8')
}

const 读 = (相对) => fs.readFileSync(path.join(源, 相对), 'utf8')
const 写 = (目录, 相对, 内容) => fs.writeFileSync(path.join(目录, 相对), 内容, 'utf8')

function 造副本(名) {
  return 准备隔离改造({ 源码根: 源, 副本目录: path.join(临时, '副本', 名) })
}

;(async () => {
try {
  造源码()
  const 原始哈希 = fs.readFileSync(path.join(源, A), 'utf8') + fs.readFileSync(path.join(源, B), 'utf8')

  console.log('[1] 门槛不通过 → 源码根不动')
  const 一 = 造副本('run-1')
  断言('副本已建好', fs.existsSync(一.副本) && 一.复制文件数 >= 3, { 文件数: 一.复制文件数, 链接: 一.依赖链接 })
  断言('基线含 a.ts', typeof 一.基线[A] === 'string')
  写(一.副本, A, 'export const a = "改坏了"\n')
  const 失败 = await 校验并收拢({
    源码根: 源, 副本: 一.副本, 基线: 一.基线, 备份根,
    校验器: async () => ({ ok: false, message: '类型检查失败（桩）' })
  })
  断言('结果 ok=false', 失败.ok === false)
  断言('提示说明源码根未变', 失败.message.includes('源码根保持原样'), 失败.message)
  断言('源码根仍是原始内容', 读(A).includes('原始'), 读(A))
  断言('副本已删除', 失败.副本已删除 === true && !fs.existsSync(一.副本))
  断言('没有产生应用记录', 失败.应用.length === 0)

  console.log('[2] 校验器抛异常 → 也按失败处理')
  const 二 = 造副本('run-2')
  写(二.副本, A, 'export const a = "又改坏"\n')
  const 抛错 = await 校验并收拢({
    源码根: 源, 副本: 二.副本, 基线: 二.基线, 备份根,
    校验器: async () => { throw new Error('npm 进程被系统杀掉') }
  })
  断言('异常也算失败', 抛错.ok === false && 抛错.message.includes('校验器异常'), 抛错.message)
  断言('源码根没被写', 读(A).includes('原始'))

  console.log('[3] 门槛通过 → 收拢回源码根')
  const 三 = 造副本('run-3')
  写(三.副本, A, 'export const a = "改造后"\n')
  写(三.副本, B, 'export const b = "改造后"\n')
  写(三.副本, '主进程/新增.ts', 'export const 新增 = true\n')
  const 通过 = await 校验并收拢({
    源码根: 源, 副本: 三.副本, 基线: 三.基线, 备份根,
    校验器: async (目录) => ({ ok: true, message: `桩校验通过 ${目录}` })
  })
  断言('结果 ok=true', 通过.ok === true, 通过.message)
  断言('a.ts 已更新', 读(A).includes('改造后'))
  断言('b.ts 已更新', 读(B).includes('改造后'))
  断言('新增文件已落盘', fs.existsSync(path.join(源, '主进程', '新增.ts')))
  断言('应用记录三条', 通过.应用.length === 3, 通过.应用)
  断言('副本已删除', 通过.副本已删除 === true && !fs.existsSync(三.副本))
  断言('备份目录可用于回滚', fs.existsSync(path.join(通过.备份目录, 'manifest.json')))

  console.log('[4] 收拢后回滚能回到原样')
  const 回滚 = require(path.join(模块根, '智能体', '合并器.js')).回滚合并(源, 通过.备份目录)
  断言('回滚成功', 回滚.ok === true, 回滚.错误)
  断言('a/b 复原', 读(A).includes('原始') && 读(B).includes('原始'))
  断言('新增文件被撤销', !fs.existsSync(path.join(源, '主进程', '新增.ts')))
  断言('整目录回到原始哈希', fs.readFileSync(path.join(源, A), 'utf8') + fs.readFileSync(path.join(源, B), 'utf8') === 原始哈希)

  console.log('[5] 放弃改造只删副本')
  const 四 = 造副本('run-4')
  写(四.副本, A, 'export const a = "草稿"\n')
  const 放弃 = 放弃隔离改造(四.副本)
  断言('放弃成功', 放弃.ok === true && 放弃.已删除 === true, 放弃.message)
  断言('源码根仍是原始', 读(A).includes('原始'))
} catch (错误) {
  项.push({ 名: '脚本异常', 过: false })
  console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
}

const 过 = 项.filter((项) => 项.过).length
console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
try { fs.rmSync(临时, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响判定 */ }
process.exit(过 === 项.length ? 0 : 1)
})()
