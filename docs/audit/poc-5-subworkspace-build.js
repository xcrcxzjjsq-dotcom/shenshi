/**
 * F5 补测：子工作区（副本）里能否真跑 `vite build`，而不只是 typecheck。
 * 运行：node docs\audit\poc-5-subworkspace-build.js（纯 node；真实建副本、真实 build、跑完清理）
 */
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

const 根 = path.resolve(__dirname, '..', '..')
const { 创建子工作区, 清理子工作区 } = require(path.join(根, 'dist-main', '主进程', '智能体', '子工作区.js'))

const 基 = path.join(根, '构建日志', 'sub-build-probe')
const 副本 = path.join(基, 'sub-f5')
const 结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  结果.push({ 名称, 通过, 详情 })
  console.log(`  ${通过 ? '✓' : '✗'} ${名称}${详情 ? ' — ' + 详情 : ''}`)
}

try {
  if (fs.existsSync(副本)) 清理子工作区(副本)
  console.log('\n[1] 建副本')
  const 建 = 创建子工作区(根, 副本)
  console.log(`  复制 ${建.复制文件数} 文件 / ${(建.复制字节 / 1024 / 1024).toFixed(2)} MB，依赖 ${建.依赖链接}`)

  console.log('\n[2] 副本内跑 vite build')
  const 开始 = Date.now()
  const 构建 = spawnSync(process.execPath, [path.join(副本, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
    cwd: 副本,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, XM_语法目录: path.join(根, '资源', '语法') }
  })
  const 输出 = `${构建.stdout || ''}${构建.stderr || ''}`
  const 耗时 = Date.now() - 开始
  console.log(`  exit=${构建.status} 耗时 ${耗时}ms`)
  console.log(输出.split('\n').filter((行) => 行.trim()).slice(-8).map((行) => '  | ' + 行).join('\n'))

  断言('vite build 退出码 0', 构建.status === 0, `exit ${构建.status}`)
  断言('产出 dist-renderer/index.html', fs.existsSync(path.join(副本, 'dist-renderer', 'index.html')))
  const 资源产出 = fs.existsSync(path.join(副本, 'dist-renderer', 'assets'))
  断言('产出 assets 目录', 资源产出)
  断言('构建耗时 < 60s', 耗时 < 60000, `${耗时}ms`)
} catch (错误) {
  断言('F5 探针未抛异常', false, String(错误 && 错误.message))
} finally {
  try {
    清理子工作区(副本)
    断言('副本已清理', !fs.existsSync(副本))
  } catch (错误) {
    断言('副本已清理', false, String(错误 && 错误.message))
  }
  try {
    if (fs.existsSync(基) && fs.readdirSync(基).length === 0) fs.rmdirSync(基)
  } catch {}

  const 失败 = 结果.filter((项) => 项.失败 || !项.通过).length
  console.log(`\n通过 ${结果.filter((项) => 项.通过).length}，失败 ${失败}`)
  process.exit(失败 ? 1 : 0)
}
