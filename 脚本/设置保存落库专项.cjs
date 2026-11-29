/**
 * 第19轮设置保存落库专项：跨 7 个分区改动后一次保存，读库与重开回显。
 * 运行：npx electron 脚本/设置保存落库专项.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '设置保存第19轮')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const { 确保技能目录 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言 = []

function 记(名称, 条件, 细节) {
  断言.push({ 名称, 通过: Boolean(条件), 细节 })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 建会话() {
  const 会话 = 会话仓库.新建会话('设置保存专项')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '验证设置保存。' })
  消息仓库.追加消息({ conversationId: 会话.id, role: 'assistant', content: '开始验证。' })
  return 会话
}

function 建窗口() {
  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    show: true,
    backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })
  绑定主窗口(窗口)
  void 窗口.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  return 窗口
}

async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(测试数据, 名称), 图.toPNG())
}

async function 执行(窗口, 代码) {
  return 窗口.webContents.executeJavaScript(代码, true)
}

async function 点导航(窗口, 名称) {
  return 执行(
    窗口,
    `(() => {
      const 项 = Array.from(document.querySelectorAll('.设置导航 .设置导航项')).find((按钮) => (按钮.textContent || '').trim().endsWith(${JSON.stringify(名称)}))
      if (!项) return false
      项.click()
      return true
    })()`
  )
}

async function 设字段(窗口, 标签, 值) {
  return 执行(
    窗口,
    `(() => {
      const 字段 = Array.from(document.querySelectorAll('.设置内容 .字段')).find((项) => {
        const 标签节点 = 项.querySelector('.字段标签')
        return 标签节点 && (标签节点.textContent || '').trim().includes(${JSON.stringify(标签)})
      })
      if (!字段) return false
      const 目标 = 字段.querySelector('input:not([type=file]), textarea, select')
      if (!目标) return false
      const 原型 = 目标.tagName === 'SELECT' ? HTMLSelectElement.prototype : 目标.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const 设置值 = Object.getOwnPropertyDescriptor(原型, 'value')?.set
      if (设置值) 设置值.call(目标, ${JSON.stringify(值)})
      else 目标.value = ${JSON.stringify(值)}
      目标.dispatchEvent(new Event('input', { bubbles: true }))
      目标.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`
  )
}

async function 设文本域(窗口, 名称, 值) {
  return 执行(
    窗口,
    `(() => {
      const 目标 = document.querySelector('textarea[aria-label=' + JSON.stringify(${JSON.stringify(名称)}) + ']')
      if (!目标) return false
      const 设置值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      if (设置值) 设置值.call(目标, ${JSON.stringify(值)})
      else 目标.value = ${JSON.stringify(值)}
      目标.dispatchEvent(new Event('input', { bubbles: true }))
      目标.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`
  )
}

async function 点开关(窗口, 标签) {
  return 执行(
    窗口,
    `(() => {
      const 行 = Array.from(document.querySelectorAll('.设置内容 .开关行')).find((项) => (项.textContent || '').includes(${JSON.stringify(标签)}))
      const 开关 = 行?.querySelector('.开关')
      if (!开关) return false
      开关.click()
      return true
    })()`
  )
}

async function 读字段(窗口, 标签) {
  return 执行(
    窗口,
    `(() => {
      const 字段 = Array.from(document.querySelectorAll('.设置内容 .字段')).find((项) => {
        const 标签节点 = 项.querySelector('.字段标签')
        return 标签节点 && (标签节点.textContent || '').trim().includes(${JSON.stringify(标签)})
      })
      const 目标 = 字段?.querySelector('input:not([type=file]), textarea, select')
      return 目标 ? 目标.value : null
    })()`
  )
}

async function 保存(窗口) {
  await 执行(
    窗口,
    `(() => {
      const 按钮 = Array.from(document.querySelectorAll('.设置底 button')).find((项) => (项.textContent || '').includes('保存设置'))
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
  await 等(1200)
}

async function 主流程() {
  建会话()
  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1100)
  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.顶栏 button')).find((项) => (项.textContent || '').includes('设置'))?.click()`
  )
  await 等(600)
  const 初始设置 = 设置仓库.读取设置()

  // 外观：主题
  await 点导航(窗口, '外观')
  await 等(300)
  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.主题卡')).find((项) => (项.querySelector('.主题名')?.textContent || '').trim() === '深色')?.click()`
  )

  // 联网：提供方、地址、超时、抓取字符
  await 点导航(窗口, '联网')
  await 等(300)
  await 设字段(窗口, '搜索提供方', 'searxng')
  await 设字段(窗口, '搜索服务地址', 'http://127.0.0.1:18888')
  await 设字段(窗口, '搜索超时（毫秒）', '23456')
  await 设字段(窗口, '网页抓取最大字符', '34567')

  // 工作区：工作目录、附加提示词、自动长期记忆
  await 点导航(窗口, '工作区')
  await 等(300)
  await 设文本域(窗口, '附加系统提示词', '保存专项：回答先给结论。')
  await 点开关(窗口, '自动写入长期记忆')

  // 自我改造：源码目录、白名单、版本数
  await 点导航(窗口, '自我改造')
  await 等(300)
  await 设字段(窗口, '源码目录', path.join(测试数据, '源码副本'))
  await 设字段(窗口, '允许改写的相对路径', '共享\\类型.ts\n主进程\\工具\\注册.ts')
  await 设字段(窗口, '保留版本数', '17')

  // 进化：每日复盘时间、更新地址
  await 点导航(窗口, '进化')
  await 等(300)
  await 设字段(窗口, '每日复盘时间', '04:25')
  await 设字段(窗口, '更新清单地址', 'https://example.com/xiaom/save-test.json')

  // 关于：程序更新源
  await 点导航(窗口, '关于')
  await 等(300)
  await 设字段(窗口, '程序更新源', 'https://example.com/xiaom/latest.json')

  // 聚合网关：端口与令牌，不启用，避免占用端口
  await 点导航(窗口, '聚合网关')
  await 等(300)
  await 设字段(窗口, '监听端口', '17999')
  await 设字段(窗口, '访问令牌', 'xm-save-roundtrip-token')

  const 未保存 = await 执行(窗口, `document.querySelector('.设置保存状态')?.textContent.trim() || ''`)
  记('跨分区改动后统一显示未保存', 未保存.includes('未保存'), 未保存)
  await 截图(窗口, '01-保存前关于页.png')
  await 保存(窗口)
  const 保存后状态 = await 执行(窗口, `document.querySelector('.设置保存状态')?.textContent.trim() || ''`)
  await 截图(窗口, '02-保存后关于页.png')
  记('保存后状态切回全部已保存', 保存后状态.includes('已保存'), 保存后状态)

  const 已存 = 设置仓库.读取设置()
  const 检查 = {
    主题: 已存.主题 === '深色',
    搜索: 已存.searchProvider === 'searxng' && 已存.searchEndpoint === 'http://127.0.0.1:18888' && 已存.searchTimeoutMs === 23456 && 已存.fetchMaxChars === 34567,
    工作区: 已存.workingDir === 初始设置.workingDir && 已存.systemPromptExtra === '保存专项：回答先给结论。' && 已存.autoMemory === false,
    自改: 已存.selfModifySourceDir === path.join(测试数据, '源码副本') && 已存.selfModifyAllowedPaths === '共享\\类型.ts\n主进程\\工具\\注册.ts' && 已存.selfModifyMaxVersions === 17,
    进化: 已存.evolutionTime === '04:25' && 已存.manifestUrl === 'https://example.com/xiaom/save-test.json',
    关于: 已存.程序更新源 === 'https://example.com/xiaom/latest.json',
    网关: 已存.聚合网关端口 === 17999 && 已存.聚合网关访问令牌 === 'xm-save-roundtrip-token' && 已存.聚合网关启用 === false
  }
  记('外观主题真实落库', 检查.主题, `主题=${已存.主题}`)
  记('联网四项真实落库', 检查.搜索, JSON.stringify({ 提供方: 已存.searchProvider, 地址: 已存.searchEndpoint, 超时: 已存.searchTimeoutMs, 抓取: 已存.fetchMaxChars }))
  记('工作区提示词与记忆开关真实落库且目录未被误改', 检查.工作区, JSON.stringify({ 目录: 已存.workingDir, 提示词: 已存.systemPromptExtra, 记忆: 已存.autoMemory }))
  记('自我改造三项真实落库', 检查.自改, JSON.stringify({ 目录: 已存.selfModifySourceDir, 版本数: 已存.selfModifyMaxVersions, 路径: 已存.selfModifyAllowedPaths }))
  记('进化两项真实落库', 检查.进化, JSON.stringify({ 时间: 已存.evolutionTime, 地址: 已存.manifestUrl }))
  记('关于更新源真实落库', 检查.关于, `更新源=${已存.程序更新源}`)
  记('聚合网关三项真实落库且未启用', 检查.网关, JSON.stringify({ 端口: 已存.聚合网关端口, 令牌: 已存.聚合网关访问令牌, 启用: 已存.聚合网关启用 }))

  // 关闭并重开设置，检查跨分区回显。
  await 执行(窗口, `document.querySelector('.设置弹窗 .弹窗头 .图标按钮')?.click()`)
  await 等(350)
  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.顶栏 button')).find((项) => (项.textContent || '').includes('设置'))?.click()`
  )
  await 等(500)
  await 点导航(窗口, '联网')
  await 等(300)
  const 回显 = {
    提供方: await 读字段(窗口, '搜索提供方'),
    地址: await 读字段(窗口, '搜索服务地址'),
    超时: await 读字段(窗口, '搜索超时（毫秒）')
  }
  记(
    '重开设置后联网值正确回显',
    回显.提供方 === 'searxng' && 回显.地址 === 'http://127.0.0.1:18888' && 回显.超时 === '23456',
    JSON.stringify(回显)
  )
  await 点导航(窗口, '进化')
  await 等(300)
  const 进化回显 = {
    时间: await 读字段(窗口, '每日复盘时间'),
    地址: await 读字段(窗口, '更新清单地址')
  }
  记(
    '重开设置后进化值正确回显',
    进化回显.时间 === '04:25' && 进化回显.地址 === 'https://example.com/xiaom/save-test.json',
    JSON.stringify(进化回显)
  )
  await 点导航(窗口, '工作区')
  await 等(300)
  const 工作区回显 = await 执行(窗口, `document.querySelector('textarea[aria-label="附加系统提示词"]')?.value || ''`)
  记('重开设置后工作区提示词正确回显', 工作区回显 === '保存专项：回答先给结论。', 工作区回显)
  await 点导航(窗口, '自我改造')
  await 等(300)
  const 自改回显 = {
    目录: await 读字段(窗口, '源码目录'),
    版本数: await 读字段(窗口, '保留版本数')
  }
  记(
    '重开设置后自我改造值正确回显',
    自改回显.目录 === path.join(测试数据, '源码副本') && 自改回显.版本数 === '17',
    JSON.stringify(自改回显)
  )
  await 截图(窗口, '03-重开自改回显.png')

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 设置保存专项：${通过}/${断言.length} 通过 ===`)
  if (通过 !== 断言.length) process.exitCode = 1
}

app.whenReady().then(async () => {
  try {
    初始化数据库()
    确保技能目录()
    注册IPC()
    await 主流程()
    关闭数据库()
    app.quit()
  } catch (错误) {
    console.error(错误)
    try {
      关闭数据库()
    } catch {
      // 已关闭
    }
    app.exit(1)
  }
})
