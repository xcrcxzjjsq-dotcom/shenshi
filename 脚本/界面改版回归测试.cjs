/**
 * 第15轮界面改版回归：右键菜单、真正撤回、剪贴板、独立用量、权限浮层、生成参数合并、标题栏。
 * 运行：npx electron 脚本/界面改版回归测试.cjs
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow, clipboard } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '界面改版')
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
const 消息仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))
const 模型配置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
const 用量仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '用量仓库.js'))
const { 执行工具, 获取可用工具定义 } = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
const { 默认工具权限 } = require(path.join(根, 'dist-main', '共享', '类型.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言组 = []

function 断言(名称, 通过, 细节 = '') {
  断言组.push([名称, Boolean(通过), 细节])
}

async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(测试数据, 名称), 图.toPNG())
}

async function 按Esc(窗口) {
  窗口.focus()
  窗口.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  窗口.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  await 等(260)
}

async function 执行(窗口, 代码) {
  try {
    return await 窗口.webContents.executeJavaScript(代码, true)
  } catch (错误) {
    console.error('执行失败：', 代码.slice(0, 240), 错误)
    throw 错误
  }
}

async function 点击文字(窗口, 容器选择器, 文字) {
  return 执行(
    窗口,
    `(() => {
      const 容器 = document.querySelector(${JSON.stringify(容器选择器)})
      if (!容器) return false
      const 按钮 = Array.from(容器.querySelectorAll('button')).find((项) => (项.textContent || '').includes(${JSON.stringify(文字)}))
      if (!按钮) return false
      按钮.click()
      return true
    })()`
  )
}

async function 右键(窗口, 选择器, x = 420, y = 430) {
  return 执行(
    窗口,
    `(() => {
      const 目标 = document.querySelector(${JSON.stringify(选择器)})
      if (!目标) return false
      目标.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: ${x},
        clientY: ${y},
        button: 2
      }))
      return true
    })()`
  )
}

async function 菜单文字(窗口) {
  return 执行(
    窗口,
    `(() => {
      const 菜单 = document.querySelector('.右键菜单')
      if (!菜单) return []
      return Array.from(菜单.querySelectorAll('.右键菜单项')).map((项) => (项.textContent || '').trim())
    })()`
  )
}

async function 点菜单(窗口, 文字) {
  return 执行(
    窗口,
    `(() => {
      const 菜单 = document.querySelector('.右键菜单')
      if (!菜单) return false
      const 项 = Array.from(菜单.querySelectorAll('.右键菜单项')).find((按钮) => (按钮.textContent || '').includes(${JSON.stringify(文字)}))
      if (!项) return false
      项.click()
      return true
    })()`
  )
}

async function 关闭菜单(窗口) {
  await 执行(
    窗口,
    `(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      return true
    })()`
  )
  await 等(80)
}

function 建会话标题(标题, 权限 = '标准') {
  const 会话 = 会话仓库.新建会话(标题, 权限)
  会话仓库.设置会话标签(会话.id, '界面回归')
  return 会话
}

async function 主流程() {
  const 本地模型根 = path.join(测试数据, '本地模型根')
  fs.mkdirSync(path.join(本地模型根, '界面扫描模型'), { recursive: true })
  fs.writeFileSync(path.join(本地模型根, '界面扫描模型', '界面扫描.gguf'), Buffer.alloc(2048, 9))
  设置仓库.保存设置({
    baseUrl: 'http://127.0.0.1:8099/v1',
    apiKey: 'qa-key',
    model: 'qa-model',
    modelPath: '',
    modelHeaders: '',
    modelsPath: '',
    autoMemory: false,
    heartbeatEnabled: false,
    主题: '浅色',
    操作询问级别: '按需',
    defaultPermission: '标准',
    本地模型目录: 本地模型根,
    本地模型服务地址: 'http://127.0.0.1:11434'
  })
  模型配置仓库.确保模型库()

  const 普通会话 = 建会话标题('右键菜单测试')
  const 撤回会话 = 建会话标题('撤回本轮测试')
  会话仓库.设置置顶(普通会话.id, true)

  消息仓库.追加消息({
    conversationId: 普通会话.id,
    role: 'user',
    content: '这条提问用于验证右键复制。'
  })
  消息仓库.追加消息({
    conversationId: 普通会话.id,
    role: 'assistant',
    content: '这是用于右键复制的回答正文，包含两段内容中的第一段。'
  })
  消息仓库.追加消息({
    conversationId: 普通会话.id,
    role: 'assistant',
    content: '这是用于右键复制的回答正文，包含两段内容中的第二段。'
  })

  消息仓库.追加消息({
    conversationId: 撤回会话.id,
    role: 'user',
    content: '撤回测试：把这句话真正删掉并放回输入框',
    attachments: [{ name: '说明.txt', content: '附件正文占位', size: 12 }]
  })
  消息仓库.追加消息({
    conversationId: 撤回会话.id,
    role: 'assistant',
    content: '这条回答应该随撤回一起从数据库删除。'
  })
  会话仓库.触碰会话(撤回会话.id)

  const 今日 = Date.now()
  for (let 日 = 6; 日 >= 0; 日 -= 1) {
    用量仓库.记录模型用量({
      createdAt: 今日 - 日 * 86400000,
      conversationId: 普通会话.id,
      model: 日 % 2 === 0 ? 'qa-model' : 'qa-model-2',
      provider: '127.0.0.1:8099',
      promptTokens: 100 + 日 * 30,
      completionTokens: 50 + 日 * 10,
      durationMs: 800 + 日 * 40,
      status: 日 === 2 ? '失败' : '成功',
      error: 日 === 2 ? '模拟失败记录' : undefined,
      estimated: false
    })
  }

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
  await 等(1800)
  console.log('窗口已加载：' + 窗口.webContents.getURL())

  // 1) 主界面：标题栏同色、无原生菜单、侧栏无悬停操作按钮、品牌图标
  const 主界面状态 = await 执行(
    窗口,
    `(() => {
      const 标题 = document.querySelector('.窗口标题栏')
      const 标题色 = 标题 ? getComputedStyle(标题).backgroundColor : ''
      const 应用色 = getComputedStyle(document.querySelector('.微信聊天应用')).backgroundColor
      return {
        标题高: 标题 ? 标题.getBoundingClientRect().height : 0,
        标题色,
        应用色,
        窗口按钮内边距: 标题 ? getComputedStyle(标题).paddingRight : '',
        侧栏操作按钮: document.querySelectorAll('.会话项 .会话操作').length,
        侧栏悬停按钮: document.querySelectorAll('.会话项 button').length,
        品牌图: Boolean(document.querySelector('.标志.品牌标志图')),
        原生菜单栏: Boolean(document.querySelector('.菜单栏'))
      }
    })()`
  )
  await 截图(窗口, '01-主界面.png')
  断言('标题栏 38px 且与聊天底色同为 #f5f5f5', 主界面状态.标题高 === 38 && 主界面状态.标题色 === 主界面状态.应用色 && 主界面状态.标题色 === 'rgb(245, 245, 245)', JSON.stringify(主界面状态))
  断言('标题栏右侧为系统按钮留位', parseInt(主界面状态.窗口按钮内边距, 10) >= 140, 主界面状态.窗口按钮内边距)
  断言('会话项不再有悬停操作按钮', 主界面状态.侧栏操作按钮 === 0 && 主界面状态.侧栏悬停按钮 === 0, JSON.stringify(主界面状态))
  断言('侧栏品牌图标已接入新图标', 主界面状态.品牌图, 主界面状态.品牌图)

  // 2) 会话右键菜单：置顶/重命名/归档/标签/删除
  const 右键成功 = await 右键(窗口, '.会话项', 360, 240)
  await 等(300)
  const 会话菜单 = await 菜单文字(窗口)
  await 截图(窗口, '02-会话右键菜单.png')
  断言('会话项右键弹出菜单', 右键成功 && 会话菜单.length >= 5, JSON.stringify(会话菜单))
  断言('菜单包含置顶、重命名、归档、标签、删除', ['置顶', '重命名', '归档', '标签', '删除'].every((词) => 会话菜单.some((项) => 项.includes(词))), JSON.stringify(会话菜单))
  await 关闭菜单(窗口)

  // 3) 发送按钮旁 AI 权限浮层
  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.AI权限按钮')).find((项) => !(项.innerText || '').includes('思考')).click()`
  )
  await 等(300)
  const 权限状态 = await 执行(
    窗口,
    `(() => {
      const 浮层 = document.querySelector('.AI权限浮层')
      const 框 = 浮层 ? 浮层.getBoundingClientRect() : null
      const 按钮 = Array.from(document.querySelectorAll('.权限选项')).map((项) => (项.textContent || '').trim())
      const 询问 = Array.from(document.querySelectorAll('.询问选项')).map((项) => (项.textContent || '').trim())
      return {
        存在: Boolean(浮层),
        可见: 框 ? 框.width > 300 && 框.height > 100 && 框.left >= 0 && 框.right <= innerWidth && 框.top >= 0 && 框.bottom <= innerHeight : false,
        按钮,
        询问,
        顶栏权限: document.querySelectorAll('.顶栏 .权限选择').length
      }
    })()`
  )
  await 截图(窗口, '03-权限浮层.png')
  断言('发送按钮旁存在 AI 权限浮层', 权限状态.存在 && 权限状态.可见, JSON.stringify(权限状态))
  断言('权限浮层含只读/标准/高权限', ['只读', '标准', '高权限'].every((词) => 权限状态.按钮.some((项) => 项.includes(词))), JSON.stringify(权限状态.按钮))
  断言('权限浮层含三档操作询问', ['始终询问', '按需确认', '全部允许'].every((词) => 权限状态.询问.some((项) => 项.includes(词))), JSON.stringify(权限状态.询问))
  断言('顶栏权限下拉已移除', 权限状态.顶栏权限 === 0, 权限状态.顶栏权限)

  const 高权限点击 = await 点击文字(窗口, '.AI权限浮层', '高权限')
  await 等(500)
  const 本对话权限 = 会话仓库.取会话权限(普通会话.id)
  const 权限按钮文字 = await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.AI权限按钮')).find((项) => !(项.innerText || '').includes('思考')).innerText`
  )
  断言('浮层可以切换本对话权限并写入会话', 本对话权限 === '高权限' && 权限按钮文字.includes('高权限'), `权限=${本对话权限} 按钮=${权限按钮文字}`)

  await 点击文字(窗口, '.AI权限浮层', '全部允许')
  await 等(500)
  const 全局询问 = 设置仓库.读取设置().操作询问级别
  const 询问按钮文字 = await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.AI权限按钮')).find((项) => !(项.innerText || '').includes('思考')).innerText`
  )
  断言('浮层可以切换全局操作询问级别', 全局询问 === '全部' && 询问按钮文字.includes('全部允许'), `级别=${全局询问} 按钮=${询问按钮文字}`)

  await 点击文字(窗口, '.AI权限浮层', '标准')
  await 等(300)
  await 点击文字(窗口, '.AI权限浮层', '按需确认')
  await 等(500)
  const 恢复权限 = 会话仓库.取会话权限(普通会话.id)
  const 恢复询问 = 设置仓库.读取设置().操作询问级别
  断言('浮层权限修改可恢复且不会污染测试环境', 恢复权限 === '标准' && 恢复询问 === '按需', `权限=${恢复权限} 询问=${恢复询问}`)
  await 执行(窗口, `document.querySelector('.权限浮层关闭').click()`)
  await 等(120)

  // 4) 输入框右键：剪切、复制、粘贴、全选
  await 执行(
    窗口,
    `(() => {
      const 框 = document.querySelector('.输入框')
      const 设值 = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      设值.call(框, 'ABCDEF')
      框.dispatchEvent(new Event('input', { bubbles: true }))
      框.focus()
      框.setSelectionRange(1, 3)
      return true
    })()`
  )
  await 右键(窗口, '.输入框', 680, 720)
  await 等(250)
  const 输入菜单 = await 菜单文字(窗口)
  await 截图(窗口, '04-输入框右键.png')
  断言('输入框右键含剪切/复制/粘贴/全选', ['剪切', '复制', '粘贴', '全选'].every((词) => 输入菜单.some((项) => 项.includes(词))), JSON.stringify(输入菜单))
  clipboard.writeText('')
  await 点菜单(窗口, '复制')
  await 等(120)
  const 复制值 = clipboard.readText()
  await 右键(窗口, '.输入框', 680, 720)
  await 等(200)
  await 点菜单(窗口, '剪切')
  await 等(160)
  const 剪切后值 = await 执行(窗口, `document.querySelector('.输入框').value`)
  const 剪切后剪贴板 = clipboard.readText()
  clipboard.writeText('【粘贴】')
  await 执行(
    窗口,
    `(() => {
      const 框 = document.querySelector('.输入框')
      框.focus()
      框.setSelectionRange(1, 1)
      return true
    })()`
  )
  await 右键(窗口, '.输入框', 680, 720)
  await 等(200)
  await 点菜单(窗口, '粘贴')
  await 等(160)
  const 粘贴后值 = await 执行(窗口, `document.querySelector('.输入框').value`)
  断言('输入框复制写入系统剪贴板', 复制值 === 'BC', 复制值)
  断言('输入框剪切删除选区并写入剪贴板', 剪切后值 === 'ADEF' && 剪切后剪贴板 === 'BC', `值=${剪切后值} 剪贴板=${剪切后剪贴板}`)
  断言('输入框粘贴使用系统剪贴板', 粘贴后值 === 'A【粘贴】DEF', 粘贴后值)
  await 执行(窗口, `document.querySelector('.输入框').value = ''`)
  await 关闭菜单(窗口)

  // 5) 回答右键复制
  const 助手选择器 = '.会话项'
  await 执行(
    窗口,
    `(() => {
      const 项 = Array.from(document.querySelectorAll('.会话项')).find((项) => (项.textContent || '').includes('右键菜单测试'))
      if (项) 项.click()
      return Boolean(项)
    })()`
  )
  await 等(800)
  const 回答右键 = await 右键(窗口, '.回答组', 600, 460)
  await 等(240)
  const 回答菜单 = await 菜单文字(窗口)
  await 截图(窗口, '05-回答右键菜单.png')
  断言('回答段右键菜单含复制回答与复制选中', 回答右键 && 回答菜单.some((项) => 项.includes('复制本次回答')) && 回答菜单.some((项) => 项.includes('复制选中文字')), JSON.stringify(回答菜单))
  clipboard.writeText('')
  await 点菜单(窗口, '复制本次回答')
  await 等(160)
  const 回答剪贴板 = clipboard.readText()
  const 回答气泡数 = await 执行(窗口, `document.querySelectorAll('.回答组 .回答文本段').length`)
  断言(
    '复制本次回答只含最终正文（豆包式单气泡）',
    回答剪贴板.includes('第二段') && !回答剪贴板.includes('第一段') && 回答气泡数 === 1,
    `剪贴板=${回答剪贴板} 主回答气泡=${回答气泡数}`
  )
  await 关闭菜单(窗口)

  // 6) 独立用量弹窗
  await 点击文字(窗口, '.顶栏', '用量')
  await 等(900)
  const 用量状态 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.用量弹窗')
      const 遮罩 = document.querySelector('.用量遮罩')
      return {
        存在: Boolean(弹窗),
        遮罩: Boolean(遮罩),
        角色: 弹窗 ? 弹窗.getAttribute('role') : '',
        模态: 弹窗 ? 弹窗.getAttribute('aria-modal') : '',
        焦点在弹窗: Boolean(弹窗 && 弹窗.contains(document.activeElement)),
        设置弹窗: Boolean(document.querySelector('.设置弹窗')),
        旧用量页: Boolean(document.querySelector('.用量页')),
        主数字: (document.querySelector('.用量主数字') || {}).textContent || '',
        柱数: document.querySelectorAll('.用量柱组').length,
        额度输入: document.querySelectorAll('.用量额度表单 input[type=number]').length,
        模型行: document.querySelectorAll('.用量模型行').length,
        最近行: document.querySelectorAll('.用量最近行').length
      }
    })()`
  )
  await 截图(窗口, '06-独立用量弹窗.png')
  断言('用量从设置移为独立弹窗', 用量状态.存在 && 用量状态.遮罩 && !用量状态.设置弹窗 && !用量状态.旧用量页, JSON.stringify(用量状态))
  断言('用量弹窗有真实今日数字和 7 天柱图', 用量状态.主数字.trim().length > 0 && 用量状态.柱数 === 7, JSON.stringify(用量状态))
  断言('用量弹窗有 4 个额度输入、按模型与最近请求', 用量状态.额度输入 === 4 && 用量状态.模型行 >= 2 && 用量状态.最近行 >= 5, JSON.stringify(用量状态))
  断言(
    '用量弹窗具备模态语义且初始焦点进入弹窗',
    用量状态.角色 === 'dialog' && 用量状态.模态 === 'true' && 用量状态.焦点在弹窗,
    JSON.stringify({ 角色: 用量状态.角色, 模态: 用量状态.模态, 焦点在弹窗: 用量状态.焦点在弹窗 })
  )

  const 用量焦点循环 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.用量弹窗')
      const 元素 = Array.from(弹窗.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter((项) => 项.getClientRects().length > 0)
      if (元素.length < 2) return { 通过: false, 原因: '可聚焦元素不足' }
      元素[元素.length - 1].focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true }))
      return { 通过: document.activeElement === 元素[0], 首项: (元素[0].textContent || '').trim().slice(0, 20) }
    })()`
  )
  断言('用量弹窗 Tab 焦点不会逃出弹窗', 用量焦点循环.通过, JSON.stringify(用量焦点循环))

  await 执行(
    窗口,
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`
  )
  await 等(220)
  const 用量已关闭 = await 执行(窗口, `!document.querySelector('.用量弹窗')`)
  断言('用量弹窗可用 Esc 关闭', 用量已关闭, 用量已关闭)

  // 7) 设置精简与生成参数合并
  await 点击文字(窗口, '.顶栏', '设置')
  await 等(600)
  await 点击文字(窗口, '.设置导航', '模型')
  await 等(500)
  const 设置状态 = await 执行(
    窗口,
    `(() => {
      const 导航 = Array.from(document.querySelectorAll('.设置导航项')).map((项) => (项.textContent || '').trim())
      const 文本 = (document.querySelector('.设置弹窗') || {}).innerText || ''
      const 当前卡 = document.querySelector('.设置卡片:first-of-type')
      const 弹窗 = document.querySelector('.设置弹窗')
      const 操作 = 当前卡 ? Array.from(当前卡.querySelectorAll('.卡片操作 button')).map((项) => (项.textContent || '').trim()) : []
      const 本地卡 = document.querySelector('.本地模型卡')
      return {
        导航,
        有用量: 导航.some((项) => 项.includes('用量')),
        有询问等级: 文本.includes('AI 操作询问允许等级'),
        有状态用途介绍: 文本.includes('模型状态与用途'),
        角色: 弹窗 ? 弹窗.getAttribute('role') : '',
        模态: 弹窗 ? 弹窗.getAttribute('aria-modal') : '',
        焦点在弹窗: Boolean(弹窗 && 弹窗.contains(document.activeElement)),
        当前卡操作: 操作,
        本地卡: Boolean(本地卡),
        本地接入标题: 本地卡 ? (本地卡.querySelector('.卡片标题')?.textContent || '').trim() : '',
        有旧新增入口: Boolean(本地卡 && Array.from(本地卡.querySelectorAll('button')).some((项) => (项.textContent || '').includes('新增配置'))),
        有旧路径输入: Boolean(本地卡 && 本地卡.querySelector('.本地模型根路径')),
        有旧文件夹列表: Boolean(本地卡 && 本地卡.querySelector('.本地模型项')),
        有添加入口: Boolean(本地卡 && Array.from(本地卡.querySelectorAll('button')).some((项) => (项.textContent || '').includes('添加本地模型')))
      }
    })()`
  )
  await 截图(窗口, '07-设置模型页.png')
  断言(
    '设置导航 9 项含模型到关于且无用量',
    设置状态.导航.length === 9 && !设置状态.有用量 && 设置状态.导航.some((项) => 项.includes('文件夹')) && 设置状态.导航.some((项) => 项.includes('关于')),
    JSON.stringify(设置状态.导航)
  )
  断言('设置已移除询问等级与状态用途介绍', !设置状态.有询问等级 && !设置状态.有状态用途介绍, JSON.stringify(设置状态))
  断言(
    '设置弹窗具备模态语义且初始焦点进入弹窗',
    设置状态.角色 === 'dialog' && 设置状态.模态 === 'true' && 设置状态.焦点在弹窗,
    JSON.stringify({ 角色: 设置状态.角色, 模态: 设置状态.模态, 焦点在弹窗: 设置状态.焦点在弹窗 })
  )
  断言(
    '当前模型卡不再重复提供独立生成参数或编辑入口',
    设置状态.当前卡操作.length === 0 && !设置状态.当前卡操作.includes('生成参数'),
    JSON.stringify(设置状态.当前卡操作)
  )
  断言(
    '模型页改用 Ollama 自动发现入口并彻底移除旧文件夹配置入口',
    设置状态.本地卡 &&
      设置状态.本地接入标题.includes('直接接入') &&
      设置状态.有添加入口 &&
      !设置状态.有旧新增入口 &&
      !设置状态.有旧路径输入 &&
      !设置状态.有旧文件夹列表,
    JSON.stringify({
      标题: 设置状态.本地接入标题,
      添加入口: 设置状态.有添加入口,
      旧新增: 设置状态.有旧新增入口,
      旧路径: 设置状态.有旧路径输入,
      旧列表: 设置状态.有旧文件夹列表
    })
  )

  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(600)
  const 本地配置弹窗 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = Array.from(document.querySelectorAll('.设置子弹窗')).find((项) => (项.innerText || '').includes('添加本地模型'))
      if (!弹窗) return { 存在: false }
      const 文本 = (弹窗.innerText || '')
      return {
        存在: true,
        角色: 弹窗.getAttribute('role'),
        模态: 弹窗.getAttribute('aria-modal'),
        焦点在弹窗: Boolean(弹窗.contains(document.activeElement)),
        有文件夹输入: 文本.includes('模型文件夹名') || 文本.includes('文件夹名（根目录下的一层）'),
        有主文件选择: 文本.includes('主模型文件') || Boolean(弹窗.querySelector('.模型编辑表单 select')),
        有导入名称: 文本.includes('Ollama 导入名称'),
        有候选列表: Boolean(弹窗.querySelector('.本地候选列表, .本地添加空, .本地添加异常, .本地候选骨架')),
        有说明: 文本.includes('不复制模型文件') || 文本.includes('模型仍由 Ollama 管理')
      }
    })()`
  )
  断言(
    '新添加弹窗可打开且不再要求文件夹、GGUF 主文件或导入名',
    本地配置弹窗.存在 &&
      本地配置弹窗.角色 === 'dialog' &&
      本地配置弹窗.模态 === 'true' &&
      本地配置弹窗.焦点在弹窗 &&
      本地配置弹窗.有候选列表 &&
      !本地配置弹窗.有文件夹输入 &&
      !本地配置弹窗.有主文件选择 &&
      !本地配置弹窗.有导入名称,
    JSON.stringify(本地配置弹窗)
  )
  await 截图(窗口, '07b-本地模型添加.png')
  await 按Esc(窗口)
  断言('本地模型添加弹窗可用 Esc 关闭且主设置保留', await 执行(窗口, `!document.querySelector('.设置子弹窗') && Boolean(document.querySelector('.设置弹窗'))`))

  await 点击文字(窗口, '.模型库项', '编辑')
  await 等(600)
  const 编辑状态 = await 执行(
    窗口,
    `(() => {
      const 参数 = document.querySelector('.生成参数区')
      if (参数) 参数.scrollIntoView({ block: 'center' })
      const 弹窗 = document.querySelector('.设置子弹窗')
      return {
        参数区: Boolean(参数),
        温度: document.querySelectorAll('.生成参数区 input[type=range]').length,
        数字输入: document.querySelectorAll('.生成参数区 input[type=number]').length,
        角色: 弹窗 ? 弹窗.getAttribute('role') : '',
        模态: 弹窗 ? 弹窗.getAttribute('aria-modal') : '',
        焦点在弹窗: Boolean(弹窗 && 弹窗.contains(document.activeElement)),
        焦点标签: document.activeElement ? document.activeElement.tagName : '',
        焦点类: document.activeElement ? document.activeElement.className : '',
        焦点文本: (document.activeElement && document.activeElement.textContent || '').trim().slice(0, 30),
        焦点在子弹窗: Boolean(document.activeElement && document.activeElement.closest('.设置子弹窗')),
        子弹窗数量: document.querySelectorAll('.设置子弹窗').length,
        主设置: Boolean(document.querySelector('.设置弹窗')),
        标题: 参数 ? (参数.innerText || '').slice(0, 80) : ''
      }
    })()`
  )
  await 等(400)
  await 截图(窗口, '08-模型编辑生成参数.png')
  断言('生成参数已并入模型编辑弹窗', 编辑状态.参数区 && 编辑状态.温度 === 1 && 编辑状态.数字输入 === 4, JSON.stringify(编辑状态))
  断言(
    '设置子弹窗具备模态语义且初始焦点进入弹窗',
    编辑状态.角色 === 'dialog' && 编辑状态.模态 === 'true' && 编辑状态.焦点在弹窗,
    JSON.stringify({ 角色: 编辑状态.角色, 模态: 编辑状态.模态, 焦点在弹窗: 编辑状态.焦点在弹窗 })
  )

  await 按Esc(窗口)
  const 嵌套Esc = await 执行(
    窗口,
    `(() => {
      const 主 = document.querySelector('.设置弹窗')
      return {
        子弹窗关闭: !document.querySelector('.设置子弹窗'),
        主弹窗保留: Boolean(主),
        焦点回到主弹窗: Boolean(主 && 主.contains(document.activeElement)),
        焦点文本: (document.activeElement && document.activeElement.textContent || '').trim().slice(0, 20)
      }
    })()`
  )
  断言(
    'Esc 只关闭最上层设置子弹窗并归还焦点',
    嵌套Esc.子弹窗关闭 && 嵌套Esc.主弹窗保留 && 嵌套Esc.焦点回到主弹窗,
    JSON.stringify(嵌套Esc)
  )

  // 真正修改并保存，确认生成参数不是只展示
  const 重开编辑点击 = await 点击文字(窗口, '.模型库项', '编辑')
  await 等(700)
  const 重开参数区 = await 执行(窗口, `Boolean(document.querySelector('.生成参数区'))`)
  断言('模型库编辑入口可再次打开并显示生成参数', 重开编辑点击 && 重开参数区, JSON.stringify({ 重开编辑点击, 重开参数区 }))
  if (!重开参数区) throw new Error('模型库编辑入口再次打开失败')
  await 执行(
    窗口,
    `(() => {
      const 温度 = document.querySelector('.生成参数区 input[type=range]')
      const 数字 = document.querySelectorAll('.生成参数区 input[type=number]')
      const 设值 = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      设值.call(温度, '0.3')
      温度.dispatchEvent(new Event('input', { bubbles: true }))
      设值.call(数字[0], '11')
      数字[0].dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`
  )
  await 等(200)
  await 点击文字(窗口, '.设置子弹窗', '保存')
  await 等(900)
  const 保存后设置 = 设置仓库.读取设置()
  const 保存成功提示 = await 执行(窗口, `(document.body.innerText || '').includes('模型与生成参数已保存') || (document.body.innerText || '').includes('模型配置与生成参数已更新')`)
  断言('编辑模型保存后生成参数写入设置', 保存后设置.temperature === 0.3 && 保存后设置.maxAgentSteps === 11, `温度=${保存后设置.temperature} 轮次=${保存后设置.maxAgentSteps}`)
  断言('保存后提示明确包含生成参数', 保存成功提示, 保存成功提示)
  if (await 执行(窗口, `Boolean(document.querySelector('.设置子弹窗'))`)) {
    await 执行(窗口, `document.querySelector('.设置子弹窗 .弹窗头 .图标按钮').click()`)
    await 等(200)
  }

  // 7b) 工作区：权限预设、能力开关、确认策略与真实保存
  await 点击文字(窗口, '.设置导航', '工作区')
  await 等(500)
  const 工作区状态 = await 执行(
    窗口,
    `(() => {
      const 页 = document.querySelector('.工作区页')
      return {
        存在: Boolean(页),
        预设: Array.from(document.querySelectorAll('.权限预设组 .权限预设卡')).map((项) => (项.textContent || '').trim()),
        能力项: document.querySelectorAll('.能力开关项').length,
        能力标签: Array.from(document.querySelectorAll('.能力开关标题')).map((项) => (项.textContent || '').trim()),
        确认项: Array.from(document.querySelectorAll('.确认级别卡')).map((项) => (项.textContent || '').trim()),
        旧下拉: Boolean(页 && Array.from(页.querySelectorAll('.字段标签')).some((项) => (项.textContent || '').includes('新对话默认 AI 权限'))),
        标题: document.querySelector('.设置页标题')?.textContent.trim() || '',
        说明: document.querySelector('.设置页说明')?.textContent.trim() || '',
        导航分组: Array.from(document.querySelectorAll('.设置导航分组标题')).map((项) => (项.textContent || '').trim())
      }
    })()`
  )
  await 截图(窗口, '07c-设置工作区权限.png')
  断言(
    '工作区页有权限预设、能力矩阵和确认策略',
    工作区状态.存在 && 工作区状态.预设.length === 3 && 工作区状态.能力项 === 10 && 工作区状态.确认项.length === 3,
    JSON.stringify({ 预设: 工作区状态.预设.length, 能力: 工作区状态.能力项, 确认: 工作区状态.确认项.length })
  )
  断言(
    '权限控制已从旧下拉改为可点击卡片',
    !工作区状态.旧下拉 && 工作区状态.预设.some((项) => 项.includes('高权限')),
    JSON.stringify(工作区状态.预设)
  )
  断言(
    '设置导航按场景分组且工作区页头正确',
    工作区状态.导航分组.length === 4 && 工作区状态.标题 === '工作区' && 工作区状态.说明.includes('能力开关'),
    JSON.stringify({ 分组: 工作区状态.导航分组, 标题: 工作区状态.标题, 说明: 工作区状态.说明 })
  )

  // 先验证关闭桌面能力后，工具入口会真实拒绝，而不是只改界面文案。
  const 基础设置 = 设置仓库.读取设置()
  const 关桌面 = { ...基础设置, 工具权限: { ...默认工具权限, 桌面控制: false } }
  const 桌面拒绝 = await 执行工具('desktop_control', JSON.stringify({ action: 'windows' }), {
    conversationId: 'qa-permission',
    设置: 关桌面,
    工作目录: 测试数据,
    权限: '高权限',
    安装目录: 根,
    请求确认: async () => true
  })
  const 无桌面工具 = 获取可用工具定义('高权限', 关桌面).some((项) => 项.function.name === 'desktop_control')
  断言(
    '关闭桌面控制后工具入口真实拒绝',
    !桌面拒绝.ok && 桌面拒绝.content.includes('已关闭「桌面控制」') && 桌面拒绝.content.includes('设置 → 工作区'),
    桌面拒绝.content
  )
  断言('关闭桌面控制后模型工具清单不再包含 desktop_control', !无桌面工具, `包含=${无桌面工具}`)

  // 点击高权限、开启桌面与技能脚本、关闭文件写入，再点底部保存。
  await 执行(
    窗口,
    `(() => {
      const 预设 = Array.from(document.querySelectorAll('.权限预设组 .权限预设卡')).find((项) => (项.textContent || '').includes('高权限'))
      预设?.click()
      const 开 = (名称) => {
        const 项 = Array.from(document.querySelectorAll('.能力开关项')).find((项) => (项.textContent || '').includes(名称))
        const 开关 = 项?.querySelector('.开关')
        if (开关 && !开关.classList.contains('开')) 开关.click()
      }
      const 关 = (名称) => {
        const 项 = Array.from(document.querySelectorAll('.能力开关项')).find((项) => (项.textContent || '').includes(名称))
        const 开关 = 项?.querySelector('.开关')
        if (开关 && 开关.classList.contains('开')) 开关.click()
      }
      开('桌面控制')
      开('技能脚本')
      关('文件写入')
      const 确认 = Array.from(document.querySelectorAll('.确认级别卡')).find((项) => (项.textContent || '').includes('每次确认'))
      确认?.click()
      return true
    })()`
  )
  await 等(240)
  const 未保存状态 = await 执行(窗口, `document.querySelector('.设置保存状态')?.textContent.trim() || ''`)
  断言('改动后面板明确提示未保存', 未保存状态.includes('未保存'), 未保存状态)
  await 点击文字(窗口, '.设置底', '保存设置')
  await 等(1000)
  const 已保存设置 = 设置仓库.读取设置()
  const 保存状态文案 = await 执行(窗口, `document.querySelector('.设置保存状态')?.textContent.trim() || ''`)
  await 截图(窗口, '07d-工作区保存后.png')
  断言(
    '工作区权限改动真实写入本机设置',
    已保存设置.defaultPermission === '高权限' &&
      已保存设置.操作询问级别 === '始终' &&
      已保存设置.工具权限.桌面控制 === true &&
      已保存设置.工具权限.技能脚本 === true &&
      已保存设置.工具权限.文件写入 === false,
    JSON.stringify({ 权限: 已保存设置.defaultPermission, 询问: 已保存设置.操作询问级别, 能力: 已保存设置.工具权限 })
  )
  断言('保存后状态切回全部已保存', 保存状态文案.includes('已保存'), 保存状态文案)

  // 关闭再打开设置，确认持久化值在界面上回显，而不是只写库。
  await 执行(窗口, `document.querySelector('.设置弹窗 .弹窗头 .图标按钮').click()`)
  await 等(300)
  await 点击文字(窗口, '.顶栏', '设置')
  await 等(500)
  await 点击文字(窗口, '.设置导航', '工作区')
  await 等(400)
  const 回显 = await 执行(
    窗口,
    `(() => {
      const 选中预设 = Array.from(document.querySelectorAll('.权限预设组 .权限预设卡')).find((项) => 项.classList.contains('选中'))
      const 选中确认 = Array.from(document.querySelectorAll('.确认级别卡')).find((项) => 项.classList.contains('选中'))
      const 开关状态 = {}
      for (const 项 of document.querySelectorAll('.能力开关项')) {
        const 名称 = (项.querySelector('.能力开关标题')?.textContent || '').replace('需高权限', '').trim()
        开关状态[名称] = 项.querySelector('.开关')?.classList.contains('开') || false
      }
      return {
        预设: (选中预设?.textContent || '').trim(),
        确认: (选中确认?.textContent || '').trim(),
        桌面: 开关状态['桌面控制'],
        技能脚本: 开关状态['技能脚本'],
        文件写入: 开关状态['文件写入']
      }
    })()`
  )
  断言(
    '重新打开设置后权限与能力开关正确回显',
    回显.预设.includes('高权限') && 回显.确认.includes('每次确认') && 回显.桌面 && 回显.技能脚本 && !回显.文件写入,
    JSON.stringify(回显)
  )

  // 关闭文件写入后，write_file 必须在入口被拒绝且不落盘。
  const 测试写入 = path.join(测试数据, '权限关闭后不应写入.txt')
  const 写入设置 = 设置仓库.读取设置()
  const 写入拒绝 = await 执行工具('write_file', JSON.stringify({ path: 测试写入, content: '不应出现' }), {
    conversationId: 'qa-permission',
    设置: 写入设置,
    工作目录: 测试数据,
    权限: 写入设置.defaultPermission,
    安装目录: 根,
    请求确认: async () => true
  })
  const 无写工具 = 获取可用工具定义(写入设置.defaultPermission, 写入设置).some((项) => 项.function.name === 'write_file')
  断言(
    '关闭文件写入后 write_file 被拒绝且没有落盘',
    !写入拒绝.ok && 写入拒绝.content.includes('已关闭「文件写入」') && !fs.existsSync(测试写入) && !无写工具,
    写入拒绝.content
  )

  // 恢复默认能力与按需确认，避免影响后续用例和真实数据。
  await 执行(
    窗口,
    `(() => {
      const 恢复 = Array.from(document.querySelectorAll('.能力开关卡 button')).find((项) => (项.textContent || '').includes('恢复推荐设置'))
      恢复?.click()
      return true
    })()`
  )
  await 等(200)
  await 点击文字(窗口, '.设置底', '保存设置')
  await 等(900)
  const 恢复后 = 设置仓库.读取设置()
  断言(
    '恢复推荐设置真实生效',
    恢复后.defaultPermission === '标准' &&
      恢复后.操作询问级别 === '按需' &&
      恢复后.工具权限.文件写入 === true &&
      恢复后.工具权限.桌面控制 === false,
    JSON.stringify({ 权限: 恢复后.defaultPermission, 询问: 恢复后.操作询问级别, 桌面: 恢复后.工具权限.桌面控制 })
  )
  await 执行(窗口, `document.querySelector('.设置弹窗 .弹窗头 .图标按钮').click()`)
  await 等(300)

  // 8) 真正撤回本轮：删库 + 回填输入框
  await 执行(
    窗口,
    `(() => {
      const 项 = Array.from(document.querySelectorAll('.会话项')).find((项) => (项.textContent || '').includes('撤回本轮测试'))
      if (项) 项.click()
      return Boolean(项)
    })()`
  )
  await 等(600)
  const 撤回前消息数 = 消息仓库.列出消息(撤回会话.id).length
  await 右键(窗口, '.消息行用户 .气泡用户', 600, 520)
  await 等(250)
  const 用户菜单 = await 菜单文字(窗口)
  await 截图(窗口, '09-用户消息右键.png')
  断言('用户消息右键含复制提问与撤回本轮', 用户菜单.some((项) => 项.includes('复制提问')) && 用户菜单.some((项) => 项.includes('撤回本轮')), JSON.stringify(用户菜单))
  await 点菜单(窗口, '撤回本轮')
  await 等(400)
  const 确认状态 = await 执行(窗口, `Boolean(document.querySelector('.撤回确认弹窗'))`)
  await 截图(窗口, '10-撤回确认.png')
  断言('撤回先弹二次确认', 确认状态, 确认状态)
  断言('撤回确认显示原附件', await 执行(窗口, `document.querySelectorAll('.撤回预览附件 span').length`) === 1, '附件行')
  const 撤回可访问 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.撤回确认弹窗')
      return {
        角色: 弹窗 ? 弹窗.getAttribute('role') : '',
        模态: 弹窗 ? 弹窗.getAttribute('aria-modal') : '',
        焦点在弹窗: Boolean(弹窗 && 弹窗.contains(document.activeElement)),
        焦点文本: (document.activeElement && document.activeElement.textContent || '').trim()
      }
    })()`
  )
  断言(
    '撤回确认具备 alertdialog 语义且默认聚焦取消按钮',
    撤回可访问.角色 === 'alertdialog' && 撤回可访问.模态 === 'true' && 撤回可访问.焦点在弹窗 && 撤回可访问.焦点文本.includes('保留这一轮'),
    JSON.stringify(撤回可访问)
  )
  await 点击文字(窗口, '.撤回确认弹窗', '撤回本轮')
  await 等(900)
  const 撤回后消息数 = 消息仓库.列出消息(撤回会话.id).length
  const 撤回后输入 = await 执行(窗口, `document.querySelector('.输入框').value`)
  const 撤回后附件 = await 执行(窗口, `document.querySelectorAll('.附件行 .附件芯片').length`)
  const 撤回后气泡 = await 执行(窗口, `document.querySelectorAll('.消息行用户').length`)
  const 撤回后确认弹窗 = await 执行(窗口, `Boolean(document.querySelector('.撤回确认弹窗'))`)
  await 截图(窗口, '11-撤回后回填.png')
  断言('撤回真正删除该轮全部消息', 撤回前消息数 === 2 && 撤回后消息数 === 0 && 撤回后气泡 === 0, `前=${撤回前消息数} 后=${撤回后消息数} 气泡=${撤回后气泡}`)
  断言('撤回后原提问回填输入框且弹窗关闭', 撤回后输入.includes('撤回测试') && !撤回后确认弹窗, `输入=${撤回后输入} 弹窗=${撤回后确认弹窗}`)
  断言('撤回后原附件一并回填输入框', 撤回后附件 === 1, 撤回后附件)

  // 9) 标题栏主题同步
  await 执行(窗口, `window.小M.系统.设置标题栏主题(true)`)
  await 执行(窗口, `document.documentElement.dataset.主题 = '深色'`)
  await 等(500)
  const 深色状态 = await 执行(
    窗口,
    `(() => {
      const 标题 = document.querySelector('.窗口标题栏')
      const 应用 = document.querySelector('.微信聊天应用')
      return {
        标题色: getComputedStyle(标题).backgroundColor,
        应用色: getComputedStyle(应用).backgroundColor,
        文字: getComputedStyle(document.querySelector('.窗口标题文字')).color
      }
    })()`
  )
  await 截图(窗口, '12-深色标题栏.png')
  断言('深色标题栏与应用底色一致', 深色状态.标题色 === 'rgb(30, 30, 30)' && 深色状态.应用色 === 'rgb(30, 30, 30)', JSON.stringify(深色状态))

  // 10) 窄窗口
  窗口.setSize(1000, 680)
  await 等(600)
  const 窄状态原文 = await 执行(
    窗口,
    `JSON.stringify({
      宽度: document.documentElement.clientWidth,
      应用滚动宽: document.querySelector('.应用').scrollWidth,
      权限按钮: Boolean(document.querySelector('.AI权限按钮')),
      发送按钮: Boolean(document.querySelector('.发送按钮')),
      标题宽: document.querySelector('.窗口标题栏').getBoundingClientRect().width
    })`
  )
  const 窄状态 = JSON.parse(窄状态原文)
  await 截图(窗口, '13-窄窗口.png')
  断言('窄窗口无横向溢出且权限与发送仍在', 窄状态.应用滚动宽 <= 窄状态.宽度 + 1 && 窄状态.权限按钮 && 窄状态.发送按钮, JSON.stringify(窄状态))

  console.log('\n=== 界面改版回归 ===')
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
