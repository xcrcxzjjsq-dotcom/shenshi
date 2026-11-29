/**
 * 聊天区豆包模式专项（按参考截图）：消息列居中限宽、用户浅灰圆角气泡、AI 正文无气泡 + 左侧细线、
 * 顶部「已处理」耗时行、工具步骤收成可点开的小条、输入框底栏有模型切换入口。
 * 运行：npx electron 脚本/聊天气泡视觉验证.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '聊天豆包风格')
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
  const 会话 = 会话仓库.新建会话('豆包气泡验证')
  消息仓库.追加消息({ conversationId: 会话.id, role: 'user', content: '帮我把这个脚本整理一下，顺便解释第二段在做什么。' })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    content: '好的，我先读取这个脚本。'
  })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    toolCalls: [{ id: '调用-验证-1', type: 'function', function: { name: '读文件', arguments: '{"path":"脚本/整理.cjs"}' } }],
    content: ''
  })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'tool',
    toolCallId: '调用-验证-1',
    toolName: '读文件',
    content: '✅ 已读取 128 行'
  })
  消息仓库.追加消息({
    conversationId: 会话.id,
    role: 'assistant',
    content: '整理完成。\n\n## 整理结果\n\n第二段负责读取配置并校验参数，核心要点：\n\n- 先合并默认配置与用户配置\n- 缺省字段补全，非法值回退\n- 返回校验后的只读配置对象\n\n如果还有其他文件需要一起看，直接发我。'
  })
  const 窗口 = 建窗口()
  await new Promise((解决) => 窗口.webContents.once('did-finish-load', 解决))
  await 等(1200)

  const 数据 = await 执行(窗口, `(() => {
    const 层 = document.querySelector('.原生消息层')
    const 用户 = document.querySelector('.消息行用户 .气泡用户')
    const 回答行 = document.querySelector('.消息行助手.豆包回答行')
    const 回答体 = document.querySelector('.豆包回答体')
    const 正文 = document.querySelector('.豆包正文段')
    const 处理行 = document.querySelector('.豆包处理行')
    const 分隔线 = document.querySelector('.豆包分隔线')
    const 步骤条 = document.querySelector('.豆包步骤条')
    const 步骤图标 = document.querySelector('.豆包步骤图标')
    const 模型按钮 = document.querySelector('.模型切换按钮')
    const 旧头像 = document.querySelector('.消息行助手 .头像')
    const 旧气泡 = document.querySelector('.微信接收气泡')
    const 层样式 = 层 ? getComputedStyle(层) : null
    const 用户样式 = 用户 ? getComputedStyle(用户) : null
    const 回答体样式 = 回答体 ? getComputedStyle(回答体) : null
    const 正文样式 = 正文 ? getComputedStyle(正文) : null
    const 处理行样式 = 处理行 ? getComputedStyle(处理行) : null
    const 分隔线样式 = 分隔线 ? getComputedStyle(分隔线) : null
    const 步骤条样式 = 步骤条 ? getComputedStyle(步骤条) : null
    const 模型按钮样式 = 模型按钮 ? getComputedStyle(模型按钮) : null
    return {
      层宽: 层样式?.maxWidth,
      用户背景: 用户样式?.backgroundColor,
      用户颜色: 用户样式?.color,
      用户圆角: 用户样式?.borderRadius,
      回答体左边框: 回答体样式?.borderLeftWidth,
      回答体左边框色: 回答体样式?.borderLeftColor,
      正文背景: 正文样式?.backgroundColor,
      正文边框: 正文样式?.borderWidth,
      处理行文字: 处理行?.textContent?.trim() || '',
      处理行颜色: 处理行样式?.color,
      分隔线高: 分隔线样式?.height,
      步骤条背景: 步骤条样式?.backgroundColor,
      步骤条圆角: 步骤条样式?.borderRadius,
      步骤图标: Boolean(步骤图标),
      模型按钮可见: Boolean(模型按钮),
      模型按钮文字: 模型按钮?.textContent?.trim() || '',
      模型按钮高: 模型按钮样式?.height,
      有回答行: Boolean(回答行),
      仍有旧头像: Boolean(旧头像),
      仍有旧气泡: Boolean(旧气泡)
    }
  })()`)
  console.log('样式:', JSON.stringify(数据, null, 2))

  记('消息列居中限宽（max-width 760px）', 数据.层宽 && 数据.层宽.startsWith('760'), `max-width=${数据.层宽}`)
  记('用户气泡为浅灰底（豆包式）', (() => {
    const 匹配 = /rgb\((\d+), (\d+), (\d+)\)/.exec(数据.用户背景 || '')
    if (!匹配) return false
    const [红, 绿, 蓝] = [Number(匹配[1]), Number(匹配[2]), Number(匹配[3])]
    return Math.min(红, 绿, 蓝) >= 235 && Math.max(红, 绿, 蓝) <= 250 && Math.max(红, 绿, 蓝) - Math.min(红, 绿, 蓝) <= 8
  })(), `背景=${数据.用户背景}`)
  记('用户气泡为深色文字', (() => {
    const 匹配 = /rgb\((\d+), (\d+), (\d+)\)/.exec(数据.用户颜色 || '')
    if (!匹配) return false
    return [Number(匹配[1]), Number(匹配[2]), Number(匹配[3])].every((值) => 值 <= 90)
  })(), `颜色=${数据.用户颜色}`)
  记('用户气泡为圆角（非直角）', 数据.用户圆角 && !数据.用户圆角.startsWith('0px'), `圆角=${数据.用户圆角}`)
  记('AI 回答体带左侧竖线', 数据.回答体左边框 === '2px', `border-left=${数据.回答体左边框} ${数据.回答体左边框色}`)
  记('AI 正文无底色', 数据.正文背景 === 'rgba(0, 0, 0, 0)' || 数据.正文背景 === 'transparent', `背景=${数据.正文背景}`)
  记('AI 正文无边框', 数据.正文边框 === '0px', `边框=${数据.正文边框}`)
  记('回答段不再有头像', !数据.仍有旧头像, `旧头像=${数据.仍有旧头像}`)
  记('旧的气泡容器已不再渲染', !数据.仍有旧气泡, `旧气泡=${数据.仍有旧气泡}`)
  记('顶部显示「已处理」耗时', /已处理\s*\d/.test(数据.处理行文字), `文字=${数据.处理行文字}`)
  记('「已处理」下方有分隔线', 数据.分隔线高 === '1px', `高度=${数据.分隔线高}`)
  记('工具步骤收成浅灰小条', /rgb\(244, 244, 245\)/.test(数据.步骤条背景 || ''), `背景=${数据.步骤条背景}`)
  记('工具步骤条为小圆角', 数据.步骤条圆角 && !数据.步骤条圆角.startsWith('0px'), `圆角=${数据.步骤条圆角}`)
  记('工具步骤带代码图标', 数据.步骤图标, `存在=${数据.步骤图标}`)
  记('输入框底栏有模型切换按钮', 数据.模型按钮可见, `文字=${数据.模型按钮文字} 高=${数据.模型按钮高}`)

  await 截图(窗口, '01-豆包模式聊天区.png')

  const 浮层 = await 执行(窗口, `(async () => {
    const 按钮 = document.querySelector('.模型切换按钮')
    if (!按钮) return { 存在: false, 选项: [] }
    按钮.click()
    await new Promise((解决) => setTimeout(解决, 500))
    const 面板 = document.querySelector('.模型浮层')
    const 选项 = [...document.querySelectorAll('.模型选项')].map((项) => ({
      文字: 项.textContent.trim(),
      选中: 项.getAttribute('aria-checked')
    }))
    return { 存在: Boolean(面板), 选项, 说明: 面板?.textContent?.includes('切换后对下一条消息生效') }
  })()`)
  console.log('模型浮层:', JSON.stringify(浮层, null, 2))
  记('点开模型按钮弹出切换浮层', 浮层.存在, `存在=${浮层.存在}`)
  记('浮层列出可选模型', 浮层.选项.length > 0, `选项=${浮层.选项.length}`)
  记('当前模型在浮层里被标记选中', 浮层.选项.some((项) => 项.选中 === 'true'), `选中项=${浮层.选项.filter((项) => 项.选中 === 'true').map((项) => 项.文字).join('|') || '无'}`)
  记('浮层说明写明「下一条消息生效」', Boolean(浮层.说明), `说明=${浮层.说明}`)

  await 截图(窗口, '02-模型切换浮层.png')

  const 通过 = 断言.filter((x) => x.通过).length
  console.log(`\n=== 聊天区豆包模式专项：${通过}/${断言.length} 通过 ===`)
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
