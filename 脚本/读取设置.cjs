/**
 * 读取当前「小M」的设置（密钥只显示掩码），并列出数据库里已存的会话数量，
 * 用于确认软件是否已经配置过可用的模型服务。
 * 运行：npx electron 脚本/读取设置.cjs
 */

const path = require('node:path')
const { app } = require('electron')

const 根 = path.join(__dirname, '..')

app.whenReady().then(() => {
  const 数据库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))

  数据库.初始化数据库()
  const 设置 = 设置仓库.读取设置()
  const 键 = String(设置.apiKey || '')
  const 掩码 = 键 ? (键.length > 10 ? 键.slice(0, 4) + '...' + 键.slice(-4) + `（长度 ${键.length}）` : '（长度过短）') : '（空）'

  console.log('设置来源：%APPDATA%\\xiaom-desktop\\数据\\小M.db（settings 表）')
  console.log('baseUrl = ' + 设置.baseUrl)
  console.log('model = ' + 设置.model)
  console.log('apiKey = ' + 掩码)
  console.log('temperature = ' + 设置.temperature)
  console.log('maxAgentSteps = ' + 设置.maxAgentSteps)
  console.log('contextMessages = ' + 设置.contextMessages)
  console.log('workingDir = ' + 设置.workingDir)
  console.log('searchProvider = ' + 设置.searchProvider)
  console.log('evolutionEnabled = ' + 设置.evolutionEnabled)
  console.log('会话数量 = ' + 会话仓库.列出会话().length)
  app.exit(0)
})
