// 模型库 / 聚合网关 / 用量页真实窗口交互验证。
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '模型库')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 结果 = []
function 记(名称, 通过, 细节) {
  结果.push({ 名称, 通过: Boolean(通过), 细节 })
  console.log(`${通过 ? '✅' : '❌'} ${名称} —— ${细节}`)
}
async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(测试数据, 名称), 图.toPNG())
}
async function 执行(窗口, 代码) {
  return 窗口.webContents.executeJavaScript(代码)
}
async function 点(窗口, 选择器, 文字) {
  return 执行(窗口, `(() => {
    const 列表 = Array.from(document.querySelectorAll(${JSON.stringify(选择器)}))
    const 按钮 = 列表.find((项) => (项.textContent || '').includes(${JSON.stringify(文字)}))
    if (!按钮) return false
    按钮.click()
    return true
  })()`)
}
async function 有(窗口, 选择器) {
  return 执行(窗口, `Boolean(document.querySelector(${JSON.stringify(选择器)}))`)
}

function 监听(服务) {
  return new Promise((解决, 拒绝) => {
    服务.once('error', 拒绝)
    服务.listen(0, '127.0.0.1', () => 解决(服务.address().port))
  })
}

async function 空闲端口() {
  const 服务 = http.createServer()
  const 端口 = await 监听(服务)
  await new Promise((解决) => 服务.close(解决))
  return 端口
}

