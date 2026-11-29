/**
 * 回答段界面回归：连续工具步骤合并、完成标记、执行过程折叠、生成中缓冲动画。
 * 运行：npx electron 脚本/回答模式测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '回答模式')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口, 广播 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const { 确保技能目录 } = require(path.join(根, 'dist-main', '主进程', '技能', '技能库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言 = []

function 记(名称, 条件, 细节) {
  断言.push({ 名称, 通过: Boolean(条件), 细节 })
  console.log(`${条件 ? '✅' : '❌'} ${名称} —— ${细节}`)
}

function 创建会话() {
  const 已有 = 会话仓库.列出会话()
  const 会话 = 已有[0] || 会话仓库.新建会话('回答模式测试')
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'user',
    content: '检查发布目录，把每一步的结果告诉我。'
  })

  for (let i = 1; i <= 4; i += 1) {
    const 调用id = `call_q_${i}`
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'assistant',
      content: i === 1 ? '我先逐层检查发布目录。' : '',
      toolCalls: [
        {
          id: 调用id,
          name: 'list_directory',
          arguments: JSON.stringify({ path: `D:\\发布包\\第${i}层` })
        }
      ]
    })
    消息仓库.追加消息({
      conversationId: 会话.id,
      role: 'tool',
      content: `✅ 第 ${i} 层检查完成，共 12 个文件。`,
      toolCallId: 调用id,
      toolName: 'list_directory'
    })
  }

  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    content: ['## 检查完成', '', '发布目录结构正常，关键文件都在。', '', '没有发现缺失或异常文件。'].join('\n')
  })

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
  return 窗口.webContents.executeJavaScript(代码)
}

async function 主流程() {
  const 会话 = 创建会话()
  const 窗口 = 创建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1200)

  const 初始 = await 执行(
    窗口,
    `(() => {
      const 状态 = Array.from(document.querySelectorAll('.回答组状态')).map((项) => 项.textContent.trim())
      return {
        回答段数: document.querySelectorAll('.回答组').length,
        助手头像数: document.querySelectorAll('.消息行助手 .头像').length,
        独立工具行数: document.querySelectorAll('.消息行工具').length,
        完成标记数: document.querySelectorAll('.回答组状态.已完成').length,
        状态,
        过程开关: document.querySelector('.执行过程开关')?.textContent.trim() || '',
        已展开步骤: document.querySelectorAll('.工具步骤').length,
        文本段数: document.querySelectorAll('.回答文本段').length,
        正文数: document.querySelectorAll('.助手正文.微信接收气泡').length
      }
    })()`
  )

  await 截图(窗口, '01-默认折叠-已完成.png')

  await 执行(窗口, `document.querySelector('.执行过程开关')?.click()`)
  await 等(240)
  const 展开 = await 执行(
    窗口,
    `(() => ({
      开关: document.querySelector('.执行过程开关')?.textContent.trim() || '',
      步骤数: document.querySelectorAll('.工具步骤').length,
      过程说明数: document.querySelectorAll('.执行过程说明').length,
      步骤状态: Array.from(document.querySelectorAll('.步骤状态')).map((项) => 项.textContent.trim())
    }))()`
  )
  await 截图(窗口, '02-执行过程展开.png')

  await 执行(窗口, `document.querySelector('.步骤结果按钮')?.click()`)
  await 等(180)
  const 结果 = await 执行(
    窗口,
    `(() => ({
      结果块数: document.querySelectorAll('.工具步骤项 .工具结果').length,
      结果文本: document.querySelector('.工具步骤项 .工具结果')?.textContent.trim().slice(0, 40) || ''
    }))()`
  )
  await 截图(窗口, '03-单步结果展开.png')

  记('同一轮回答只保留一个助手头像', 初始.回答段数 === 1 && 初始.助手头像数 === 1, `回答段 ${初始.回答段数}，头像 ${初始.助手头像数}`)
  记('工具结果不再各自占一行头像', 初始.独立工具行数 === 0, `独立工具行 ${初始.独立工具行数}`)
  记('完成段标记为「已完成」', 初始.完成标记数 === 1 && 初始.状态.some((项) => 项.includes('已完成')), JSON.stringify(初始.状态))
  记('已完成步骤默认折叠', 初始.已展开步骤 === 0 && 初始.过程开关.includes('执行过程 4 步'), 初始.过程开关)
  记('正文只保留一个主回答气泡（豆包式）', 初始.文本段数 === 1 && 初始.正文数 === 1, `文本段 ${初始.文本段数}，正文 ${初始.正文数}`)
  记('工具调用前的说明收进执行过程', 展开.过程说明数 === 1, `过程说明 ${展开.过程说明数}`)

  记('点开执行过程后显示 4 步', 展开.步骤数 === 4, `步骤 ${展开.步骤数}`)
  记('每一步都有完成状态', 展开.步骤状态.length === 4 && 展开.步骤状态.every((项) => 项.includes('已完成')), JSON.stringify(展开.步骤状态))
  记('单步结果可展开', 结果.结果块数 === 1 && 结果.结果文本.includes('第 1 层检查完成'), 结果.结果文本)

  // 窄窗口
  窗口.setSize(760, 640)
  await 等(500)
  const 窄窗口 = await 执行(
    窗口,
    `(() => ({
      横向溢出: document.documentElement.scrollWidth > window.innerWidth + 1,
      步骤可见: document.querySelectorAll('.工具步骤').length,
      状态可见: document.querySelector('.回答组状态')?.textContent.trim() || ''
    }))()`
  )
  await 截图(窗口, '04-窄窗口.png')
  记('窄窗口无横向溢出且状态可见', !窄窗口.横向溢出 && 窄窗口.步骤可见 === 4, JSON.stringify(窄窗口))

  // 深色
  await 执行(窗口, `document.documentElement.dataset.主题 = '深色'`)
  await 等(300)
  await 截图(窗口, '05-深色.png')
  const 深色 = await 执行(
    窗口,
    `(() => ({
      主题: document.documentElement.dataset.主题,
      状态色: getComputedStyle(document.querySelector('.回答组状态.已完成')).color,
      背景: getComputedStyle(document.querySelector('.工具步骤 .工具名')).backgroundColor
    }))()`
  )
  记('深色主题下回答段可读', 深色.主题 === '深色' && 深色.状态色 !== 'rgb(0, 0, 0)' && 深色.背景 !== 'rgba(0, 0, 0, 0)', JSON.stringify(深色))
  窗口.setSize(1280, 860)
  await 执行(窗口, `document.documentElement.dataset.主题 = '浅色'`)
  await 等(300)

  // 追加一条新提问后重新加载，再模拟真实流式工具执行。
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '再核对一次最新结果。' })
  窗口.reload()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(800)

  const 流式id = `answer-live-${Date.now()}`
  广播('聊天:事件', { type: '开始', conversationId: 会话.id, messageId: 流式id })
  await 等(240)
  const 等待中 = await 执行(
    窗口,
    `(() => {
      const 状态 = document.querySelector('.回答组状态.进行中')
      const 缓冲 = document.querySelector('.回答等待 .回答缓冲, .回答组状态 .回答缓冲')
      const 点 = 缓冲 ? Array.from(缓冲.querySelectorAll('i')) : []
      return {
        进行中: Boolean(状态),
        文本: 状态?.textContent.trim() || '',
        点动画: 点[0] ? getComputedStyle(点[0]).animationName : '',
        占位: Boolean(document.querySelector('.回答等待')),
        速度: document.querySelector('.回复速度标签')?.textContent.trim() || ''
      }
    })()`
  )
  await 截图(窗口, '06-正在回答占位.png')

  广播('聊天:事件', {
    type: '工具开始',
    conversationId: 会话.id,
    callId: 'live_tool_1',
    tool: 'read_file',
    args: JSON.stringify({ path: 'D:\\发布包\\说明.txt' })
  })
  await 等(260)
  const 工具中 = await 执行(
    窗口,
    `(() => {
      const 开关们 = Array.from(document.querySelectorAll('.执行过程开关'))
      return {
        状态: document.querySelector('.回答组状态.进行中')?.textContent.trim() || '',
        步骤数: document.querySelectorAll('.工具步骤').length,
        运行中: document.querySelectorAll('.步骤标记.运行中').length,
        步骤文字: document.querySelector('.步骤状态')?.textContent.trim() || '',
        自动展开: 开关们[开关们.length - 1]?.getAttribute('aria-expanded') || ''
      }
    })()`
  )
  await 截图(窗口, '07-正在执行工具.png')

  广播('聊天:事件', {
    type: '工具结束',
    conversationId: 会话.id,
    callId: 'live_tool_1',
    tool: 'read_file',
    ok: true,
    result: '✅ 文件内容读取完成'
  })
  广播('聊天:事件', {
    type: '增量',
    conversationId: 会话.id,
    messageId: 流式id,
    text: '最新结果已经核对完成。'
  })
  await 等(300)
  const 流式中 = await 执行(
    窗口,
    `(() => ({
      状态: document.querySelector('.回答组状态.进行中')?.textContent.trim() || '',
      步骤文字: document.querySelector('.步骤状态')?.textContent.trim() || '',
      光标: Boolean(document.querySelector('.回答文本段 .光标')),
      文本: document.querySelector('.回答文本段:last-child')?.textContent.trim() || '',
      速度: document.querySelector('.回复速度标签')?.textContent.trim() || ''
    }))()`
  )
  await 截图(窗口, '08-流式回答中.png')

  记('开始生成时显示「正在回答」', 等待中.进行中 && 等待中.文本.includes('正在回答'), 等待中.文本)
  记('等待首字时速度标签提示等待', 等待中.速度.includes('等待首字'), 等待中.速度 || '无标签')
  记('生成中有三点缓冲动画', 等待中.点动画.includes('回答点'), 等待中.点动画 || '无动画')
  记('还没有正文时显示缓冲占位', 等待中.占位, `占位 ${等待中.占位}`)
  记('工具运行中自动展开并标记执行中', 工具中.步骤数 === 1 && 工具中.运行中 === 1 && 工具中.步骤文字.includes('正在执行') && 工具中.自动展开 === 'true', JSON.stringify(工具中))
  记('工具结束后标记已完成且继续回答', 流式中.步骤文字.includes('已完成') && 流式中.状态.includes('正在回答') && 流式中.光标, JSON.stringify(流式中))
  记('首字到达后速度标签显示首字延迟与耗时', 流式中.速度.includes('首字') && 流式中.速度.includes('首字 '), 流式中.速度 || '无标签')

  // 落一条真实回答并结束本轮，确认状态从「正在回答」切回「已完成」。
  消息仓库.追加消息({ conversationId: 会话.id, role: 'assistant', content: 流式中.文本 || '最新结果已经核对完成。' })
  广播('聊天:事件', { type: '完成', conversationId: 会话.id, messageId: 流式id, content: 流式中.文本 })
  await 等(700)
  const 结束后 = await 执行(
    窗口,
    `(() => ({
      进行中: document.querySelectorAll('.回答组状态.进行中').length,
      完成: Array.from(document.querySelectorAll('.回答组状态.已完成')).map((项) => 项.textContent.trim()),
      缓冲: document.querySelectorAll('.回答缓冲').length,
      速度: document.querySelector('.回复速度标签')?.textContent.trim() || '',
      速度状态: document.querySelector('.回复速度标签')?.className || ''
    }))()`
  )
  await 截图(窗口, '09-回答完成.png')
  记('本轮结束后切回「已完成」且缓冲停止', 结束后.进行中 === 0 && 结束后.完成.length >= 1 && 结束后.缓冲 === 0, JSON.stringify(结束后))
  记('结束后速度标签保留本轮用时', 结束后.速度.includes('用时') && 结束后.速度状态.includes('已完成'), `${结束后.速度} / ${结束后.速度状态}`)

  const 通过 = 断言.filter((项) => 项.通过).length
  console.log(`\n=== 回答模式：${通过}/${断言.length} 通过 ===`)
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
