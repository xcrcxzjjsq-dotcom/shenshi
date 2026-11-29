/**
 * 第21轮本地模型专项：模型页两卡、独立本地模型页、qwen 登记、删除清理与窄窗口。
 * 运行：npx electron 脚本/本地模型页视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '本地模型第21轮')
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
const 模型配置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 本地管理器 = require(path.join(根, 'dist-main', '主进程', '本地模型', '管理器.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言 = []
const 假模型目录 = path.join(测试数据, '假模型')
const 假模型文件 = path.join(假模型目录, '测试删除模型.gguf')

function 记(名称, 条件, 细节) {
  断言.push({ 名称, 通过: Boolean(条件), 细节 })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 建会话() {
  const 会话 = 会话仓库.新建会话('本地模型页')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '检查本地模型页。' })
  消息仓库.追加消息({ conversationId: 会话.id, role: 'assistant', content: '打开设置查看。' })
  return 会话
}

function 建窗口(宽 = 1280, 高 = 860) {
  const 窗口 = new BrowserWindow({
    width: 宽,
    height: 高,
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
  let 图 = await 窗口.webContents.capturePage()
  if (图.isEmpty()) {
    await 等(400)
    图 = await 窗口.webContents.capturePage()
  }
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
      const 内容 = document.querySelector('.设置滚动') || document.querySelector('.设置内容')
      return {
        页面: document.querySelector('.设置页标题')?.textContent.trim() || '',
        卡片数: 卡片.length,
        标题,
        横向溢出: Boolean(内容 && 内容.scrollWidth > 内容.clientWidth + 1),
        本地候选弹窗: Boolean(document.querySelector('.本地添加弹窗')) || Boolean(document.querySelector('.弹窗体 .本地候选列表')),
        旧本地卡: Boolean(document.querySelector('.本地接入卡')) || Boolean(document.querySelector('.本地性能卡')),
        模型库条目: document.querySelectorAll('.模型库项').length,
        本地模型条目: document.querySelectorAll('.本地模型项').length,
        本地状态: document.querySelector('.本地模型页 .本地接入指标卡 strong')?.textContent.trim() || '',
        运行时指标: document.querySelectorAll('.本地运行时指标 .本地接入指标卡').length,
        性能字段: document.querySelectorAll('.本地性能栅格 .字段').length,
        待登记: document.querySelectorAll('.本地待登记项').length
      }
    })()`
  )
}

async function 主流程() {
  fs.mkdirSync(假模型目录, { recursive: true })
  fs.writeFileSync(假模型文件, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(4096)]))

  初始化数据库()
  确保技能目录()
  注册IPC()
  建会话()
  设置仓库.保存设置({ 本地模型目录: path.join(根, '本地模型') })

  模型配置仓库.保存模型配置({
    名称: '测试删除模型',
    服务商: '内置 GGUF',
    baseUrl: 'local://内置GGUF',
    model: '测试删除模型',
    模型来源: '本地',
    本地目录: '假模型',
    本地文件: 假模型文件,
    用途: '仅用于验证删除会清理文件',
    参与聚合: false
  })
  await 本地管理器.同步仓库模型()

  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1200)
  await 执行(
    窗口,
    `(() => {
      const 按钮 = Array.from(document.querySelectorAll('.顶栏 button')).find((项) => (项.textContent || '').includes('设置'))
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
  await 等(700)

  const 导航 = await 执行(
    窗口,
    `(() => Array.from(document.querySelectorAll('.设置导航项')).map((项) => (项.textContent || '').trim()))()`
  )
  记('设置导航存在本地模型独立项', 导航.some((项) => 项.endsWith('本地模型')), JSON.stringify(导航))

  await 点导航(窗口, '模型')
  await 等(800)
  await 执行(窗口, `document.querySelector('.设置滚动').scrollTop = 0`)
  await 等(150)
  const 模型页 = await 采集(窗口)
  await 截图(窗口, '01-模型页两卡.png')
  await 执行(
    窗口,
    `(() => {
      const 滚动 = document.querySelector('.设置滚动')
      const 卡 = Array.from(document.querySelectorAll('.设置卡片')).find((项) => (项.querySelector('.卡片标题')?.textContent || '').includes('模型库'))
      if (!滚动 || !卡) return false
      滚动.scrollTop += 卡.getBoundingClientRect().top - 滚动.getBoundingClientRect().top - 30
      return true
    })()`
  )
  await 等(300)
  await 截图(窗口, '01b-模型库列表.png')
  记('模型页只有当前使用模型与模型库两张卡', 模型页.卡片数 === 2 && 模型页.标题.join('|') === '当前使用模型|模型库', JSON.stringify(模型页))
  记('模型页没有旧本地接入与性能卡', !模型页.旧本地卡, JSON.stringify({ 旧本地卡: 模型页.旧本地卡 }))
  记('模型库包含 qwen3.5 9b 与删除测试条目', 模型页.模型库条目 >= 2, JSON.stringify({ 模型库条目: 模型页.模型库条目 }))
  记('模型页无横向溢出', !模型页.横向溢出, `横向溢出=${模型页.横向溢出}`)

  await 点导航(窗口, '本地模型')
  await 等(1000)
  await 执行(窗口, `document.querySelector('.设置滚动').scrollTop = 0`)
  await 等(150)
  const 本地页 = await 采集(窗口)
  await 截图(窗口, '02-本地模型页.png')
  await 执行(
    窗口,
    `(() => {
      const 滚动 = document.querySelector('.设置滚动')
      const 卡 = Array.from(document.querySelectorAll('.设置卡片')).find((项) => (项.querySelector('.卡片标题')?.textContent || '').includes('模型仓库'))
      if (!滚动 || !卡) return false
      滚动.scrollTop += 卡.getBoundingClientRect().top - 滚动.getBoundingClientRect().top - 30
      return true
    })()`
  )
  await 等(300)
  await 截图(窗口, '02b-模型仓库列表.png')
  记('本地模型页为运行时、模型仓库、运行时性能三张卡', 本地页.卡片数 === 3 && 本地页.标题.join('|') === '内置 GGUF 运行时|模型仓库|运行时性能', JSON.stringify(本地页))
  记('本地页显示 4 个运行时指标', 本地页.运行时指标 === 4, JSON.stringify({ 指标: 本地页.运行时指标 }))
  记('本地页显示 qwen 与删除测试条目', 本地页.本地模型条目 >= 2, JSON.stringify({ 本地模型条目: 本地页.本地模型条目 }))
  记('本地页无旧 Ollama 候选弹窗', !本地页.本地候选弹窗, JSON.stringify({ 本地候选弹窗: 本地页.本地候选弹窗 }))
  记('本地页无横向溢出', !本地页.横向溢出, `横向溢出=${本地页.横向溢出}`)

  await 执行(
    窗口,
    `(() => {
      const 滚动 = document.querySelector('.设置滚动')
      const 性能卡 = Array.from(document.querySelectorAll('.设置卡片')).find((卡) => (卡.querySelector('.卡片标题')?.textContent || '').includes('运行时性能'))
      if (!滚动 || !性能卡) return false
      滚动.scrollTop += 性能卡.getBoundingClientRect().top - 滚动.getBoundingClientRect().top - 30
      return true
    })()`
  )
  await 等(300)
  await 截图(窗口, '03-本地性能参数.png')

  const 删除前存在 = fs.existsSync(假模型文件)
  const 删除前条目 = await 执行(窗口, `document.querySelectorAll('.本地模型项').length`)
  const 点击删除 = await 执行(
    窗口,
    `(() => {
      window.confirm = () => true
      const 项 = Array.from(document.querySelectorAll('.本地模型项')).find((卡) => (卡.textContent || '').includes('测试删除模型'))
      if (!项) return false
      const 按钮 = Array.from(项.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '删除')
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
  await 等(1800)
  const 删除后存在 = fs.existsSync(假模型文件)
  const 删除后条目 = await 执行(窗口, `document.querySelectorAll('.本地模型项').length`)
  记('本地模型删除入口可点击', 点击删除 && 删除前存在, JSON.stringify({ 点击删除, 删除前存在 }))
  记('删除本地条目同时清除 GGUF 文件与模型库配置', !删除后存在 && 删除后条目 === 删除前条目 - 1, JSON.stringify({ 删除前条目, 删除后存在, 删除后条目 }))

  await 点导航(窗口, '模型')
  await 等(700)
  await 执行(窗口, `document.querySelector('.设置滚动').scrollTop = 0`)
  const 删除后模型库 = await 执行(窗口, `document.querySelectorAll('.模型库项').length`)
  记('模型库同步移除已删除本地条目', 删除后模型库 === 模型页.模型库条目 - 1, JSON.stringify({ 删除前: 模型页.模型库条目, 删除后模型库 }))

  await 点导航(窗口, '本地模型')
  await 等(700)
  await 执行(窗口, `document.querySelector('.设置滚动').scrollTop = 0`)
  await 等(150)
  const 点击加载 = await 执行(
    窗口,
    `(() => {
      const 项 = Array.from(document.querySelectorAll('.本地模型项')).find((卡) => (卡.textContent || '').includes('qwen3.5-9b-Q4_K_M'))
      if (!项) return false
      const 按钮 = Array.from(项.querySelectorAll('button')).find((b) => (b.textContent || '').includes('加载并切换'))
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
  let 已加载 = false
  for (let i = 0; i < 90; i += 1) {
    await 等(1000)
    已加载 = await 执行(
      窗口,
      `Boolean(Array.from(document.querySelectorAll('.本地模型项.已加载')).find((卡) => (卡.textContent || '').includes('qwen3.5-9b-Q4_K_M')))`
    )
    if (已加载) break
  }
  await 截图(窗口, '02c-qwen已加载.png')
  await 等(500)
  const 加载后未保存 = await 执行(窗口, `Boolean(document.querySelector('.设置保存状态.未保存'))`)
  记('本地页加载按钮真实装载 qwen3.5 9b', 点击加载 && 已加载, JSON.stringify({ 点击加载, 已加载 }))
  记('加载后设置状态与后台一致，不误报未保存', !加载后未保存, JSON.stringify({ 加载后未保存 }))

  if (已加载) {
    const 点击卸载 = await 执行(
      窗口,
      `(() => {
        const 项 = Array.from(document.querySelectorAll('.本地模型项')).find((卡) => (卡.textContent || '').includes('qwen3.5-9b-Q4_K_M'))
        if (!项) return false
        const 按钮 = Array.from(项.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '卸载')
        if (!按钮) return false
        按钮.click()
        return true
      })()`
    )
    let 已卸载 = false
    for (let i = 0; i < 20; i += 1) {
      await 等(500)
      已卸载 = await 执行(
        窗口,
        `!Array.from(document.querySelectorAll('.本地模型项.已加载')).find((卡) => (卡.textContent || '').includes('qwen3.5-9b-Q4_K_M'))`
      )
      if (已卸载) break
    }
    记('本地页卸载按钮真实释放 qwen3.5 9b', 点击卸载 && 已卸载, JSON.stringify({ 点击卸载, 已卸载 }))
  }


  窗口.setSize(960, 720)
  await 等(600)
  await 点导航(窗口, '本地模型')
  await 等(500)
  const 窄窗 = await 采集(窗口)
  await 截图(窗口, '04-窄窗口本地页.png')
  记('窄窗口本地页无横向溢出', !窄窗.横向溢出, `横向溢出=${窄窗.横向溢出}`)

  窗口.setSize(1280, 860)
  await 等(500)
  await 执行(
    窗口,
    `(() => {
      const 按钮 = Array.from(document.querySelectorAll('.设置导航项')).find((项) => (项.textContent || '').includes('外观'))
      按钮?.click()
      return Boolean(按钮)
    })()`
  )
  await 等(500)
  await 执行(
    窗口,
    `(() => {
      const 深色 = Array.from(document.querySelectorAll('.主题卡')).find((项) => (项.textContent || '').includes('深色'))
      if (!深色) return false
      深色.click()
      return true
    })()`
  )
  await 等(300)
  await 执行(
    窗口,
    `(() => {
      const 保存 = Array.from(document.querySelectorAll('.设置底 button, .设置底 .主按钮')).find((项) => (项.textContent || '').includes('保存设置'))
      if (!保存) return false
      保存.click()
      return true
    })()`
  )
  await 等(900)
  await 点导航(窗口, '本地模型')
  await 等(600)
  await 截图(窗口, '05-深色本地页.png')

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n结果：${通过}/${断言.length}`)
  fs.writeFileSync(path.join(测试数据, '结果.json'), JSON.stringify({ 通过, 总数: 断言.length, 断言 }, null, 2))
  关闭数据库()
  await 等(200)
  app.quit()
  process.exitCode = 通过 === 断言.length ? 0 : 1
}

app.whenReady().then(() => {
  主流程().catch((错误) => {
    console.error('❌ 验证崩溃：', 错误)
    process.exitCode = 1
    app.quit()
  })
})
