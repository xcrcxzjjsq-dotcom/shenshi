/**
 * 第19轮设置面板视觉专项：8 个分区、卡片分组、去重、深浅色与窄窗口。
 * 运行：npx electron 脚本/设置面板视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '设置视觉第19轮')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.setVersion('1.0.0')
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const { 确保技能目录 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言 = []

function 记(名称, 条件, 细节) {
  断言.push({ 名称, 通过: Boolean(条件), 细节 })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 建会话() {
  const 会话 = 会话仓库.新建会话('设置视觉')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '设置面板视觉专项。' })
  消息仓库.追加消息({ conversationId: 会话.id, role: 'assistant', content: '已打开设置。' })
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

async function 采集(窗口) {
  return 执行(
    窗口,
    `(() => {
      const 卡片 = Array.from(document.querySelectorAll('.设置内容 .设置卡片'))
      const 标题 = 卡片.map((项) => (项.querySelector('.卡片标题')?.textContent || '').trim()).filter(Boolean)
      const 内容 = document.querySelector('.设置内容')
      const 模型摘要 = document.querySelector('.设置内容 .模型摘要')
      const 摘要列 = 模型摘要 ? getComputedStyle(模型摘要).gridTemplateColumns.split(' ').filter(Boolean).length : 0
      return {
        页面: document.querySelector('.设置页标题')?.textContent.trim() || '',
        说明: document.querySelector('.设置页说明')?.textContent.trim() || '',
        卡片数: 卡片.length,
        标题,
        重复标题: 标题.filter((项, 序号) => 标题.indexOf(项) !== 序号),
        横向溢出: Boolean(内容 && 内容.scrollWidth > 内容.clientWidth + 1),
        保存按钮: Boolean(Array.from(document.querySelectorAll('.设置底 button')).find((项) => (项.textContent || '').includes('保存设置'))),
        状态: document.querySelector('.设置保存状态')?.textContent.trim() || '',
        底提示: document.querySelector('.设置底提示')?.textContent.trim() || '',
        内容滚动高: 内容?.scrollHeight || 0,
        内容可视高: 内容?.clientHeight || 0,
        摘要项: 模型摘要?.children.length || 0,
        摘要列
      }
    })()`
  )
}

async function 主流程() {
  建会话()
  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1100)
  await 执行(
    窗口,
    `(() => {
      const 按钮 = Array.from(document.querySelectorAll('.顶栏 button')).find((项) => (项.textContent || '').includes('设置'))
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
  await 等(600)

  const 导航 = await 执行(
    窗口,
    `(() => ({
      项: Array.from(document.querySelectorAll('.设置导航项')).map((项) => (项.textContent || '').trim()),
      分组: Array.from(document.querySelectorAll('.设置导航分组标题')).map((项) => (项.textContent || '').trim()),
      品牌: document.querySelector('.设置导航品牌')?.textContent.trim() || '',
      安全: document.querySelector('.设置导航安全提示')?.textContent.trim() || ''
    }))()`
  )
  记('设置导航 10 项扁平展示且无重复', 导航.项.length === 10 && 导航.分组.length === 0 && 导航.品牌 === '', JSON.stringify(导航))
  await 截图(窗口, '00-设置总览.png')

  const 页面 = ['当前模型', '模型仓库', '聚合网关', '工作区', '文件夹', '外观', '联网', '自我改造', '进化', '关于']
  const 采集结果 = []
  for (let i = 0; i < 页面.length; i += 1) {
    const 名称 = 页面[i]
    const 点击 = await 点导航(窗口, 名称)
    await 等(450)
    await 执行(窗口, `document.querySelector('.设置内容').scrollTop = 0`)
    await 等(120)
    const 数据 = await 采集(窗口)
    采集结果.push({ 名称, ...数据 })
    await 截图(窗口, `${String(i + 1).padStart(2, '0')}-${名称}.png`)
  }

  记(
    '10 个分区都能打开且页头一致',
    采集结果.every((项) => 项.页面 === 项.名称),
    JSON.stringify(采集结果.map((项) => [项.名称, 项.页面]))
  )
  记(
    '每个分区都有卡片且没有重复卡片',
    采集结果.every((项) => 项.卡片数 > 0 && 项.重复标题.length === 0),
    JSON.stringify(采集结果.map((项) => [项.名称, 项.卡片数, 项.重复标题]))
  )
  记(
    '每个分区底部保存入口都可见',
    采集结果.every((项) => 项.保存按钮),
    JSON.stringify(采集结果.map((项) => [项.名称, 项.保存按钮]))
  )
  记(
    '所有分区均无横向溢出',
    采集结果.every((项) => !项.横向溢出),
    JSON.stringify(采集结果.map((项) => [项.名称, 项.横向溢出]))
  )
  记(
    '工作区权限矩阵与确认策略完整',
    (() => {
      const 工作区 = 采集结果.find((项) => 项.名称 === '工作区')
      return 工作区 && 工作区.标题.includes('新对话默认权限') && 工作区.标题.includes('能力开关') && 工作区.标题.includes('操作确认策略')
    })(),
    JSON.stringify(采集结果.find((项) => 项.名称 === '工作区')?.标题)
  )
  记(
    '自我改造已分组且不再重复上下文参数',
    (() => {
      const 自改 = 采集结果.find((项) => 项.名称 === '自我改造')
      return 自改 && 自改.卡片数 === 4 && !自改.标题.includes('上下文 token 预算')
    })(),
    JSON.stringify(采集结果.find((项) => 项.名称 === '自我改造'))
  )
  记(
    '聚合网关不再有重复的保存并应用按钮',
    (() => {
      const 网关 = 采集结果.find((项) => 项.名称 === '聚合网关')
      return 网关 && !网关.标题.includes('保存并应用')
    })(),
    JSON.stringify(采集结果.find((项) => 项.名称 === '聚合网关')?.标题)
  )
  记(
    '模型页首卡展示当前使用模型',
    (() => {
      const 模型 = 采集结果.find((项) => 项.名称 === '当前模型')
      return 模型 && 模型.卡片数 >= 1 && 模型.标题.includes('当前使用模型')
    })(),
    JSON.stringify({ 卡片数: 采集结果.find((项) => 项.名称 === '当前模型')?.卡片数, 标题: 采集结果.find((项) => 项.名称 === '当前模型')?.标题 })
  )
  记(
    '关于页只有主卡、更新与数据清单三块',
    (() => {
      const 关于 = 采集结果.find((项) => 项.名称 === '关于')
      return 关于 && 关于.卡片数 === 3 && 关于.标题.includes('程序更新') && 关于.标题.includes('数据目录')
    })(),
    JSON.stringify(采集结果.find((项) => 项.名称 === '关于'))
  )

  await 点导航(窗口, '工作区')
  await 等(350)
  await 执行(窗口, `document.documentElement.dataset.主题 = '深色'`)
  await 等(350)
  await 截图(窗口, '09-深色工作区.png')
  const 深色 = await 采集(窗口)
  记('深色工作区无横向溢出且保存入口仍在', !深色.横向溢出 && 深色.保存按钮, JSON.stringify({ 溢出: 深色.横向溢出, 保存: 深色.保存按钮 }))
  await 执行(窗口, `document.documentElement.dataset.主题 = '浅色'`)

  窗口.setSize(1000, 680)
  await 等(450)
  await 执行(窗口, `document.querySelector('.设置内容').scrollTop = 0`)
  await 截图(窗口, '10-窄窗口工作区.png')
  const 窄 = await 采集(窗口)
  记('1000×680 下工作区无横向溢出且保存入口可见', !窄.横向溢出 && 窄.保存按钮, JSON.stringify({ 溢出: 窄.横向溢出, 保存: 窄.保存按钮, 页面: 窄.页面 }))

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 设置视觉专项：${通过}/${断言.length} 通过 ===`)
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
