/**
 * 阶段 5 S5-2 验收：子 Agent 工作区（白名单副本 + junction + 清理）。
 * 运行：node docs\audit\poc-5-subworkspace.js（纯 node；真实建副本并跑一次 typecheck）
 */
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

const 根 = path.resolve(__dirname, '..', '..')
const { 创建子工作区, 清理子工作区, 扫描残留子工作区 } = require(path.join(根, 'dist-main', '主进程', '智能体', '子工作区.js'))

const 结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  结果.push({ 名称, 通过 })
  console.log((通过 ? '  PASS ' : '  FAIL ') + 名称 + (详情 ? '  → ' + 详情 : ''))
}

const 基 = path.join(os.tmpdir(), 'xiaom-subws-' + Date.now())
fs.mkdirSync(基, { recursive: true })

console.log('\n[1] 建副本')
const 副本 = path.join(基, 'sub-a')
const 建 = 创建子工作区(根, 副本)
console.log('  目录 ' + 建.目录)
console.log('  复制 ' + 建.复制文件数 + ' 文件 / ' + (建.复制字节 / 1024 / 1024).toFixed(2) + ' MB，依赖 ' + 建.依赖链接)
断言('复制体积在 10 MB 内', 建.复制字节 < 10 * 1024 * 1024, (建.复制字节 / 1024 / 1024).toFixed(2) + ' MB')
断言('没有复制 node_modules 内容', !fs.existsSync(path.join(副本, 'node_modules', 'typescript', 'package.json')) || 建.依赖链接 === 'junction')
断言('依赖走 junction', 建.依赖链接 === 'junction', 建.依赖链接)
断言('入口文件齐全', ['package.json', 'tsconfig.main.json', 'tsconfig.json', 'vite.config.ts'].every((项) => fs.existsSync(path.join(副本, 项))))
断言('源码目录齐全', ['主进程', '渲染进程', '共享', '脚本'].every((项) => fs.existsSync(path.join(副本, 项))))
断言('重复创建被拒绝', (() => {
  try {
    创建子工作区(根, 副本)
    return false
  } catch (错误) {
    return String(错误 && 错误.message || '').includes('已存在')
  }
})())

console.log('\n[2] 副本内跑真实 typecheck')
const 起 = Date.now()
const 跑 = spawnSync('npm', ['run', 'typecheck'], { cwd: 副本, shell: true, encoding: 'utf8', timeout: 240000 })
const 耗时 = Date.now() - 起
const 输出 = String(跑.stdout || '') + String(跑.stderr || '')
console.log('  退出码 ' + 跑.status + '，耗时 ' + (耗时 / 1000).toFixed(1) + 's')
断言('副本内 typecheck 通过', 跑.status === 0, 输出.split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 200))

console.log('\n[3] 清理')
const 清 = 清理子工作区(副本)
断言('清理后目录不存在', 清.已删除 && !fs.existsSync(副本), '删除 ' + 清.删除文件数 + ' 文件')

console.log('\n[4] 残留扫描')
const 旧 = path.join(基, 'sub-old')
fs.mkdirSync(旧, { recursive: true })
const 旧时间 = new Date(Date.now() - 48 * 60 * 60 * 1000)
fs.utimesSync(旧, 旧时间, 旧时间)
const 残留 = 扫描残留子工作区(基, 24 * 60 * 60 * 1000)
断言('识别 48h 前的残留', 残留.length === 1 && 残留[0] === 旧, 残留.join(','))
fs.rmSync(基, { recursive: true, force: true })

const 失败数 = 结果.filter((项) => !项.通过).length
console.log('\n合计 ' + 结果.length + ' 项，通过 ' + (结果.length - 失败数) + '，失败 ' + 失败数)
process.exit(失败数 === 0 ? 0 : 1)
