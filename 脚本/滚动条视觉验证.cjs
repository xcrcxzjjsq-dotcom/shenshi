/**
 * 第19轮聊天滚动条专项：真实滚动容器、6px 无箭头拇指、悬停/滚动截图。
 * 运行：npx electron 脚本/滚动条视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '滚动条第19轮')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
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

function 创建长会话() {
  const 会话 = 会话仓库.新建会话('滚动条专项')
  for (let i = 1; i <= 32; i += 1) {
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'user',
      content: `第 ${i} 条提问：帮我核对发布目录和安装包记录。`
    })
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'assistant',
      content: `第 ${i} 条回答：发布目录共 ${i} 个文件，安装包校验正常。\n\n这是用于验证滚动条的可滚动正文。`
    })
  }
  return 会话
}

function 创建窗口() {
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

async function 主流程() {
  创建长会话()
  const 窗口 = 创建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1200)

  const 状态 = await 执行(
    窗口,
    `(() => {
      const 容器 = document.querySelector('.消息滚动 [data-testid="virtuoso-scroller"]')
      if (!容器) return { 存在: false }
      const 条 = getComputedStyle(容器, '::-webkit-scrollbar')
      const 拇指 = getComputedStyle(容器, '::-webkit-scrollbar-thumb')
      const 轨道 = getComputedStyle(容器, '::-webkit-scrollbar-track')
      const 按钮 = getComputedStyle(容器, '::-webkit-scrollbar-button')
      return {
        存在: true,
        类: 容器.className,
        宽: 条.width,
        高: 条.height,
        无按钮: 按钮.display === 'none' || 按钮.height === '0px',
        拇指色: 拇指.backgroundColor,
        拇指圆角: 拇指.borderRadius,
        拇指最小高: 拇指.minHeight,
        轨道色: 轨道.backgroundColor,
        实际滚动占宽: 容器.offsetWidth - 容器.clientWidth,
        可滚动: 容器.scrollHeight > 容器.clientHeight + 20,
        虚拟总高: 容器.scrollHeight,
        视口高: 容器.clientHeight
      }
    })()`
  )
  await 截图(窗口, '01-顶部.png')

  await 执行(窗口, `document.querySelector('.消息滚动 [data-testid="virtuoso-scroller"]').scrollTop = 900`)
  await 等(500)
  await 截图(窗口, '02-滚动中.png')
  const 滚动后 = await 执行(
    窗口,
    `(() => {
      const 容器 = document.querySelector('.消息滚动 [data-testid="virtuoso-scroller"]')
      return { 顶部: Math.round(容器.scrollTop), 可见消息数: document.querySelectorAll('.消息行').length }
    })()`
  )

  await 执行(窗口, `document.documentElement.dataset.主题 = '深色'`)
  await 等(400)
  await 截图(窗口, '03-深色滚动条.png')
  const 深色 = await 执行(
    窗口,
    `(() => {
      const 容器 = document.querySelector('.消息滚动 [data-testid="virtuoso-scroller"]')
      return {
        拇指: getComputedStyle(容器, '::-webkit-scrollbar-thumb').backgroundColor,
        轨道: getComputedStyle(容器, '::-webkit-scrollbar-track').backgroundColor
      }
    })()`
  )
  await 执行(窗口, `document.documentElement.dataset.主题 = '浅色'`)
  await 等(300)

  窗口.setSize(1000, 680)
  await 等(400)
  await 截图(窗口, '04-窄窗口.png')
  const 窄 = await 执行(
    窗口,
    `(() => ({
      视口: document.documentElement.clientWidth,
      横向溢出: document.documentElement.scrollWidth > window.innerWidth + 1,
      滚动条宽: getComputedStyle(document.querySelector('.消息滚动 [data-testid="virtuoso-scroller"]'), '::-webkit-scrollbar').width
    }))()`
  )

  记('命中真实 Virtuoso 滚动容器', 状态.存在 && 状态.可滚动, JSON.stringify({ 类: 状态.类, 可滚动: 状态.可滚动, 总高: 状态.虚拟总高, 视口: 状态.视口高 }))
  记('滚动条 6px 且没有箭头按钮', 状态.宽 === '6px' && 状态.无按钮, `宽=${状态.宽} 无按钮=${状态.无按钮}`)
  记('实际占位与 6px 一致', 状态.实际滚动占宽 === 6, `实际=${状态.实际滚动占宽}px`)
  记('拇指为圆角且无边框轨道', 状态.拇指圆角 !== '0px' && 状态.拇指色 !== 'rgba(0, 0, 0, 0)' && (状态.轨道色 === 'rgba(0, 0, 0, 0)' || 状态.轨道色 === 'transparent'), JSON.stringify({ 拇指: 状态.拇指色, 圆角: 状态.拇指圆角, 轨道: 状态.轨道色 }))
  记('滚动后仍渲染可见消息', 滚动后.顶部 > 500 && 滚动后.可见消息数 > 0, JSON.stringify(滚动后))
  记('深色主题滚动条仍有可见拇指且轨道透明', 深色.拇指 !== 状态.拇指色 && (深色.轨道 === 'rgba(0, 0, 0, 0)' || 深色.轨道 === 'transparent'), JSON.stringify(深色))
  记('窄窗口滚动条仍为 6px 且无横向溢出', 窄.滚动条宽 === '6px' && !窄.横向溢出, JSON.stringify(窄))

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 滚动条专项：${通过}/${断言.length} 通过 ===`)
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
