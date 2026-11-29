/**
 * 第 20 轮本地模型添加方式回归。
 * 运行：npx electron 脚本/本地模型添加方式测试.cjs
 *
 * 使用本地 mock Ollama（随机端口）验证真实界面入口：
 * 自动发现、搜索、已接入去重、单个添加并切换、批量不切换、离线态与窄窗口。
 */
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const { app, BrowserWindow } = require('electron')

const 根 = path.join(__dirname, '..')
const 测试数据 = path.join(根, '验证记录', '本地模型添加第20轮')
const 截图目录 = 测试数据
fs.rmSync(测试数据, { recursive: true, force: true })
fs.mkdirSync(测试数据, { recursive: true })
app.setPath('userData', 测试数据)
app.on('window-all-closed', () => {})

const { 初始化数据库, 关闭数据库 } = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js'))
const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
const 模型仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '模型配置仓库.js'))

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言组 = []

function 断言(名称, 通过, 细节 = '') {
  断言组.push([名称, Boolean(通过), 细节])
}

async function 截图(窗口, 名称) {
  const 图 = await 窗口.webContents.capturePage()
  fs.writeFileSync(path.join(截图目录, 名称), 图.toPNG())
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

async function 设置输入值(窗口, 选择器, 值) {
  return 执行(
    窗口,
    `(() => {
      const 输入 = document.querySelector(${JSON.stringify(选择器)})
      if (!输入) return false
      const 设置 = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      设置.call(输入, ${JSON.stringify(值)})
      输入.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`
  )
}

function 启动假Ollama() {
  const 模型 = [
    {
      name: 'qwen3:8b',
      model: 'qwen3:8b',
      size: 5_200_000_000,
      modified_at: '2026-11-20T08:30:00+08:00',
      details: { family: 'qwen3', parameter_size: '8.2B', quantization_level: 'Q4_K_M' }
    },
    {
      name: 'llama3.2:3b',
      model: 'llama3.2:3b',
      size: 2_100_000_000,
      modified_at: '2026-11-18T12:10:00+08:00',
      details: { family: 'llama', parameter_size: '3.2B', quantization_level: 'Q4_K_M' }
    },
    {
      name: 'deepseek-r1:7b',
      model: 'deepseek-r1:7b',
      size: 4_700_000_000,
      modified_at: '2026-11-19T09:15:00+08:00',
      details: { family: 'qwen2', parameter_size: '7.6B', quantization_level: 'Q4_0' }
    }
  ]
  const 服务 = http.createServer((请求, 响应) => {
    响应.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (请求.url === '/api/version') {
      响应.end(JSON.stringify({ version: '0.12.3' }))
      return
    }
    if (请求.url === '/api/tags') {
      响应.end(JSON.stringify({ models: 模型 }))
      return
    }
    if (请求.url === '/v1/models') {
      响应.end(JSON.stringify({ data: 模型.map((项) => ({ id: 项.name })) }))
      return
    }
    响应.statusCode = 404
    响应.end(JSON.stringify({ error: 'not found' }))
  })
  return new Promise((解决, 拒绝) => {
    服务.once('error', 拒绝)
    服务.listen(0, '127.0.0.1', () => {
      const 地址 = 服务.address()
      解决({ 服务, 地址: `http://127.0.0.1:${地址.port}` })
    })
  })
}

async function 主流程() {
  const { 服务, 地址 } = await 启动假Ollama()
  const 本地模型根 = path.join(测试数据, '本地模型根')
  fs.mkdirSync(本地模型根, { recursive: true })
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
    本地模型服务地址: 地址
  })
  模型仓库.确保模型库()
  // 预置一个已接入的本地模型，验证新入口不会生成重复条目。
  模型仓库.保存模型配置({
    名称: '已接入 Llama 3.2',
    服务商: '本地模型 · Ollama',
    baseUrl: `${地址}/v1`,
    model: 'llama3.2:3b',
    用途: '已接入样例',
    启用: true,
    参与聚合: true,
    模型来源: '本地',
    每日token上限: 2000000,
    每日请求上限: 0,
    apiKey: ''
  })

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
  await 等(1400)

  await 点击文字(窗口, '.顶栏', '设置')
  await 等(500)
  await 点击文字(窗口, '.设置导航', '模型')
  await 等(1000)

  const 卡片状态 = await 执行(
    窗口,
    `(() => {
      const 卡 = document.querySelector('.本地模型卡')
      if (!卡) return { 存在: false }
      const 文本 = (卡.innerText || '')
      return {
        存在: true,
        标题: (卡.querySelector('.卡片标题')?.textContent || '').trim(),
        文本,
        指标: Array.from(卡.querySelectorAll('.本地接入指标卡')).map((项) => (项.innerText || '').trim()),
        有添加按钮: Array.from(卡.querySelectorAll('button')).some((项) => (项.textContent || '').includes('添加本地模型')),
        有旧新增: 文本.includes('新增配置') || 文本.includes('模型文件夹名') || 文本.includes('Ollama 导入名称'),
        有旧路径输入: Boolean(卡.querySelector('.本地模型根路径')),
        有旧文件夹列表: Boolean(卡.querySelector('.本地模型项'))
      }
    })()`
  )
  await 截图(窗口, '01-本地模型接入卡.png')
  断言('模型页显示新的直接接入卡片', 卡片状态.存在 && 卡片状态.标题.includes('直接接入'), JSON.stringify(卡片状态))
  断言(
    '旧的文件夹、GGUF 主文件与导入名入口已移除',
    !卡片状态.有旧新增 && !卡片状态.有旧路径输入 && !卡片状态.有旧文件夹列表,
    JSON.stringify({ 旧新增: 卡片状态.有旧新增, 旧路径: 卡片状态.有旧路径输入, 旧列表: 卡片状态.有旧文件夹列表 })
  )
  断言('自动发现指标显示安装、接入与待接入数量', 卡片状态.有添加按钮 && 卡片状态.指标.length === 4 && 卡片状态.指标[1].includes('3') && 卡片状态.指标[2].includes('1') && 卡片状态.指标[3].includes('2'), JSON.stringify(卡片状态.指标))

  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(700)
  const 弹窗状态 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.本地添加弹窗')
      if (!弹窗) return { 存在: false }
      const 行 = Array.from(弹窗.querySelectorAll('.本地候选行'))
      const 文本 = (弹窗.innerText || '')
      return {
        存在: true,
        角色: 弹窗.getAttribute('role'),
        模态: 弹窗.getAttribute('aria-modal'),
        焦点在弹窗: Boolean(弹窗.contains(document.activeElement)),
        行数: 行.length,
        行文本: 行.map((项) => (项.innerText || '').trim()),
        已接入禁用: 行.filter((项) => (项.innerText || '').includes('已接入')).every((项) => 项.querySelector('input')?.disabled),
        有旧字段: 文本.includes('文件夹名（根目录下的一层）') || 文本.includes('主模型文件') || 文本.includes('Ollama 导入名称'),
        有说明: 文本.includes('不复制模型文件') && 文本.includes('模型仍由 Ollama 管理')
      }
    })()`
  )
  await 截图(窗口, '02-本地模型选择.png')
  断言(
    '新添加弹窗自动列出来自 Ollama 的模型并标记已接入',
    弹窗状态.存在 &&
      弹窗状态.角色 === 'dialog' &&
      弹窗状态.模态 === 'true' &&
      弹窗状态.焦点在弹窗 &&
      弹窗状态.行数 === 3 &&
      弹窗状态.行文本.some((项) => 项.includes('qwen3:8b')) &&
      弹窗状态.行文本.some((项) => 项.includes('deepseek-r1:7b')) &&
      弹窗状态.已接入禁用,
    JSON.stringify(弹窗状态)
  )
  断言('新添加弹窗不再出现旧配置字段', !弹窗状态.有旧字段 && 弹窗状态.有说明, JSON.stringify(弹窗状态))

  await 设置输入值(窗口, '.本地候选搜索', 'qwen3')
  await 等(250)
  const 搜索结果 = await 执行(窗口, `Array.from(document.querySelectorAll('.本地候选行')).map((项) => (项.innerText || '').trim())`)
  断言('搜索只保留匹配模型', 搜索结果.length === 1 && 搜索结果[0].includes('qwen3:8b'), JSON.stringify(搜索结果))
  await 设置输入值(窗口, '.本地候选搜索', '')
  await 等(200)

  const 选择结果 = await 执行(
    窗口,
    `(() => {
      const 行 = Array.from(document.querySelectorAll('.本地候选行')).find((项) => (项.innerText || '').includes('qwen3:8b'))
      if (!行) return { ok: false }
      const 输入 = 行.querySelector('input')
      输入.click()
      return { ok: true, 选中: 行.classList.contains('选中'), 底部: document.querySelector('.本地添加弹窗 .弹窗底')?.innerText || '' }
    })()`
  )
  await 等(250)
  const 选中后 = await 执行(
    窗口,
    `(() => ({
      选中数: document.querySelectorAll('.本地候选行.选中').length,
      切换可用: !document.querySelector('.本地添加切换 input')?.disabled,
      切换勾选: Boolean(document.querySelector('.本地添加切换 input')?.checked),
      主按钮: Array.from(document.querySelectorAll('.本地添加弹窗 .弹窗底 button')).find((项) => (项.textContent || '').includes('添加'))?.textContent.trim() || ''
    }))()`
  )
  await 截图(窗口, '03-选中单个模型.png')
  断言(
    '选中单个模型后可添加且默认添加后切换',
    选择结果.ok && 选中后.选中数 === 1 && 选中后.切换可用 && 选中后.切换勾选 && 选中后.主按钮.includes('1 个模型'),
    JSON.stringify(选中后)
  )

  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.本地添加弹窗 .弹窗底 button')).find((项) => (项.textContent || '').includes('添加')).click()`
  )
  await 等(1400)
  const 首次添加后库 = 模型仓库.读取模型库()
  const 首次设置 = 设置仓库.读取设置()
  const qwen条目 = 首次添加后库.模型列表.find((项) => 项.model === 'qwen3:8b')
  const 弹窗关闭 = await 执行(窗口, `!document.querySelector('.本地添加弹窗')`)
  const 添加后卡片 = await 执行(
    窗口,
    `(() => Array.from(document.querySelectorAll('.本地接入指标卡')).map((项) => (项.innerText || '').trim()))()`
  )
  await 截图(窗口, '04-单模型添加并切换.png')
  断言(
    '单模型添加真实写入模型库并切换当前模型',
    Boolean(qwen条目) &&
      qwen条目.模型来源 === '本地' &&
      qwen条目.baseUrl === `${地址}/v1` &&
      首次设置.model === 'qwen3:8b' &&
      首次设置.baseUrl === `${地址}/v1` &&
      首次添加后库.当前模型id === qwen条目.id,
    JSON.stringify({ 条目: qwen条目, 当前: 首次添加后库.当前模型id, 设置: { model: 首次设置.model, baseUrl: 首次设置.baseUrl } })
  )
  断言('添加成功后弹窗关闭且指标刷新', 弹窗关闭 && 添加后卡片[2]?.includes('2') && 添加后卡片[3]?.includes('1'), JSON.stringify({ 弹窗关闭, 卡片: 添加后卡片 }))

  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(800)
  const 二次弹窗 = await 执行(
    窗口,
    `(() => {
      const 行 = Array.from(document.querySelectorAll('.本地候选行'))
      const qwen = 行.find((项) => (项.innerText || '').includes('qwen3:8b'))
      return {
        行数: 行.length,
        qwen已接入: Boolean(qwen && qwen.classList.contains('已接入')) && Boolean(qwen.querySelector('input')?.disabled),
        已接入数: 行.filter((项) => (项.innerText || '').includes('已接入')).length,
        选中数: document.querySelectorAll('.本地候选行.选中').length
      }
    })()`
  )
  断言('重新打开不会重复添加已接入模型', 二次弹窗.行数 === 3 && 二次弹窗.qwen已接入 && 二次弹窗.已接入数 === 2 && 二次弹窗.选中数 === 0, JSON.stringify(二次弹窗))

  // 第二个未接入模型：关闭“添加后切换”，验证批量/可选切换语义。
  await 执行(
    窗口,
    `(() => {
      const 行 = Array.from(document.querySelectorAll('.本地候选行')).find((项) => (项.innerText || '').includes('deepseek-r1:7b'))
      行?.querySelector('input')?.click()
      const 切换 = document.querySelector('.本地添加切换 input')
      if (切换 && !切换.disabled && 切换.checked) 切换.click()
      return true
    })()`
  )
  await 等(250)
  await 执行(
    窗口,
    `Array.from(document.querySelectorAll('.本地添加弹窗 .弹窗底 button')).find((项) => (项.textContent || '').includes('添加')).click()`
  )
  await 等(1200)
  const 二次库 = 模型仓库.读取模型库()
  const 二次设置 = 设置仓库.读取设置()
  const deepseek = 二次库.模型列表.find((项) => 项.model === 'deepseek-r1:7b')
  断言(
    '关闭“添加后切换”时只新增模型、不改当前模型',
    Boolean(deepseek) && 二次库.当前模型id === qwen条目.id && 二次设置.model === 'qwen3:8b',
    JSON.stringify({ deepseek: deepseek, 当前: 二次库.当前模型id, 设置模型: 二次设置.model })
  )
  const 目录文件 = fs.readdirSync(本地模型根)
  断言('新入口不复制、不创建本地模型文件夹', 目录文件.length === 0, JSON.stringify(目录文件))

  // 深色主题：候选行、已接入、底部操作必须仍可读。
  await 执行(窗口, `document.documentElement.dataset.主题 = '深色'`)
  await 等(300)
  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(500)
  const 深色状态 = await 执行(
    窗口,
    `(() => {
      const 解析 = (颜色) => (颜色.match(/\\d+/g) || []).slice(0, 3).map(Number)
      const 亮度 = (颜色) => 解析(颜色).reduce((和, 值) => 和 + 值, 0)
      const 弹窗 = document.querySelector('.本地添加弹窗')
      const 行 = document.querySelector('.本地候选行')
      const 已接入 = document.querySelector('.本地候选行.已接入')
      return {
        弹窗背景: getComputedStyle(弹窗).backgroundColor,
        弹窗文字: getComputedStyle(弹窗).color,
        行背景: 行 ? getComputedStyle(行).backgroundColor : '',
        行文字: 行 ? getComputedStyle(行).color : '',
        已接入背景: 已接入 ? getComputedStyle(已接入).backgroundColor : '',
        对比差: 行 ? Math.abs(亮度(getComputedStyle(行).backgroundColor) - 亮度(getComputedStyle(行).color)) : 0,
        弹窗对比差: Math.abs(亮度(getComputedStyle(弹窗).backgroundColor) - 亮度(getComputedStyle(弹窗).color))
      }
    })()`
  )
  await 截图(窗口, '07-深色添加弹窗.png')
  断言(
    '深色主题下候选列表与弹窗文字保持可读',
    深色状态.行文字 !== 深色状态.行背景 && 深色状态.对比差 > 150 && 深色状态.弹窗对比差 > 150,
    JSON.stringify(深色状态)
  )
  await 按Esc(窗口)
  await 执行(窗口, `document.documentElement.dataset.主题 = '浅色'`)
  await 等(300)

  // 离线态：关闭 mock 服务后刷新，必须快速进入未连接状态。
  服务.close()
  服务.closeAllConnections?.()
  await 等(200)
  await 点击文字(窗口, '.本地模型卡', '刷新检测')
  await 等(1200)
  const 离线卡片 = await 执行(
    窗口,
    `(() => {
      const 卡 = document.querySelector('.本地模型卡')
      return {
        文本: (卡?.innerText || ''),
        指标: Array.from(卡?.querySelectorAll('.本地接入指标卡') || []).map((项) => (项.innerText || '').trim()),
        离线提示: Boolean(卡 && Array.from(卡.querySelectorAll('.提示条')).some((项) => (项.textContent || '').includes('暂不可用')))
      }
    })()`
  )
  await 截图(窗口, '05-离线态.png')
  断言(
    'Ollama 离线时明确提示且不残留旧候选',
    离线卡片.离线提示 && 离线卡片.文本.includes('Ollama 未运行') && 离线卡片.指标[2]?.includes('3') && 离线卡片.指标[3]?.includes('0'),
    JSON.stringify({ 离线提示: 离线卡片.离线提示, 指标: 离线卡片.指标, 片段: 离线卡片.文本.slice(0, 120) })
  )
  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(400)
  const 离线弹窗 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.本地添加弹窗')
      const 文本 = 弹窗?.innerText || ''
      return { 存在: Boolean(弹窗), 有未连接: 文本.includes('Ollama 未连接') || 文本.includes('无法读取本机 Ollama') }
    })()`
  )
  断言('离线时仍可打开弹窗并显示恢复路径', 离线弹窗.存在 && 离线弹窗.有未连接, JSON.stringify(离线弹窗))
  await 按Esc(窗口)

  窗口.setSize(1000, 680)
  await 等(500)
  await 点击文字(窗口, '.本地模型卡', '添加本地模型')
  await 等(400)
  const 窄状态 = await 执行(
    窗口,
    `(() => {
      const 弹窗 = document.querySelector('.本地添加弹窗')
      const 内容 = document.querySelector('.本地添加正文')
      return {
        宽度: document.documentElement.clientWidth,
        视口溢出: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        弹窗宽: 弹窗 ? Math.round(弹窗.getBoundingClientRect().width) : 0,
        弹窗溢出: 弹窗 ? 弹窗.scrollWidth > 弹窗.clientWidth + 1 : true,
        正文溢出: 内容 ? 内容.scrollWidth > 内容.clientWidth + 1 : true
      }
    })()`
  )
  await 截图(窗口, '06-窄窗口添加弹窗.png')
  断言(
    '窄窗口添加弹窗不横向溢出且内容可达',
    窄状态.弹窗宽 > 0 && 窄状态.弹窗宽 <= 窄状态.宽度 - 20 && !窄状态.视口溢出 && !窄状态.弹窗溢出 && !窄状态.正文溢出,
    JSON.stringify(窄状态)
  )

  console.log('\n=== 本地模型添加方式回归 ===')
  for (const [名称, 通过, 细节] of 断言组) console.log((通过 ? '✅ ' : '❌ ') + 名称 + ' —— ' + 细节)
  const 通过数 = 断言组.filter((项) => 项[1]).length
  console.log(`\n=== ${通过数}/${断言组.length} 通过 ===`)
  console.log('截图与测试数据：' + 测试数据)
  if (通过数 !== 断言组.length) process.exitCode = 1
  窗口.destroy()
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
