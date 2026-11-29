/**
 * 聊天框回归：429 自动退避、断点保留、双击发送、输入法回车、错误卡重试、用量统计、窄窗口。
 * 运行：npx electron 脚本/聊天框回归测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '聊天框')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库, 获取数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))
const { 运行对话 } = require(path.join(根, 'dist-main', '主进程', '模型', '代理循环.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

let 模式 = 'ok'
let 请求数 = 0

function 发送SSE(res, 正文, 用量) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 正文 } }] })}\n\n`)
  if (用量) {
    res.write(
      `data: ${JSON.stringify({
        choices: [],
        usage: { prompt_tokens: 用量.输入, completion_tokens: 用量.输出, total_tokens: 用量.输入 + 用量.输出 }
      })}\n\n`
    )
  }
  res.write('data: [DONE]\n\n')
  res.end()
}

const 服务 = http.createServer((req, res) => {
  let 正文 = ''
  req.on('data', (块) => {
    正文 += 块
  })
  req.on('end', () => {
    请求数 += 1
    if (模式 === '429always' || (模式 === '429once' && 请求数 === 1)) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0.2' })
      res.end(JSON.stringify({ error: { message: 'rate limit exceeded in qa' } }))
      return
    }
    if (模式 === 'partial') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '第一段已生成。' } }] })}\n\n`)
      setTimeout(() => {
        try {
          res.destroy()
        } catch {
          // 已关闭
        }
      }, 40)
      return
    }
    发送SSE(res, 模式 === 'ok' ? '双击只应发送一次。' : '限流后重试成功。', { 输入: 12, 输出: 6 })
  })
})

function 用量记录() {
  return 获取数据库().prepare('SELECT * FROM 模型用量表 ORDER BY id DESC LIMIT 1').get()
}

function 用户消息数(会话id) {
  return 消息仓库.列出消息(会话id).filter((项) => 项.role === 'user').length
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

async function 填写并回车(窗口, 文本) {
  await 执行(
    窗口,
    `(() => {
      const 框 = document.querySelector('.输入框')
      if (!框) return false
      const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      设值.call(框, ${JSON.stringify(文本)})
      框.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`
  )
  await 等(120)
  await 执行(
    窗口,
    `(() => {
      const 框 = document.querySelector('.输入框')
      if (!框) return false
      框.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
      框.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
      return true
    })()`
  )
}

async function 主流程() {
  设置仓库.保存设置({
    baseUrl: 'http://127.0.0.1:8099/v1',
    apiKey: 'qa-key',
    model: 'qa-model',
    modelPath: '',
    modelHeaders: '',
    modelsPath: '',
    autoMemory: false,
    heartbeatEnabled: false
  })

  // 1) 429 自动重试：首包 429，第二次成功；用量记录应带真实 usage 与 retry_count
  模式 = '429once'
  请求数 = 0
  const 会话429 = 会话仓库.新建会话('429 自动重试')
  await 运行对话({ conversationId: 会话429.id, text: '请回答', attachments: [] })
  const 请求数429 = 请求数
  const 消息429 = 消息仓库.列出消息(会话429.id)
  const 记录429 = 用量记录()

  // 2) 流式中途断开：已生成正文必须落库，并附中断说明
  模式 = 'partial'
  请求数 = 0
  const 会话断点 = 会话仓库.新建会话('断点保留')
  await 运行对话({ conversationId: 会话断点.id, text: '先写一段', attachments: [] })
  const 消息断点 = 消息仓库.列出消息(会话断点.id)
  const 记录断点 = 用量记录()

  // 3) 真实窗口：双击 Enter、输入法回车、错误卡重试、用量页、窄窗口
  模式 = 'ok'
  请求数 = 0
  const 界面会话 = 会话仓库.新建会话('聊天框回归')
  const 窗口 = 创建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1600)

  const 空会话导出禁用 = await 执行(窗口, `(() => {
    const 按钮 = Array.from(document.querySelectorAll('.顶栏按钮')).find((项) => (项.textContent || '').includes('导出'))
    return Boolean(按钮 && 按钮.disabled)
  })()`)

  await 填写并回车(窗口, '双击发送测试')
  await 等(2600)
  const 双击后用户数 = 用户消息数(界面会话.id)
  const 双击后助手数 = 消息仓库.列出消息(界面会话.id).filter((项) => 项.role === 'assistant').length
  const 双击输入框已清空 = await 执行(窗口, `document.querySelector('.输入框').value === ''`)
  const 双击无错误提示 = await 执行(窗口, `document.querySelectorAll('.轻提示.错误').length === 0`)
  const 有消息导出可用 = await 执行(窗口, `(() => {
    const 按钮 = Array.from(document.querySelectorAll('.顶栏按钮')).find((项) => (项.textContent || '').includes('导出'))
    return Boolean(按钮 && !按钮.disabled)
  })()`)
  const 微信样式状态 = await 执行(窗口, `(() => {
    const 用户 = document.querySelector('.气泡用户')
    const 接收 = document.querySelector('.助手正文.微信接收气泡')
    const 发送 = document.querySelector('.发送按钮')
    const 消息区 = document.querySelector('.微信消息流')
    return {
      外壳: Boolean(document.querySelector('.微信聊天应用')),
      用户头像: Boolean(document.querySelector('.消息行用户 .用户头像')),
      助手头像: Boolean(document.querySelector('.消息行助手 .头像')),
      用户气泡色: 用户 ? getComputedStyle(用户).backgroundColor : '',
      接收气泡色: 接收 ? getComputedStyle(接收).backgroundColor : '',
      发送按钮色: 发送 ? getComputedStyle(发送).backgroundColor : '',
      消息区色: 消息区 ? getComputedStyle(消息区).backgroundColor : '',
      时间分隔: document.querySelectorAll('.微信时间分隔').length,
      时间文本: (document.querySelector('.微信时间分隔') || {}).textContent || ''
    }
  })()`)
  await 执行(窗口, `(() => {
    const 框 = document.querySelector('.输入框')
    const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    设值.call(框, '微信风格预览')
    框.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await 等(120)
  const 发送启用色 = await 执行(窗口, `getComputedStyle(document.querySelector('.发送按钮')).backgroundColor`)
  await 截图(窗口, '04-微信聊天框.png')
  await 执行(窗口, `document.documentElement.setAttribute('data-主题', '深色')`)
  await 等(300)
  const 深色样式 = await 执行(窗口, `(() => {
    const 接收 = document.querySelector('.助手正文.微信接收气泡')
    const 消息区 = document.querySelector('.微信消息流')
    return {
      接收色: 接收 ? getComputedStyle(接收).backgroundColor : '',
      消息区色: 消息区 ? getComputedStyle(消息区).backgroundColor : '',
      文字色: 接收 ? getComputedStyle(接收).color : ''
    }
  })()`)
  await 截图(窗口, '06-微信聊天框-深色.png')
  await 执行(窗口, `document.documentElement.setAttribute('data-主题', '浅色')`)
  await 等(200)

  // 输入法组合期间按 Enter 不能发送
  await 执行(窗口, `(() => {
    const 框 = document.querySelector('.输入框')
    const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    设值.call(框, '输入法组合测试')
    框.dispatchEvent(new Event('input', { bubbles: true }))
    框.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    框.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }))
  })()`)
  await 等(600)
  const 组合期间未发送 = 用户消息数(界面会话.id) === 双击后用户数
  const 组合后仍保留文本 = await 执行(窗口, `document.querySelector('.输入框').value === '输入法组合测试'`)
  await 执行(窗口, `(() => {
    const 框 = document.querySelector('.输入框')
    框.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    设值.call(框, '')
    框.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)

  // 持续 429：应出现错误卡，等几十秒太慢，Retry-After 0.2 秒会被下限兜到 0.5 秒
  模式 = '429always'
  await 执行(窗口, `(() => {
    const 框 = document.querySelector('.输入框')
    const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    设值.call(框, '这次一定限流')
    框.dispatchEvent(new Event('input', { bubbles: true }))
    框.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
  })()`)
  await 等(5000)
  const 错误卡状态 = await 执行(窗口, `(() => {
    const 卡 = document.querySelector('.聊天错误卡')
    const 重试 = 卡 && 卡.querySelector('.错误重试按钮')
    return { 存在: Boolean(卡), 标题: 卡 ? (卡.querySelector('.聊天错误标题') || {}).textContent : '', 有重试: Boolean(重试) }
  })()`)
  await 截图(窗口, '01-429错误卡.png')

  // 恢复后点重试，错误卡应消失并出现新回答
  模式 = 'ok'
  请求数 = 0
  await 执行(窗口, `(() => {
    const 重试 = document.querySelector('.聊天错误卡 .错误重试按钮')
    if (重试) 重试.click()
    return Boolean(重试)
  })()`)
  await 等(2600)
  const 重试后状态 = await 执行(窗口, `({
    错误卡: Boolean(document.querySelector('.聊天错误卡')),
    生成中按钮: Boolean(document.querySelector('.发送按钮.停止')),
    输入框: document.querySelector('.输入框') ? document.querySelector('.输入框').value : ''
  })`)
  const 重试后助手数 = 消息仓库.列出消息(界面会话.id).filter((项) => 项.role === 'assistant').length

  // 用量：从顶栏进入，打开独立弹窗，不再进设置
  await 执行(窗口, `(() => {
    const 按钮 = Array.from(document.querySelectorAll('.顶栏按钮')).find((项) => (项.textContent || '').includes('用量'))
    if (按钮) 按钮.click()
  })()`)
  await 等(1200)
  const 用量页状态 = await 执行(窗口, `({
    弹窗: Boolean(document.querySelector('.用量弹窗')),
    遮罩: Boolean(document.querySelector('.用量遮罩')),
    设置弹窗: Boolean(document.querySelector('.设置弹窗')),
    旧用量页: Boolean(document.querySelector('.用量页')),
    主数字: (document.querySelector('.用量主数字') || {}).textContent || '',
    柱图: document.querySelectorAll('.用量柱组').length,
    额度输入: document.querySelectorAll('.用量额度表单 input[type=number]').length,
    模型行: document.querySelectorAll('.用量模型行').length,
    最近行: document.querySelectorAll('.用量最近行').length
  })`)
  await 截图(窗口, '02-独立用量弹窗.png')

  // 窄窗口：不允许应用出现横向溢出
  窗口.setSize(760, 640)
  await 等(700)
  const 窄窗状态 = await 执行(窗口, `({
    宽度: document.documentElement.clientWidth,
    滚动宽: document.querySelector('.应用').scrollWidth,
    弹窗滚动宽: document.querySelector('.用量弹窗体').scrollWidth,
    弹窗可视宽: document.querySelector('.用量弹窗体').clientWidth
  })`)
  await 截图(窗口, '03-窄窗口-用量.png')

  // 关闭独立用量弹窗，检查窄窗口下的聊天区与输入条
  await 执行(窗口, `(() => {
    const 关闭 = document.querySelector('.用量弹窗 .弹窗关闭')
    if (关闭) 关闭.click()
  })()`)
  await 等(700)
  const 窄聊天状态 = await 执行(窗口, `({
    宽度: document.documentElement.clientWidth,
    应用滚动宽: document.querySelector('.应用').scrollWidth,
    消息可视宽: document.querySelector('.消息滚动').clientWidth,
    消息滚动宽: document.querySelector('.消息滚动').scrollWidth,
    输入框可见: Boolean(document.querySelector('.输入框')),
    发送键可见: Boolean(document.querySelector('.发送按钮'))
  })`)
  await 截图(窗口, '05-窄窗口-聊天框.png')

  const 断言 = [
    ['429 触发后自动重试', 请求数429 === 2 && 消息429.some((项) => 项.role === 'assistant' && 项.content.includes('重试成功')), `请求数=${请求数429}`],
    ['429 用量记录真实 usage', 记录429 && 记录429.total_tokens === 18 && 记录429.retry_count >= 1 && 记录429.status === '成功' && 记录429.estimated === 0, `记录=${JSON.stringify(记录429)}`],
    ['流式中断保留已生成正文', 消息断点.some((项) => 项.role === 'assistant' && 项.content.includes('第一段已生成') && 项.content.includes('中断')), 消息断点.map((项) => 项.content).join(' | ')],
    ['断流用量记录为失败', 记录断点 && 记录断点.status === '失败' && Boolean(记录断点.error), `记录=${JSON.stringify(记录断点)}`],
    ['空会话导出按钮禁用', 空会话导出禁用, 空会话导出禁用],
    ['双击 Enter 只发一条用户消息', 双击后用户数 === 1, 双击后用户数],
    ['双击后只生成一条回答', 双击后助手数 === 1, 双击后助手数],
    ['发送成功后输入框立即清空', 双击输入框已清空, 双击输入框已清空],
    ['双击不弹“正在生成中”错误提示', 双击无错误提示, 双击无错误提示],
    ['有消息后导出按钮可用', 有消息导出可用, 有消息导出可用],
    ['微信风格外壳与双侧头像', 微信样式状态.外壳 && 微信样式状态.用户头像 && 微信样式状态.助手头像, JSON.stringify(微信样式状态)],
    ['发送气泡为微信绿、接收气泡为白色', 微信样式状态.用户气泡色 === 'rgb(149, 236, 105)' && 微信样式状态.接收气泡色 === 'rgb(255, 255, 255)', JSON.stringify(微信样式状态)],
    ['消息间隙显示微信式居中时间', 微信样式状态.时间分隔 >= 1 && /^(\d{2}:\d{2}|昨天|.*月.*日)/.test(微信样式状态.时间文本), JSON.stringify({ 数量: 微信样式状态.时间分隔, 文本: 微信样式状态.时间文本 })],
    ['深色聊天区可读', 深色样式.接收色 === 'rgb(45, 45, 45)' && 深色样式.消息区色 === 'rgb(30, 30, 30)' && 深色样式.文字色 === 'rgb(231, 231, 231)', JSON.stringify(深色样式)],
    ['聊天区灰底与空输入禁用灰发送键', 微信样式状态.消息区色 === 'rgb(245, 245, 245)' && 微信样式状态.发送按钮色 === 'rgb(233, 233, 233)', JSON.stringify(微信样式状态)],
    ['输入内容后发送键为微信绿', 发送启用色 === 'rgb(7, 193, 96)', 发送启用色],
    ['输入法组合期间 Enter 不发送', 组合期间未发送 && 组合后仍保留文本, `未发送=${组合期间未发送} 保留=${组合后仍保留文本}`],
    ['限流失败显示对话内错误卡', 错误卡状态.存在 && 错误卡状态.标题.includes('限流') && 错误卡状态.有重试, JSON.stringify(错误卡状态)],
    ['错误卡重试后恢复且不残留', !重试后状态.错误卡 && !重试后状态.生成中按钮 && 重试后助手数 >= 2, JSON.stringify(重试后状态) + ' 助手=' + 重试后助手数],
    ['顶栏打开独立用量弹窗', 用量页状态.弹窗 && 用量页状态.遮罩 && !用量页状态.设置弹窗 && !用量页状态.旧用量页, JSON.stringify(用量页状态)],
    ['独立用量含今日数字、7天柱图与额度', 用量页状态.主数字.trim().length > 0 && 用量页状态.柱图 === 7 && 用量页状态.额度输入 === 4, JSON.stringify(用量页状态)],
    ['独立用量含按模型与最近请求', 用量页状态.模型行 >= 1 && 用量页状态.最近行 >= 1, JSON.stringify({ 模型: 用量页状态.模型行, 最近: 用量页状态.最近行 })],
    ['窄窗口无横向溢出', 窄窗状态.滚动宽 <= 窄窗状态.宽度 + 1 && 窄窗状态.弹窗滚动宽 <= 窄窗状态.弹窗可视宽 + 1, JSON.stringify(窄窗状态)],
    ['窄窗口聊天区与输入条可用', 窄聊天状态.应用滚动宽 <= 窄聊天状态.宽度 + 1 && 窄聊天状态.消息滚动宽 <= 窄聊天状态.消息可视宽 + 1 && 窄聊天状态.输入框可见 && 窄聊天状态.发送键可见, JSON.stringify(窄聊天状态)]
  ]
  for (const [名称, 通过, 细节] of 断言) console.log((通过 ? '✅ ' : '❌ ') + 名称 + ' —— ' + String(细节))
  const 通过数 = 断言.filter((项) => 项[1]).length
  console.log('\n=== 聊天框回归：' + 通过数 + '/' + 断言.length + ' 通过 ===')
  if (通过数 !== 断言.length) process.exitCode = 1
  console.log('截图与测试数据：' + 测试数据)
}

app.whenReady().then(async () => {
  try {
    初始化数据库()
    注册IPC()
    await new Promise((解决) => 服务.listen(8099, '127.0.0.1', 解决))
    await 主流程()
    await new Promise((解决) => 服务.close(解决))
    关闭数据库()
    app.quit()
  } catch (错误) {
    console.error(错误)
    process.exitCode = 1
    app.quit()
  }
})
