/**
 * 运行器界面验证：默认运行器下拉、文件夹页运行器根目录、模型卡片「× 移出」、
 * 本地模型编辑弹窗运行器块（与添加本地模型弹窗共用同一渲染函数）。
 * 运行：npx electron 脚本/运行器界面验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '运行器界面')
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
  断言.push(Boolean(条件))
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节 ?? ''}`)
}
async function 执行(窗口, 代码) { return 窗口.webContents.executeJavaScript(代码, true) }
async function 截图(窗口, 名称) {
  let 图 = await 窗口.webContents.capturePage()
  for (let 次 = 0; 次 < 3 && (!图 || 图.isEmpty()); 次 += 1) {
    await 等(250)
    图 = await 窗口.webContents.capturePage()
  }
  const 目标 = path.join(测试数据, 名称)
  fs.writeFileSync(目标, 图.toPNG())
  console.log(`  截图 ${名称}：${fs.statSync(目标).size} 字节`)
}

async function 主流程() {
  初始化数据库()
  确保技能目录()
  注册IPC()

  // 造一个本地模型条目，用来验证卡片按钮和编辑弹窗里的运行器块
  const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
  const 假模型 = path.join(测试数据, '界面探针模型.gguf')
  fs.writeFileSync(假模型, 'dummy')
  模型仓库.保存模型配置({
    名称: '界面探针模型',
    baseUrl: 'local://内置GGUF',
    model: '界面探针模型',
    服务商: '本地',
    模型来源: '本地',
    本地文件: 假模型,
    运行器: '内置GGUF'
  })

  const 会话 = 会话仓库.新建会话('运行器界面验证')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '验证运行器设置。' })
  const 窗口 = new BrowserWindow({
    width: 1280, height: 900, show: false, backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
      offscreen: true
    }
  })
  窗口.webContents.setFrameRate(30)
  绑定主窗口(窗口)
  await 窗口.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  await 等(1200)
  await 执行(窗口, `(() => { const b = Array.from(document.querySelectorAll('.顶栏 button')).find((x) => (x.textContent||'').includes('设置')); if (b) b.click(); return true })()`)
  await 等(900)

  const 有默认下拉 = await 执行(窗口, `(() => {
    const 区 = document.querySelector('.默认运行器选择')
    if (!区) return false
    const s = 区.querySelector('select')
    return Boolean(s && s.options.length === 3)
  })()`)
  记('当前模型页有默认运行器下拉（3 项）', 有默认下拉)
  await 截图(窗口, '01-当前模型-默认运行器.png')

  // 文件夹页：运行器根目录作为可改目录通道
  await 执行(窗口, `(() => { const 项 = Array.from(document.querySelectorAll('.设置导航 .设置导航项')).find((x) => (x.textContent||'').includes('文件夹')); if (项) 项.click(); return true })()`)
  await 等(900)
  const 运行器目录行 = await 执行(窗口, `(() => {
    const 项 = Array.from(document.querySelectorAll('.目录通道项')).find((x) => (x.querySelector('.目录通道项标题')||{}).textContent === '运行器根目录')
    if (!项) return { 有: false }
    return {
      有: true,
      路径: (项.querySelector('.目录通道路径')||{}).textContent || '',
      可改: Boolean(Array.from(项.querySelectorAll('button')).find((b) => (b.textContent||'').includes('更改'))),
      说明: (项.querySelector('.字段提示')||{}).textContent || ''
    }
  })()`)
  记('文件夹页有「运行器根目录」行', 运行器目录行.有, JSON.stringify(运行器目录行))
  记('运行器根目录默认 D:\\AI模型\\运行器', String(运行器目录行.路径).includes('AI模型') && String(运行器目录行.路径).includes('运行器'), 运行器目录行.路径)
  记('运行器根目录可更改', 运行器目录行.可改)
  await 截图(窗口, '02-文件夹-运行器根目录.png')

  // 模型仓库：旧运行器目录卡已删除，卡片新增「× 移出」
  await 执行(窗口, `(() => { const 项 = Array.from(document.querySelectorAll('.设置导航 .设置导航项')).find((x) => (x.textContent||'').includes('模型仓库')); if (项) 项.click(); return true })()`)
  await 等(900)
  const 仓库页 = await 执行(窗口, `(() => ({
    旧目录卡: Boolean(document.querySelector('.运行器目录卡')),
    卡片数: document.querySelectorAll('.模型库项').length,
    移出按钮: document.querySelectorAll('.模型库项 button').length
      ? Array.from(document.querySelectorAll('.模型库项 button')).filter((b) => (b.textContent||'').trim().startsWith('×')).length
      : 0,
    有添加按钮: Boolean(Array.from(document.querySelectorAll('button')).find((b) => (b.textContent||'').trim() === '添加本地模型'))
  }))()`)
  记('模型仓库不再有运行器目录卡', !仓库页.旧目录卡)
  记('模型卡片有「× 移出」按钮', 仓库页.移出按钮 >= 1, String(仓库页.移出按钮))
  记('模型仓库仍有「添加本地模型」入口', 仓库页.有添加按钮)
  await 执行(窗口, `(() => { const 卡 = Array.from(document.querySelectorAll('.模型库项')).find((x) => (x.textContent||'').includes('界面探针模型')); if (卡) 卡.scrollIntoView({ block: 'center' }); return true })()`)
  await 等(400)
  await 截图(窗口, '03-模型仓库-卡片按钮.png')

  const 点编辑 = await 执行(窗口, `(() => { try {
    const 卡 = Array.from(document.querySelectorAll('.模型库项')).find((x) => (x.textContent||'').includes('界面探针模型'))
    if (!卡) return 'no-card'
    const b = Array.from(卡.querySelectorAll('button')).find((x) => (x.textContent||'').trim() === '编辑')
    if (!b) return 'no-button'
    b.click()
    return 'ok'
  } catch (e) { return 'err:' + e.message } })()`)
  记('能打开本地模型编辑弹窗', 点编辑 === 'ok', 点编辑)
  await 等(700)
  const 编辑弹窗 = await 执行(窗口, `(() => { try {
    const 框 = document.querySelector('.模型编辑表单')
    if (!框) return { 有: false }
    const 选项 = Array.from(框.querySelectorAll('select')).map((x) => Array.from(x.options).map((o) => o.value))
    const 目录块 = 框.querySelector('.运行器文件目录')
    const 按钮文 = 目录块 ? Array.from(目录块.querySelectorAll('button')).map((b) => (b.textContent||'').trim()) : []
    const s = Array.from(框.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => (o.value||'') === 'llama.cpp'))
    return {
      有: Boolean(s),
      项数: s ? s.options.length : 0,
      值: s ? s.value : '',
      目录块: Boolean(目录块),
      按钮文,
      选项
    }
  } catch (e) { return { 出错: String(e) } } })()`)
  记('编辑本地模型弹窗有运行器下拉（4 项含跟随默认）', 编辑弹窗.有 && 编辑弹窗.项数 === 4, JSON.stringify(编辑弹窗))
  记('编辑弹窗显示运行器文件目录', 编辑弹窗.目录块)
  记('运行器块可打开目录 / 更换位置', 编辑弹窗.按钮文.includes('打开目录') && 编辑弹窗.按钮文.includes('更换位置'), JSON.stringify(编辑弹窗.按钮文))

  // 切换运行器 → 自动配对
  await 执行(窗口, `(() => {
    const 框 = document.querySelector('.模型编辑表单')
    if (!框) return false
    const s = Array.from(框.querySelectorAll('select')).find((x) => Array.from(x.options).some((o) => (o.value||'') === 'llama.cpp'))
    if (!s) return false
    const 设值 = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
    设值.call(s, 'llama.cpp')
    s.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  await 等(500)
  const 配对 = await 执行(窗口, `(() => {
    const 框 = document.querySelector('.模型编辑表单')
    if (!框) return { 有: false }
    const 输入 = Array.from(框.querySelectorAll('input.输入')).map((x) => x.value)
    return {
      有: true,
      含接口地址: 输入.some((v) => String(v).indexOf('http://127.0.0.1:8080') === 0),
      接口地址: 输入.find((v) => String(v).indexOf('http') === 0) || '',
      模型标识: 输入.find((v) => String(v).indexOf('界面探针模型') >= 0) || ''
    }
  })()`)
  记('选 llama.cpp 后自动补接口地址', 配对.含接口地址, String(配对.接口地址))
  记('选 llama.cpp 后自动补模型标识', String(配对.模型标识).indexOf('界面探针模型') >= 0, String(配对.模型标识))
  await 截图(窗口, '05-编辑本地模型-自动配对.png')
  await 截图(窗口, '04-编辑本地模型-运行器块.png')

  const 通过 = 断言.every(Boolean)
  console.log(`\n=== 运行器界面专项：${断言.filter(Boolean).length}/${断言.length} 通过 ===`)
  await 等(300)
  关闭数据库()
  app.exit(通过 ? 0 : 1)
}

app.whenReady().then(() =>
  主流程().catch((错误) => {
    console.log('❌ 探针异常：', 错误)
    app.exit(1)
  })
)
