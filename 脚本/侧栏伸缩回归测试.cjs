/**
 * 侧栏拖拽调宽、键盘微调、收起/展开与本地记忆回归。
 * 运行：npx electron 脚本/侧栏伸缩回归测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '侧栏伸缩')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言组 = []

function 断言(名称, 通过, 细节 = '') {
  断言组.push([名称, Boolean(通过), 细节])
}

async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(测试数据, 名称), 图.toPNG())
}

async function 执行(窗口, 代码) {
  try {
    return await 窗口.webContents.executeJavaScript(代码, true)
  } catch (错误) {
    console.error('执行失败：', 代码.slice(0, 240), 错误)
    throw 错误
  }
}

async function 等待选择器(窗口, 选择器, 超时 = 8000) {
  const 起点 = Date.now()
  while (Date.now() - 起点 < 超时) {
    if (await 执行(窗口, `Boolean(document.querySelector(${JSON.stringify(选择器)}))`)) return true
    await 等(120)
  }
  return false
}

async function 侧栏状态(窗口) {
  return JSON.parse(
    await 执行(
      窗口,
      `(() => {
        const 侧栏 = document.querySelector('.侧栏')
        const 应用 = document.querySelector('.微信聊天应用')
        const 展开 = document.querySelector('.侧栏展开按钮')
        const 拉伸 = document.querySelector('.侧栏拉伸条')
        return JSON.stringify({
          存在: Boolean(侧栏),
          显示: 侧栏 ? getComputedStyle(侧栏).display : '无',
          宽: 侧栏 ? 侧栏.getBoundingClientRect().width : 0,
          应用宽: 应用.getBoundingClientRect().width,
          主区宽: document.querySelector('.主区').getBoundingClientRect().width,
          收起类: 应用.classList.contains('侧栏已收起'),
          展开按钮: Boolean(展开),
          展开聚焦: Boolean(展开 && document.activeElement === 展开),
          收起聚焦: Boolean(document.querySelector('.侧栏收起按钮') && document.activeElement === document.querySelector('.侧栏收起按钮')),
          ariaMax: 拉伸 ? Number(拉伸.getAttribute('aria-valuemax')) : 0,
          ariaNow: 拉伸 ? Number(拉伸.getAttribute('aria-valuenow')) : 0,
          本地宽: localStorage.getItem('小M:侧栏宽'),
          本地收起: localStorage.getItem('小M:侧栏收起')
        })
      })()`
    )
  )
}

async function 拖动侧栏(窗口, 偏移) {
  const 拉条坐标 = JSON.parse(
    await 执行(
      窗口,
      `(() => {
        const r = document.querySelector('.侧栏拉伸条').getBoundingClientRect()
        return JSON.stringify({ x: Math.round(r.left + r.width / 2), y: 220 })
      })()`
    )
  )
  窗口.webContents.sendInputEvent({ type: 'mouseMove', x: 拉条坐标.x, y: 拉条坐标.y })
  窗口.webContents.sendInputEvent({ type: 'mouseDown', x: 拉条坐标.x, y: 拉条坐标.y, button: 'left', clickCount: 1 })
  const 步数 = Math.max(1, Math.ceil(Math.abs(偏移) / 10))
  for (let 序号 = 1; 序号 <= 步数; 序号 += 1) {
    const 当前位置 = 拉条坐标.x + Math.round((偏移 * 序号) / 步数)
    窗口.webContents.sendInputEvent({ type: 'mouseMove', x: 当前位置, y: 拉条坐标.y, button: 'left' })
    await 等(16)
  }
  窗口.webContents.sendInputEvent({ type: 'mouseUp', x: 拉条坐标.x + 偏移, y: 拉条坐标.y, button: 'left', clickCount: 1 })
}

async function 主流程() {
  设置仓库.保存设置({
    baseUrl: 'http://127.0.0.1:8099/v1',
    apiKey: 'qa-key',
    model: 'qa-model',
    主题: '浅色',
    autoMemory: false,
    heartbeatEnabled: false,
    defaultPermission: '标准',
    操作询问级别: '按需'
  })

  const 窗口 = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: true,
    title: '小M',
    backgroundColor: '#f5f5f5',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#f5f5f5', symbolColor: '#253247', height: 38 },
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })
  绑定主窗口(窗口)
  窗口.webContents.on('console-message', (_事件, 等级, 消息, 行, 来源) => {
    if (等级 >= 2) console.error(`[渲染进程 ${等级}] ${消息} (${来源}:${行})`)
  })
  await 窗口.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  await 等待选择器(窗口, '.侧栏')
  await 等(900)

  const 初始 = await 侧栏状态(窗口)
  await 截图(窗口, '01-默认侧栏.png')
  断言('默认侧栏约 278px 且展开入口不存在', 初始.显示 !== 'none' && Math.abs(初始.宽 - 278) < 2 && !初始.展开按钮, JSON.stringify(初始))

  // 1) 真实鼠标拖动：抓住右边界向右拖 82px
  const 拉条坐标 = JSON.parse(
    await 执行(
      窗口,
      `(() => {
        const r = document.querySelector('.侧栏拉伸条').getBoundingClientRect()
        return JSON.stringify({ x: Math.round(r.left + r.width / 2), y: 220 })
      })()`
    )
  )
  窗口.webContents.sendInputEvent({ type: 'mouseMove', x: 拉条坐标.x, y: 拉条坐标.y })
  窗口.webContents.sendInputEvent({ type: 'mouseDown', x: 拉条坐标.x, y: 拉条坐标.y, button: 'left', clickCount: 1 })
  for (let 偏移 = 12; 偏移 <= 82; 偏移 += 10) {
    窗口.webContents.sendInputEvent({ type: 'mouseMove', x: 拉条坐标.x + 偏移, y: 拉条坐标.y, button: 'left' })
    await 等(18)
  }
  窗口.webContents.sendInputEvent({ type: 'mouseMove', x: 拉条坐标.x + 82, y: 拉条坐标.y, button: 'left' })
  窗口.webContents.sendInputEvent({ type: 'mouseUp', x: 拉条坐标.x + 82, y: 拉条坐标.y, button: 'left', clickCount: 1 })
  await 等(500)
  const 拖动后 = await 侧栏状态(窗口)
  await 截图(窗口, '02-拖宽后.png')
  断言('鼠标拖动可加宽侧栏', 拖动后.宽 >= 初始.宽 + 70 && 拖动后.主区宽 === 拖动后.应用宽 - 拖动后.宽, `初始=${初始.宽} 现在=${拖动后.宽} 主区=${拖动后.主区宽}`)
  断言('拖宽结果写入本地存储', Number(拖动后.本地宽) >= 初始.宽 + 70, `本地=${拖动后.本地宽}`)

  // 2) 键盘左右微调
  await 执行(窗口, `document.querySelector('.侧栏拉伸条').focus()`)
  await 执行(
    窗口,
    `document.querySelector('.侧栏拉伸条').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }))`
  )
  await 等(300)
  const 键盘后 = await 侧栏状态(窗口)
  await 截图(窗口, '03-键盘微调.png')
  断言('方向键可以微调侧栏宽度', 键盘后.宽 >= 拖动后.宽 + 28, `前=${拖动后.宽} 后=${键盘后.宽}`)

  // 3) 收起
  await 执行(窗口, `document.querySelector('.侧栏收起按钮').click()`)
  await 等(450)
  const 收起后 = await 侧栏状态(窗口)
  await 截图(窗口, '04-侧栏收起.png')
  断言(
    '收起后侧栏不可见且主区占满宽度',
    收起后.显示 === 'none' && 收起后.宽 === 0 && 收起后.主区宽 === 收起后.应用宽 && 收起后.收起类,
    JSON.stringify(收起后)
  )
  断言('收起后出现展开按钮并接管焦点', 收起后.展开按钮 && 收起后.展开聚焦, JSON.stringify({ 按钮: 收起后.展开按钮, 聚焦: 收起后.展开聚焦 }))
  断言('收起状态写入本地存储', 收起后.本地收起 === '1', 收起后.本地收起)

  // 4) 展开
  await 执行(窗口, `document.querySelector('.侧栏展开按钮').click()`)
  await 等(450)
  const 展开后 = await 侧栏状态(窗口)
  await 截图(窗口, '05-重新展开.png')
  断言(
    '重新展开保留收起前宽度',
    展开后.显示 !== 'none' && Math.abs(展开后.宽 - 键盘后.宽) < 2 && !展开后.展开按钮 && 展开后.本地收起 === '0',
    `前=${键盘后.宽} 后=${展开后.宽}`
  )
  断言('重新展开后焦点回到收起按钮', 展开后.收起聚焦, JSON.stringify({ 收起聚焦: 展开后.收起聚焦 }))

  // 5) 双击恢复默认宽度
  await 执行(
    窗口,
    `document.querySelector('.侧栏拉伸条').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`
  )
  await 等(400)
  const 双击后 = await 侧栏状态(窗口)
  断言('双击拉伸条恢复默认 278px', Math.abs(双击后.宽 - 278) < 2, 双击后.宽)

  // 6) 先在宽窗口把侧栏设置为 420px，作为用户偏好
  await 拖动侧栏(窗口, 142)
  await 等(400)
  const 宽偏好 = await 侧栏状态(窗口)
  断言(
    '宽窗口可设置并保存 420px 偏好',
    Math.abs(宽偏好.宽 - 420) < 2 && 宽偏好.本地宽 === '420',
    JSON.stringify({ 宽: 宽偏好.宽, 本地: 宽偏好.本地宽 })
  )

  // 7) 窗口缩到 1000px：显示宽度临时夹到 360px，但用户偏好必须保留
  窗口.setSize(1000, 680)
  await 等(600)
  const 窄偏好 = await 侧栏状态(窗口)
  await 截图(窗口, '06-窄窗口.png')
  断言('窄窗口侧栏不超过 360px 且聊天区不被挤没', 窄偏好.宽 <= 361 && 窄偏好.主区宽 >= 639, JSON.stringify({ 侧栏: 窄偏好.宽, 主区: 窄偏好.主区宽 }))
  断言(
    '窄窗口显示 360px 但保留 420px 偏好',
    Math.abs(窄偏好.宽 - 360) < 2 && 窄偏好.本地宽 === '420',
    JSON.stringify({ 宽: 窄偏好.宽, 本地: 窄偏好.本地宽, ariaMax: 窄偏好.ariaMax })
  )
  断言(
    '窄窗口 ARIA 上限与实际可调上限一致',
    Math.abs(窄偏好.ariaMax - 窄偏好.宽) < 1 && Math.abs(窄偏好.ariaNow - 窄偏好.宽) < 1,
    JSON.stringify({ 宽: 窄偏好.宽, ariaMax: 窄偏好.ariaMax, ariaNow: 窄偏好.ariaNow })
  )

  // 8) 窗口放宽后恢复用户偏好，而不是永久停在 360px
  窗口.setSize(1280, 860)
  await 等(600)
  const 恢复宽 = await 侧栏状态(窗口)
  await 截图(窗口, '09-恢复宽窗口.png')
  断言(
    '窗口放宽后恢复用户偏好 420px 且 ARIA 同步',
    Math.abs(恢复宽.宽 - 420) < 2 &&
      Math.abs(恢复宽.ariaMax - 420) < 1 &&
      Math.abs(恢复宽.ariaNow - 420) < 1 &&
      恢复宽.本地宽 === '420',
    JSON.stringify({ 宽: 恢复宽.宽, 本地: 恢复宽.本地宽, ariaMax: 恢复宽.ariaMax, ariaNow: 恢复宽.ariaNow })
  )

  // 9) 窄窗口下键盘调整到 348px，收起后刷新，验证宽度与收起状态都能恢复
  窗口.setSize(1000, 680)
  await 等(500)
  await 执行(
    窗口,
    `document.querySelector('.侧栏拉伸条').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))`
  )
  await 等(260)
  await 执行(窗口, `document.querySelector('.侧栏收起按钮').click()`)
  await 等(400)
  const 收前 = await 侧栏状态(窗口)
  await 窗口.reload()
  await 等待选择器(窗口, '.主区')
  await 等(900)
  const 刷新收起 = await 侧栏状态(窗口)
  await 截图(窗口, '07-刷新后仍收起.png')
  断言(
    '刷新后仍保持收起且宽度偏好已保存',
    收前.本地宽 === '348' && 刷新收起.显示 === 'none' && 刷新收起.收起类 && 刷新收起.展开按钮,
    JSON.stringify({ 收前本地: 收前.本地宽, 刷新: 刷新收起 })
  )
  await 执行(窗口, `document.querySelector('.侧栏展开按钮').click()`)
  await 等(400)
  const 刷新展开 = await 侧栏状态(窗口)
  await 截图(窗口, '08-刷新后宽度.png')
  断言('刷新后保留已保存宽度', Math.abs(刷新展开.宽 - 348) < 2 && 刷新展开.本地收起 === '0', `宽=${刷新展开.宽}`)

  console.log('\n=== 侧栏伸缩回归 ===')
  for (const [名称, 通过, 细节] of 断言组) console.log((通过 ? '✅ ' : '❌ ') + 名称 + ' —— ' + 细节)
  const 通过数 = 断言组.filter((项) => 项[1]).length
  console.log(`\n=== ${通过数}/${断言组.length} 通过 ===`)
  console.log('截图与测试数据：' + 测试数据)
  if (通过数 !== 断言组.length) process.exitCode = 1
}

app.whenReady().then(async () => {
  try {
    初始化数据库()
    注册IPC()
    await 主流程()
    关闭数据库()
    app.quit()
  } catch (错误) {
    console.error(错误)
    process.exitCode = 1
    app.quit()
  }
})
