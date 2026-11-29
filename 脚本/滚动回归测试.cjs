/**
 * 滚动回归：真实启动小M渲染窗口，写入 36 组长消息，验证首屏贴底、向上翻阅不回弹、到底无残缝。
 * 运行：npx electron 脚本/滚动回归测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '滚动')
fs.rmSync(测试数据, { recursive: true, force: true })
app.setPath('userData', 测试数据)

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口, 广播 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const { 确保技能目录 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))

function 等(毫秒) {
  return new Promise((解决) => setTimeout(解决, 毫秒))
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

function 长回答(序号) {
  return [
    `## 第 ${序号} 组回答`,
    '',
    '这是用于检验消息滚动条的长内容。下面包含标题、列表、代码块、表格和连续段落，尽量覆盖真实回答里的常见结构。',
    '',
    '- 第一项：滚动容器需要同时容纳虚拟列表和流式输出。',
    '- 第二项：用户向上翻阅历史时，不能被新内容强行拉回底部。',
    '- 第三项：切换会话后，滚动位置要能稳定落到最新一条消息。',
    '',
    '```ts',
    `const 序号 = ${序号}`,
    'const 结果 = Array.from({ length: 12 }, (_, 索引) => 索引 * 2)',
    "console.log('滚动测试', 序号, 结果.join(','))",
    '```',
    '',
    '| 场景 | 期望 | 备注 |',
    '| --- | --- | --- |',
    '| 首次进入 | 停在最新消息 | 不闪回顶部 |',
    '| 流式追答 | 在底部时跟随 | 离开底部后停止跟随 |',
    '| 手动回底 | 立即贴底 | 不出现回弹 |',
    '',
    '滚动行为是否稳定，取决于内容高度测量、底部判定阈值和滚动容器的归属。只要其中一项在渲染过程中反复变化，就会出现滚动条跳动、位置回弹或者用户明明已经向上翻阅却被拽回底部的现象。',
    '',
    '这一段继续补充细节，让单条消息足够长，从而更接近真实使用中一份分析报告的长度。'.repeat(8),
    '',
    `结尾标记：第 ${序号} 组到此结束。`
  ].join('\n')
}

async function 主流程() {
  const 窗口 = 创建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1500)

  const 会话 = 会话仓库.列出会话()[0] || 会话仓库.新建会话('滚动复现')
  for (let i = 1; i <= 36; i += 1) {
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'user',
      content: `第 ${i} 组问题：请给出一份较长的滚动测试回答。`
    })
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'assistant',
      content: 长回答(i)
    })
  }

  窗口.reload()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(4500)
  if (!窗口.webContents.debugger.isAttached()) 窗口.webContents.debugger.attach('1.3')

  const 测量 = async () =>
    窗口.webContents.executeJavaScript(`
      (() => {
        const 候选 = Array.from(document.querySelectorAll('div'))
          .filter((项) => 项.scrollHeight > 项.clientHeight + 120)
          .map((项) => ({
            cls: 项.className,
            top: 项.scrollTop,
            height: 项.scrollHeight,
            view: 项.clientHeight,
            bottom: 项.scrollHeight - 项.clientHeight - 项.scrollTop,
            overflow: getComputedStyle(项).overflowY
          }))
          .sort((甲, 乙) => 乙.height - 甲.height)
        return 候选.slice(0, 6)
      })()
    `)

  const 滚到 = async (顶部) =>
    窗口.webContents.executeJavaScript(`
      (() => {
        const 目标 = Array.from(document.querySelectorAll('div'))
          .filter((项) => 项.scrollHeight > 项.clientHeight + 120)
          .sort((甲, 乙) => 乙.scrollHeight - 甲.scrollHeight)[0]
        if (目标) 目标.scrollTop = ${顶部 ? '0' : '目标.scrollHeight'}
        return Boolean(目标)
      })()
    `)

  const 滚动中心 = async () =>
    窗口.webContents.executeJavaScript(`
      (() => {
        const 目标 = Array.from(document.querySelectorAll('div'))
          .filter((项) => 项.scrollHeight > 项.clientHeight + 120)
          .sort((甲, 乙) => 乙.scrollHeight - 甲.scrollHeight)[0]
        if (!目标) return null
        const 矩形 = 目标.getBoundingClientRect()
        return { x: Math.round(矩形.left + 矩形.width / 2), y: Math.round(矩形.top + 矩形.height / 2) }
      })()
    `)

  const 滚轮 = async (方向, 次数) => {
    const 坐标 = await 滚动中心()
    if (!坐标) return false
    窗口.focus()
    窗口.webContents.focus()
    for (let i = 0; i < 次数; i += 1) {
      await 窗口.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: 坐标.x,
        y: 坐标.y,
        deltaX: 0,
        deltaY: 方向 * 800
      })
      await 等(32)
    }
    return true
  }

  const 回到底部按钮 = async () =>
    窗口.webContents.executeJavaScript(`Boolean(document.querySelector('.回到底部'))`)

  const 点回到底部 = async () =>
    窗口.webContents.executeJavaScript(`
      (() => {
        const 按钮 = document.querySelector('.回到底部')
        if (按钮) 按钮.click()
        return Boolean(按钮)
      })()
    `)

  const 初始 = await 测量()
  await 滚到(true)
  await 等(1200)
  const 顶部 = await 测量()
  const 有回底按钮 = await 回到底部按钮()
  await 点回到底部()
  await 等(700)
  const 按钮回底 = await 测量()

  await 滚轮(-1, 45)
  await 等(1200)
  const 滚轮顶部 = await 测量()
  await 滚轮(1, 55)
  await 等(1800)
  const 滚轮底部 = await 测量()
  await 等(2200)
  const 滚轮底部再等 = await 测量()

  await 滚到(false)
  await 等(1800)
  const 底部 = await 测量()
  await 等(2200)
  const 底部再等 = await 测量()

  const 流式id = 'scroll-stream-' + Date.now()
  广播('聊天:事件', { type: '开始', conversationId: 会话.id, messageId: 流式id })
  广播('聊天:事件', {
    type: '用量',
    conversationId: 会话.id,
    messageId: 流式id,
    本轮: { 模型: '测试模型', 输入tokens: 1234, 输出tokens: 5678, 总tokens: 6912, 估算: true }
  })
  await 等(350)
  const 实时用量 = await 窗口.webContents.executeJavaScript(`document.querySelector('.实时用量标签')?.textContent || ''`)
  for (let i = 0; i < 18; i += 1) {
    广播('聊天:事件', {
      type: '增量',
      conversationId: 会话.id,
      messageId: 流式id,
      text: `流式第 ${i + 1} 段：${'向上翻阅时不应被拉回底部。'.repeat(20)}`
    })
    await 等(80)
  }
  await 滚到(true)
  for (let i = 18; i < 36; i += 1) {
    广播('聊天:事件', {
      type: '增量',
      conversationId: 会话.id,
      messageId: 流式id,
      text: `流式第 ${i + 1} 段：${'向上翻阅时不应被拉回底部。'.repeat(20)}`
    })
    await 等(80)
  }
  await 等(1200)
  const 流式中 = await 测量()

  const 截图 = path.join(测试数据, '滚动截图.png')
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(截图, 图.toPNG())

  const 主滚动 = (列表) => (列表[0] ? 列表[0].top : -1)
  const 主底距 = (列表) => (列表[0] ? 列表[0].bottom : -1)
  const 断言 = []
  function 记(名称, 条件, 细节) {
    断言.push({ 名称, 通过: Boolean(条件), 细节 })
    console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
  }
  记('首屏停在最新消息底部', 主底距(初始) === 0, `距底 ${主底距(初始)}px`)
  记('向上翻阅后停在顶部，不被拉回', 主滚动(顶部) === 0, `scrollTop ${主滚动(顶部)}`)
  记('离开底部时显示「回到底部」按钮', 有回底按钮, `按钮存在 ${有回底按钮}`)
  记('点击「回到底部」后贴底', 主底距(按钮回底) === 0, `距底 ${主底距(按钮回底)}px`)
  记('滚轮向上能停在顶部', 主滚动(滚轮顶部) === 0, `scrollTop ${主滚动(滚轮顶部)}`)
  记('空闲状态滚轮向下能真正到底', 主底距(滚轮底部) === 0, `距底 ${主底距(滚轮底部)}px`)
  记('滚轮到底后空闲 2.2 秒不回弹', 主底距(滚轮底部再等) === 0, `距底 ${主底距(滚轮底部再等)}px`)
  记('手动回到底部后贴底', 主底距(底部) === 0, `距底 ${主底距(底部)}px`)
  记('贴底后等待 2.2 秒不回弹', 主底距(底部再等) === 0, `距底 ${主底距(底部再等)}px`)
  记('流式输出时向上翻阅不被拉回底部', 主滚动(流式中) === 0, `scrollTop ${主滚动(流式中)}`)
  记('聊天顶栏实时显示本轮用量', 实时用量.includes('↑1234') && 实时用量.includes('↓5678') && 实时用量.includes('6912'), 实时用量 || '未显示')

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 滚动回归：${通过}/${断言.length} 通过 ===`)
  if (通过 !== 断言.length) process.exitCode = 1
}

app.whenReady().then(async () => {
  try {
    初始化数据库()
    确保技能目录()
    注册IPC()
    主流程().then(() => {
      关闭数据库()
      app.quit()
    })
  } catch (错误) {
    console.error(错误)
    app.quit()
  }
})

app.on('window-all-closed', () => {})
