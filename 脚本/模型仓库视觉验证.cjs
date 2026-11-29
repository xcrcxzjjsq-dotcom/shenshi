/**
 * 模型仓库栏目专项：合并后的「模型仓库」单栏，验证卡片齐全、无重复、无溢出、导航无旧项。
 * 运行：npx electron 脚本/模型仓库视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '模型仓库合并')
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
  断言.push({ 名称, 通过: Boolean(条件) })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 建窗口() {
  const 窗口 = new BrowserWindow({
    width: 1280, height: 860, show: true, backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false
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
async function 执行(窗口, 代码) { return 窗口.webContents.executeJavaScript(代码, true) }

async function 主流程() {
  const 会话 = 会话仓库.新建会话('模型仓库验证')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '验证模型仓库栏目。' })
  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1100)
  await 执行(窗口, `(() => { const b = Array.from(document.querySelectorAll('.顶栏 button')).find((x) => (x.textContent||'').includes('设置')); if (b) b.click(); return true })()`)
  await 等(700)

  // 导航项清单：当前模型 / 模型仓库 / 聚合网关 三项并列
  const 导航 = await 执行(窗口, `Array.from(document.querySelectorAll('.设置导航 .设置导航项')).map((x) => (x.textContent||'').trim())`)
  记('导航含「当前模型」', 导航.some((x) => x.includes('当前模型')), JSON.stringify(导航))
  记('导航含「模型仓库」', 导航.some((x) => x.includes('模型仓库')), JSON.stringify(导航))
  记('导航含「聚合网关」', 导航.some((x) => x.includes('聚合网关')), JSON.stringify(导航))
  记('导航不再有独立「模型」「本地模型」项', !导航.some((x) => x === '模型' || x === '本地模型' || x.includes('本地模型')), JSON.stringify(导航))

  // 默认落在「当前模型」页：只显示当前使用模型卡，不显示统一仓库列表
  const 默认页 = await 执行(窗口, `(() => {
    const 卡片 = Array.from(document.querySelectorAll('.设置内容 .设置卡片'))
    const 标题 =卡片.map((x) => (x.querySelector('.卡片标题')?.textContent||'').trim()).filter(Boolean)
    return { 标题, 有仓库列表: Boolean(document.querySelector('.模型库卡')) }
  })()`)
  记('默认「当前模型」页含当前使用模型卡', 默认页.标题.some((t) => t.includes('当前')), JSON.stringify(默认页.标题))
  记('默认页不显示统一仓库列表卡', !默认页.有仓库列表, '')

  // 点进模型仓库
  const 点开 = await 执行(窗口, `(() => { const b = Array.from(document.querySelectorAll('.设置导航 .设置导航项')).find((x) => (x.textContent||'').includes('模型仓库')); if (!b) return false; b.click(); return true })()`)
  记('可点击进入模型仓库', 点开, '')
  await 等(600)
  await 执行(窗口, `document.querySelector('.设置内容').scrollTop = 0`)
  await 等(150)

  const 数据 = await 执行(窗口, `(() => {
    const 卡片 = Array.from(document.querySelectorAll('.设置内容 .设置卡片'))
    const 标题 = 卡片.map((x) => (x.querySelector('.卡片标题')?.textContent||'').trim()).filter(Boolean)
    const 内容 = document.querySelector('.设置内容')
    return {
      页标题: document.querySelector('.设置页标题')?.textContent.trim() || '',
      标题,
      重复: 标题.filter((t, i) => 标题.indexOf(t) !== i),
      横向溢出: Boolean(内容 && 内容.scrollWidth > 内容.clientWidth + 1)
    }
  })()`)
  console.log('卡片标题:', JSON.stringify(数据.标题))
  记('模型仓库页含统一「模型仓库」列表卡', 数据.标题.includes('模型仓库'), '')
  记('不再有「内置 GGUF 运行时」卡', !数据.标题.some((t) => t.includes('内置 GGUF')), '')
  记('不再有「本地 GGUF 模型」独立卡', !数据.标题.some((t) => t.includes('本地 GGUF 模型')), '')
  记('页面不再有独立「运行时性能」卡', !数据.标题.includes('运行时性能'), '')
  记('卡片标题无重复', 数据.重复.length === 0, JSON.stringify(数据.重复))
  记('无横向溢出', !数据.横向溢出, `溢出=${数据.横向溢出}`)

  await 截图(窗口, '01-模型仓库.png')
  await 执行(窗口, `document.querySelector('.模型库卡')?.scrollIntoView({block:'start'})`)
  await 等(250); await 截图(窗口, '05-统一模型仓库列表.png')

  const 无运行时卡 = await 执行(窗口, `!document.querySelector('.本地运行时卡')`)
  记('DOM 中无内置运行时卡容器', 无运行时卡, '')
  const 无仓库卡 = await 执行(窗口, `!document.querySelector('.本地仓库卡')`)
  记('DOM 中无独立本地列表卡容器', 无仓库卡, '')
  const 无性能卡 = await 执行(窗口, `!document.querySelector('.本地性能卡')`)
  记('页面 DOM 中无独立性能卡容器', 无性能卡, '')
  const 有添加按钮 = await 执行(窗口, `Array.from(document.querySelectorAll('.模型库卡 .模型库头操作 button')).some((b)=>(b.textContent||'').trim()==='添加本地模型')`)
  记('头部有合并后的「添加本地模型」按钮', 有添加按钮, '')

  const 通过 = 断言.filter((x) => x.通过).length
  console.log(`\n=== 模型仓库合并专项：${通过}/${断言.length} 通过 ===`)
  if (通过 !== 断言.length) process.exitCode = 1
  窗口.close()
}

app.whenReady().then(async () => {
  try {
    初始化数据库(); 确保技能目录(); 注册IPC()
    await 主流程(); 关闭数据库(); app.quit()
  } catch (e) {
    console.error(e); try { 关闭数据库() } catch {}; app.exit(1)
  }
})
