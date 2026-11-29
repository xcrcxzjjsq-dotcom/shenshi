/**
 * 全界面 EasyClaw 风格专项：主壳、侧栏、顶栏、输入卡、附件菜单、模型浮层、
 * 设置面板与深色/窄窗口。运行：npx electron 脚本/全界面视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '全界面第20轮')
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
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言 = []
function 记(名称, 条件, 细节) {
  断言.push({ 名称, 通过: Boolean(条件) })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 建窗口(宽 = 1360, 高 = 860) {
  const 窗口 = new BrowserWindow({
    width: 宽,
    height: 高,
    show: true,
    backgroundColor: '#f7f7f8',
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

async function 点按钮(窗口, 文字) {
  return 执行(窗口, `(() => {
    const 按钮 = Array.from(document.querySelectorAll('button')).find((项) => (项.textContent || '').trim() === ${JSON.stringify(文字)})
    if (!按钮) return false
    按钮.click()
    return true
  })()`)
}

function 造会话() {
  const 会话 = 会话仓库.新建会话('全界面视觉验收')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '把这次界面改造的要点列一下，顺便看看输入框和侧栏。' })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    toolCalls: [{ id: '全界面-调用-1', type: 'function', function: { name: '读文件', arguments: '{"path":"渲染进程/样式/全局.css"}' } }],
    content: ''
  })
  消息仓库.追加消息({ conversationId: 会话.id, role: 'tool', toolCallId: '全界面-调用-1', toolName: '读文件', content: '✅ 已读取 300 行' })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    content: '界面已按 EasyClaw 的设计语言重排：中性黑白、细边卡片、黑色主操作。\n\n## 本次覆盖\n\n- 侧栏：品牌、新建对话、搜索、会话列表与底部入口统一为浅底扁平样式\n- 顶栏：只保留标题与轻量操作，模型名从顶栏移到底部模型切换\n- 输入卡：16px 圆角、单层细边、无阴影；附件与文件夹合并进「＋」菜单\n- 弹窗与设置：沿用 EasyClaw 的 16px 卡片与黑色主按钮\n\n下一步可以打开深色模式或窄窗口继续检查。'
  })
  会话仓库.新建会话('排版参考')
  消息仓库.追加消息({ conversationId: 会话仓库.列出会话()[0].id, role: 'user', content: '再给我一版更克制的侧栏样式。' })
}

async function 主流程() {
  造会话()
  设置仓库.保存设置({
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: 'qa-old-provider-key',
    model: 'doubao-seed-2-1-pro-260915'
  })
  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1500)

  const 基线 = await 执行(窗口, `(() => {
    const 侧栏 = document.querySelector('.侧栏')
    const 新建 = document.querySelector('.新建按钮')
    const 搜索 = document.querySelector('.搜索框 input')
    const 顶栏 = document.querySelector('.微信顶栏')
    const 输入卡 = document.querySelector('.微信输入卡')
    const 发送 = document.querySelector('.发送按钮')
    const 模型标记 = document.querySelector('.微信会话标记')
    const 侧 = 侧栏 ? getComputedStyle(侧栏) : null
    const 新 = 新建 ? getComputedStyle(新建) : null
    const 搜 = 搜索 ? getComputedStyle(搜索) : null
    const 顶 = 顶栏 ? getComputedStyle(顶栏) : null
    const 卡 = 输入卡 ? getComputedStyle(输入卡) : null
    const 发 = 发送 ? getComputedStyle(发送) : null
    return {
      侧栏背景: 侧?.backgroundColor,
      侧栏边框: 侧?.borderRightColor,
      新建背景: 新?.backgroundColor,
      新建边框: 新?.borderTopWidth,
      新建圆角: 新?.borderRadius,
      新建阴影: 新?.boxShadow,
      搜索背景: 搜?.backgroundColor,
      搜索边框: 搜?.borderTopWidth,
      顶栏高: 顶?.height,
      标题字号: document.querySelector('.顶栏标题') ? getComputedStyle(document.querySelector('.顶栏标题')).fontSize : '',
      模型标记存在: Boolean(模型标记),
      输入圆角: 卡?.borderRadius,
      输入边框: 卡?.borderTopWidth,
      输入阴影: 卡?.boxShadow,
      输入背景: 卡?.backgroundColor,
      发送背景: 发?.backgroundColor,
      发送圆角: 发?.borderRadius
    }
  })()`)
  console.log('基线:', JSON.stringify(基线, null, 2))

  记('侧栏为浅色中性底，不再使用彩色面板', /rgb\(251, 251, 252\)/.test(基线.侧栏背景 || ''), `背景=${基线.侧栏背景}`)
  记('新建对话为白底细边按钮', /rgb\(255, 255, 255\)/.test(基线.新建背景 || '') && 基线.新建边框 !== '0px' && 基线.新建阴影 === 'none', `背景=${基线.新建背景} 圆角=${基线.新建圆角} 阴影=${基线.新建阴影}`)
  记('搜索框为浅灰填充、无边框', /rgb\(245, 245, 246\)/.test(基线.搜索背景 || '') && 基线.搜索边框 === '0px', `背景=${基线.搜索背景} 边框=${基线.搜索边框}`)
  记('顶栏高度 54px', 基线.顶栏高 === '54px', `高=${基线.顶栏高}`)
  记('顶栏不再重复展示模型名', !基线.模型标记存在, `存在=${基线.模型标记存在}`)
  记('输入卡 16px 圆角、细边、无阴影', 基线.输入圆角 === '16px' && 基线.输入边框 === '1px' && 基线.输入阴影 === 'none', `圆角=${基线.输入圆角} 边框=${基线.输入边框} 阴影=${基线.输入阴影}`)
  记('发送键为圆形中性按钮', 基线.发送圆角 === '50%' && !/rgb\(47, 107, 255\)/.test(基线.发送背景 || ''), `背景=${基线.发送背景} 圆角=${基线.发送圆角}`)
  await 截图(窗口, '01-主界面.png')

  // 附件菜单
  const 菜单 = await 执行(窗口, `(async () => {
    const 开关 = document.querySelector('.附件菜单开关')
    if (!开关) return { 存在: false, 项: [] }
    开关.click()
    await new Promise((解决) => setTimeout(解决, 320))
    const 面板 = document.querySelector('.附件菜单')
    return {
      存在: Boolean(面板),
      项: [...document.querySelectorAll('.附件菜单项')].map((项) => (项.textContent || '').trim())
    }
  })()`)
  console.log('附件菜单:', JSON.stringify(菜单, null, 2))
  记('「＋」弹出附件菜单', 菜单.存在 && 菜单.项.length === 4, `项=${菜单.项.join('|')}`)
  记('附件菜单包含文件、文件夹、记忆库、技能库', ['添加文件', '添加文件夹', '记忆库', '技能库'].every((项) => 菜单.项.some((文本) => 文本.includes(项))), `项=${菜单.项.join('|')}`)
  await 截图(窗口, '02-附件菜单.png')

  // 关闭菜单，打开模型浮层
  await 执行(窗口, `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
  await 等(250)
  const 浮层 = await 执行(窗口, `(async () => {
    const 按钮 = document.querySelector('.模型切换按钮')
    if (!按钮) return { 存在: false, 选中边框: '' }
    按钮.click()
    await new Promise((解决) => setTimeout(解决, 420))
    const 选中 = document.querySelector('.模型选项.选中')
    const 样式 = 选中 ? getComputedStyle(选中) : null
    return { 存在: Boolean(document.querySelector('.模型浮层')), 选中边框: 样式?.boxShadow || '', 圆角: 样式?.borderRadius || '' }
  })()`)
  console.log('模型浮层:', JSON.stringify(浮层, null, 2))
  记('模型浮层选中态为中性描边', /rgba?\(23, 24, 26|rgb\(23, 24, 26/.test(浮层.选中边框 || ''), `box-shadow=${浮层.选中边框}`)
  记('模型选项带圆角', 浮层.圆角 && !浮层.圆角.startsWith('0px'), `圆角=${浮层.圆角}`)
  await 截图(窗口, '03-模型切换.png')
  await 执行(窗口, `document.querySelector('.模型切换按钮')?.click()`)
  await 等(200)

  // 设置面板
  await 点按钮(窗口, '设置')
  await 等(700)
  const 设置 = await 执行(窗口, `(() => {
    const 弹窗 = document.querySelector('.设置弹窗')
    const 底部 = 弹窗 ? [...弹窗.querySelectorAll('.设置底 button')].map((项) => (项.textContent || '').trim()) : []
    const 保存 = 弹窗?.querySelector('.设置底 .主按钮')
    return {
      存在: Boolean(弹窗),
      导航: [...document.querySelectorAll('.设置导航项')].map((项) => (项.textContent || '').trim()),
      底按钮: 底部,
      保存背景: 保存 ? getComputedStyle(保存).backgroundColor : '',
      顶部: [...(弹窗?.querySelectorAll('.设置返回, .设置头标题, .设置关闭') || [])].map((项) => (项.textContent || '').trim())
    }
  })()`)
  console.log('设置:', JSON.stringify(设置, null, 2))
  记('设置面板可打开', 设置.存在, `存在=${设置.存在}`)
  记('设置导航 10 项扁平展示', 设置.导航.length === 10, `项=${设置.导航.length}`)
  记('设置底部只剩「保存设置」，关闭不重复', 设置.底按钮.length === 1 && 设置.底按钮[0].includes('保存设置'), `按钮=${设置.底按钮.join('|')}`)
  记('浅色主题设置主按钮为黑色', /rgb\(23, 24, 26\)/.test(设置.保存背景 || ''), `背景=${设置.保存背景}`)
  记('设置顶部有返回、标题、关闭', 设置.顶部.join('|').includes('返回') && 设置.顶部.join('|').includes('设置'), `顶部=${设置.顶部.join('|')}`)
  await 截图(窗口, '04-设置当前模型.png')
  const 切外观 = await 执行(窗口, `(() => {
    const 项 = [...document.querySelectorAll('.设置导航项')].find((元素) => (元素.textContent || '').includes('外观'))
    if (!项) return false
    项.click()
    return true
  })()`)
  await 等(500)
  const 外观标题 = await 执行(窗口, `(document.querySelector('.设置页标题')?.textContent || '').trim()`)
  记('设置可切换到外观页', 切外观 && 外观标题 === '外观', `标题=${外观标题}`)
  await 截图(窗口, '05-设置外观.png')
  await 执行(窗口, `document.querySelector('.设置关闭')?.click()`)
  await 等(400)

  // 次级面板：用量弹窗与知识库
  const 用量 = await 执行(窗口, `(async () => {
    const 按钮 = [...document.querySelectorAll('.顶栏按钮')].find((元素) => (元素.textContent || '').includes('用量'))
    if (!按钮) return { 打开: false }
    按钮.click()
    await new Promise((解决) => setTimeout(解决, 600))
    const 弹窗 = document.querySelector('.用量弹窗')
    const 英雄 = 弹窗?.querySelector('.用量英雄卡')
    return {
      打开: Boolean(弹窗),
      英雄背景: 英雄 ? getComputedStyle(英雄).backgroundColor : '',
      英雄渐变: 英雄 ? getComputedStyle(英雄).backgroundImage : ''
    }
  })()`)
  记('用量弹窗可打开且英雄卡为中性白面', 用量.打开 && /rgb\(255, 255, 255\)/.test(用量.英雄背景 || '') && (用量.英雄渐变 === 'none' || 用量.英雄渐变 === ''), `背景=${用量.英雄背景} 渐变=${用量.英雄渐变}`)
  await 截图(窗口, '08-用量弹窗.png')
  await 执行(窗口, `document.querySelector('.用量弹窗 .弹窗关闭')?.click()`)
  await 等(300)

  const 知识 = await 执行(窗口, `(async () => {
    const 按钮 = [...document.querySelectorAll('.侧栏按钮')].find((元素) => (元素.textContent || '').includes('记忆库'))
    if (!按钮) return { 打开: false }
    按钮.click()
    await new Promise((解决) => setTimeout(解决, 700))
    const 弹窗 = document.querySelector('.弹窗')
    const 关闭 = 弹窗?.querySelector('.弹窗头 .图标按钮')
    return {
      打开: Boolean(弹窗),
      标题: (弹窗?.querySelector('.弹窗标题')?.textContent || '').trim(),
      关闭边框: 关闭 ? getComputedStyle(关闭).border : '',
      关闭阴影: 关闭 ? getComputedStyle(关闭).boxShadow : '',
      关闭聚焦: document.activeElement === 关闭
    }
  })()`)
  记('知识库面板可打开', 知识.打开 && 知识.标题.includes('知识库'), `标题=${知识.标题}`)
  await 截图(窗口, '09-知识库面板.png')
  await 执行(窗口, `document.querySelector('.弹窗 .弹窗头 .图标按钮')?.click()`)
  await 等(300)

  // 深色：走真实设置落库并重载，避免切换主题时消息层合成缓存导致截图停留在旧色
  设置仓库.保存设置({ 主题: '深色' })
  窗口.reload()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1200)
  const 深 = await 执行(窗口, `(() => {
    const 侧栏 = document.querySelector('.侧栏')
    const 卡 = document.querySelector('.微信输入卡')
    const 文字 = document.querySelector('.顶栏标题')
    const 气泡 = document.querySelector('.气泡用户')
    return {
      侧栏: 侧栏 ? getComputedStyle(侧栏).backgroundColor : '',
      卡: 卡 ? getComputedStyle(卡).backgroundColor : '',
      文字: 文字 ? getComputedStyle(文字).color : '',
      气泡: 气泡 ? getComputedStyle(气泡).backgroundColor : '',
      溢出: document.documentElement.scrollWidth > document.documentElement.clientWidth
    }
  })()`)
  console.log('深色:', JSON.stringify(深, null, 2))
  记('深色侧栏为深灰中性色', /rgb\(23, 23, 25\)/.test(深.侧栏 || ''), `背景=${深.侧栏}`)
  记('深色输入卡为深色面', /rgb\(26, 26, 28\)/.test(深.卡 || ''), `背景=${深.卡}`)
  记('深色标题为浅色文字', /rgb\(236, 236, 238\)/.test(深.文字 || ''), `颜色=${深.文字}`)
  记('深色用户气泡为深灰底', /rgb\(32, 32, 35\)/.test(深.气泡 || ''), `背景=${深.气泡}`)
  记('深色无横向溢出', !深.溢出, `溢出=${深.溢出}`)
  await 截图(窗口, '06-深色主界面.png')

  设置仓库.保存设置({ 主题: '浅色' })
  窗口.reload()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(900)
  窗口.setSize(1000, 680)
  await 等(600)
  const 窄 = await 执行(窗口, `(() => ({
    溢出: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    输入可见: Boolean(document.querySelector('.微信输入卡')),
    顶栏按钮: [...document.querySelectorAll('.顶栏按钮')].filter((项) => 项.getBoundingClientRect().width > 0).length
  }))()`)
  记('1000×680 下无横向溢出且输入卡可见', !窄.溢出 && 窄.输入可见, JSON.stringify(窄))
  await 截图(窗口, '07-窄窗口.png')

  // 快速提问小窗：独立 HTML，单独加载核对
  const 快窗 = new BrowserWindow({ width: 640, height: 96, show: true, frame: false, backgroundColor: '#f7f7f8' })
  await 快窗.loadFile(path.join(根, '资源', '快速窗.html'))
  await 等(300)
  const 快窗样式 = await 快窗.webContents.executeJavaScript(`(() => {
    const 体 = getComputedStyle(document.body)
    const 发送 = getComputedStyle(document.getElementById('send'))
    const 框 = getComputedStyle(document.getElementById('box'))
    return { 背景: 体.backgroundColor, 发送: 发送.backgroundColor, 圆角: 框.borderRadius, 阴影: 框.boxShadow }
  })()`)
  记('快速提问窗为中性色且发送键为黑色', /rgb\(247, 247, 248\)/.test(快窗样式.背景) && /rgb\(23, 24, 26\)/.test(快窗样式.发送) && /16px/.test(快窗样式.圆角), JSON.stringify(快窗样式))
  await 截图(快窗, '10-快速提问窗.png')
  快窗.destroy()

  const 通过数 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 全界面视觉专项：${通过数}/${断言.length} 通过 ===`)
  if (通过数 !== 断言.length) process.exitCode = 1
  console.log('截图已保存：' + 测试数据)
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
    app.quit()
    process.exitCode = 1
  }
})
