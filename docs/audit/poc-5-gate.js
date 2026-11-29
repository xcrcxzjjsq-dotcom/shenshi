/**
 * S5-5 验收：自动测试门槛。
 * 1) 全量跑通且退出码 0；
 * 2) 注入一个必然失败的脚本 → 门槛必须不通过（退出码 1）；
 * 3) 指定不存在的脚本 → 中文报错而不是静默通过。
 */
const path = require('path')
const fs = require('fs')
const { spawnSync } = require('child_process')

const 根 = path.join(__dirname, '..', '..')
const 入口 = path.join(根, '脚本', '自动测试.mjs')
const 项 = []
const 断言 = (名, 条件, 附加) => {
  项.push({ 名, 过: !!条件 })
  console.log(`  ${条件 ? 'PASS' : 'FAIL'} ${名}  ${附加 === undefined ? '' : JSON.stringify(附加)}`)
}

const 跑 = (参数) => spawnSync(process.execPath, [入口, ...参数], { cwd: 根, encoding: 'utf8', timeout: 300000 })
const 合 = (结果) => `${结果.stdout || ''}${结果.stderr || ''}`

const 临时脚本 = path.join(根, 'docs', 'audit', 'poc-5-tmp-failing.js')

try {
  console.log('[1] 全量门槛')
  const 全量 = 跑([])
  断言('全量退出码为 0', 全量.status === 0, 全量.status)
  断言('输出含全部通过', 合(全量).includes('自动测试全部通过'), 合(全量).split(/\r?\n/).filter(Boolean).slice(-2))
  断言('四个脚本都被执行', 合(全量).includes('任务图校验') && 合(全量).includes('子任务调度器') && 合(全量).includes('子工作区合并') && 合(全量).includes('子工作区副本与清理'))

  console.log('[2] 注入失败脚本 → 门槛不通过')
  fs.writeFileSync(
    临时脚本,
    [
      'const 项 = 2',
      'console.log("  PASS 甲")',
      'console.log("  FAIL 乙")',
      'console.log(`\\n合计 ${项} 项，通过 1，失败 1`)',
      'process.exit(1)'
    ].join('\n'),
    'utf8'
  )
  const 注入 = 跑(['--注入=poc-5-tmp-failing.js'])
  断言('退出码为 1', 注入.status === 1, 注入.status)
  断言('输出指出未通过', 合(注入).includes('自动测试未通过'), 合(注入).split(/\r?\n/).filter(Boolean).slice(-2))
  断言('失败脚本被点名', 合(注入).includes('注入脚本') && 合(注入).includes('FAIL 乙'))

  console.log('[3] 指定不存在的脚本')
  const 缺失 = 跑(['--只跑=poc-5-not-exist.js'])
  断言('退出码为 1', 缺失.status === 1, 缺失.status)
  断言('中文提示缺脚本', 合(缺失).includes('没有这些脚本'), 合(缺失).trim().slice(0, 120))
} catch (错误) {
  项.push({ 名: '脚本异常', 过: false })
  console.log('  FAIL 脚本异常', 错误 && 错误.stack || 错误)
} finally {
  try { fs.rmSync(临时脚本, { force: true }) } catch { /* 临时脚本清理失败不影响判定 */ }
}

const 过 = 项.filter((项) => 项.过).length
console.log(`\n合计 ${项.length} 项，通过 ${过}，失败 ${项.length - 过}`)
process.exit(过 === 项.length ? 0 : 1)