async function 主流程() {
  const 上游 = http.createServer((请求, 响应) => {
    let 原文 = ''
    请求.on('data', (块) => { 原文 += 块.toString('utf8') })
    请求.on('end', () => {
      响应.writeHead(200, { 'Content-Type': 'application/json' })
      响应.end(JSON.stringify({
        id: 'ui-mock',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: '联通测试通过' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 6, total_tokens: 10 }
      }))
    })
  })
  const 上游端口 = await 监听(上游)

  const 数据库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
  数据库.初始化数据库()
  const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
  const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
  const 网关 = require(path.join(根, 'dist-main', '主进程', '模型', '聚合网关.js'))
  const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
  const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
  const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))

  const 网关端口 = await 空闲端口()
  const 令牌 = 'xm-ui-test-' + Date.now()
  设置仓库.保存设置({
    聚合网关启用: true,
    聚合网关端口: 网关端口,
    聚合网关访问令牌: 令牌,
    聚合每分钟请求上限: 0,
    聚合每分钟token上限: 0,
    聚合并发上限: 2,
    操作询问级别: '按需'
  })
  const 基础 = {
    baseUrl: `http://127.0.0.1:${上游端口}/v1`,
    model: 'mock-model',
    modelPath: '/chat/completions',
    modelsPath: '',
    modelHeaders: '',
    启用: true,
    参与聚合: true,
    每日token上限: 2_000_000,
    每日请求上限: 0
  }
  const 库1 = 模型仓库.保存模型配置({ ...基础, 名称: '主力模型', 服务商: '本地 Mock', 用途: '日常对话与工具调用' , apiKey: 'sk-ui-main' })
  const id1 = 库1.当前模型id
  const 库2 = 模型仓库.保存模型配置({ ...基础, 名称: '备用模型', 服务商: '本地 Mock', 用途: '主模型限流时的备用 Key', apiKey: 'sk-ui-backup' })
  const id2 = 库2.模型列表.find((项) => 项.名称 === '备用模型').id
  模型仓库.设为当前模型(id1)
  const 网关状态 = await 网关.启动聚合网关()
  记('网关在界面测试前运行', 网关状态.运行中, 网关状态.监听地址)

  const 会话 = 会话仓库.列出会话()[0] || 会话仓库.新建会话('界面测试')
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
  注册IPC()
  void 窗口.loadFile(path.join(根, 'dist-renderer', 'index.html'))
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1500)

  const 打开设置 = await 点(窗口, 'button', '设置')
  记('可以从主界面打开设置', 打开设置, String(打开设置))
  await 等(500)
  const 导航 = await 执行(窗口, `Array.from(document.querySelectorAll('.设置导航项')).map((项) => {
    const 片段 = Array.from(项.querySelectorAll('span')).map((段) => (段.textContent || '').trim())
    return 片段[片段.length - 1] || (项.textContent || '').trim()
  })`)
  记('设置导航包含 8 个分类且无用量', 导航.length === 8 && 导航.includes('聚合网关') && !导航.includes('用量'), 导航.join(' / '))
  await 截图(窗口, '01-设置导航.png')

  await 点(窗口, '.设置导航项', '模型')
  await 等(900)
  const 模型页 = await 执行(窗口, `({
    当前卡: Boolean(document.querySelector('.当前模型卡')),
    模型库: Boolean(document.querySelector('.模型库卡')),
    条目: document.querySelectorAll('.模型库项').length,
    视图: document.querySelector('.模型库展示')?.className || '',
    有新增: Array.from(document.querySelectorAll('button')).some((项) => (项.textContent || '').includes('新增模型')),
    状态说明: Boolean(document.querySelector('.状态用途表'))
  })`)
  记('模型页显示当前模型、模型库和新增按钮', 模型页.当前卡 && 模型页.模型库 && 模型页.有新增, JSON.stringify(模型页))
  记('模型库加载两条模型', 模型页.条目 === 2, `条目 ${模型页.条目}`)
  记('模型状态与用途介绍已移除', !模型页.状态说明, String(模型页.状态说明))
  await 截图(窗口, '02-模型页-列表.png')

  await 点(窗口, '.视图切换 button', '网格')
  await 等(300)
  const 网格类 = await 执行(窗口, `document.querySelector('.模型库展示')?.className || ''`)
  记('模型库可切换为网格视图', 网格类.includes('网格'), 网格类)
  await 截图(窗口, '03-模型页-网格.png')
  await 点(窗口, '.视图切换 button', '列表')
  await 等(200)

  await 点(窗口, '.模型库项:first-child .模型库项操作 button', '测试')
  await 等(1400)
  const 测试文本 = await 执行(窗口, `Array.from(document.querySelectorAll('.模型库测试')).map((项) => 项.textContent).join(' | ')`)
  记('单模型测试联通并写回状态', 测试文本.includes('联通正常'), 测试文本 || '无测试结果')
  await 截图(窗口, '04-模型测试结果.png')

  await 点(窗口, '.模型库项:nth-child(2) .模型库项操作 button', '设为当前')
  await 等(1000)
  const 当前名 = await 执行(窗口, `document.querySelector('.当前模型卡 .卡片标题')?.textContent || ''`)
  记('可以把库内备用模型设为当前', 当前名.includes('备用模型'), 当前名)

  await 点(窗口, 'button', '新增模型')
  await 等(400)
  const 有弹窗 = await 有(窗口, '.设置子弹窗')
  const 弹窗标题 = await 执行(窗口, `document.querySelector('.设置子弹窗 .弹窗标题')?.textContent || ''`)
  记('新增模型弹窗可以打开', 有弹窗 && 弹窗标题.includes('新增模型'), 弹窗标题)
  const 填表 = await 执行(窗口, `(() => {
    const 设 = (选择器, 值) => {
      const 元素 = document.querySelector(选择器)
      if (!元素) return false
      const 原型 = 元素.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const 写入 = Object.getOwnPropertyDescriptor(原型, 'value').set
      写入.call(元素, 值)
      元素.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    }
    return {
      名称: 设('input[placeholder*="豆包主账号"]', '界面新增模型'),
      服务商: 设('input[placeholder*="火山方舟"]', '本地 Mock'),
      用途: 设('textarea[placeholder*="日常对话"]', '界面点击新增的专用摘要模型'),
      地址: 设('input[placeholder*="ark.cn-beijing"]', ${JSON.stringify(`http://127.0.0.1:${上游端口}/v1`)}),
      模型: 设('input[placeholder*="doubao-seed"]', 'mock-model'),
      Key: 设('input[placeholder*="粘贴服务商 Key"]', 'sk-ui-new')
    }
  })()`)
  记('新增模型表单可以填写', Object.values(填表).every(Boolean), JSON.stringify(填表))
  await 点(窗口, '.设置子弹窗 button', '保存')
  await 等(1300)
  const 保存后 = await 执行(窗口, `({
    弹窗: Boolean(document.querySelector('.设置子弹窗')),
    条目: document.querySelectorAll('.模型库项').length,
    含新名: document.body.textContent.includes('界面新增模型')
  })`)
  记('界面新增模型并回到列表', !保存后.弹窗 && 保存后.条目 === 3 && 保存后.含新名, JSON.stringify(保存后))
  await 截图(窗口, '05-新增模型后.png')

  await 点(窗口, '.设置导航项', '聚合网关')
  await 等(800)
  const 网关页 = await 执行(窗口, `({
    运行中: document.body.textContent.includes('运行中'),
    地址: Boolean(document.querySelector('.网关地址行 code')),
    池: document.querySelectorAll('.网关池项').length,
    有重启: Array.from(document.querySelectorAll('button')).some((项) => (项.textContent || '').includes('只重启网关')),
    有说明: document.body.textContent.includes('为什么能避免短时间跑空余额')
  })`)
  记('聚合网关页显示运行状态、地址和聚合池', 网关页.运行中 && 网关页.地址 && 网关页.池 >= 1, JSON.stringify(网关页))
  记('聚合网关页有限速与防跑空说明', 网关页.有重启 && 网关页.有说明, JSON.stringify({ 重启: 网关页.有重启, 说明: 网关页.有说明 }))
  await 截图(窗口, '06-聚合网关页.png')

  await 点(窗口, 'button', '只重启网关')
  await 等(1200)
  const 重启后 = await 执行(窗口, `document.body.textContent.includes('运行中') && !document.querySelector('.模型状态.停用')`)
  记('“只重启网关”后仍运行', 重启后, String(重启后))

  await 点(窗口, '.设置导航项', '工作区')
  await 等(700)
  const 询问级别 = await 执行(窗口, `(() => {
    const 选择 = Array.from(document.querySelectorAll('select')).find((项) => Array.from(项.options).some((o) => o.value === '始终'))
    if (!选择) return null
    return { 值: 选择.value, 选项: Array.from(选择.options).map((o) => o.value) }
  })()`)
  记('AI 操作询问等级已从设置移除', 询问级别 === null, JSON.stringify(询问级别))
  await 截图(窗口, '07-工作区无询问等级.png')

  await 执行(窗口, `document.querySelector('.设置弹窗 .图标按钮').click()`)
  await 等(400)
  await 点(窗口, '.顶栏按钮', '用量')
  await 等(1200)
  const 用量页 = await 执行(窗口, `({
    独立弹窗: Boolean(document.querySelector('.用量弹窗')),
    设置弹窗: Boolean(document.querySelector('.设置弹窗')),
    今日: Boolean(document.querySelector('.用量主数字')),
    柱图: document.querySelectorAll('.用量柱组').length,
    额度输入: document.querySelectorAll('.用量额度表单 input[type=number]').length
  })`)
  记('用量改为主界面独立弹窗', 用量页.独立弹窗 && !用量页.设置弹窗 && 用量页.今日 && 用量页.柱图 === 7 && 用量页.额度输入 === 4, JSON.stringify(用量页))
  await 截图(窗口, '08-独立用量弹窗.png')

  await 网关.停止聚合网关()
  上游.close()
  数据库.关闭数据库()
  窗口.destroy()
}

app.whenReady().then(async () => {
  try {
    await 主流程()
  } catch (错误) {
    记('测试执行', false, 错误 && 错误.stack ? 错误.stack : String(错误))
  } finally {
    const 通过 = 结果.filter((项) => 项.通过).length
    console.log(`\n=== 模型库界面验证：${通过}/${结果.length} 通过 ===`)
    console.log('截图目录：' + 测试数据)
    process.exitCode = 通过 === 结果.length ? 0 : 1
    app.quit()
  }
})
