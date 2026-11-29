/**
 * 新壳（批 A）视觉巡检：对话 / 悬赏 / 设置 三张图。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-new-shell.js
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
if (typeof app.setAppPath === 'function') app.setAppPath(根)
const 输出 = path.join(os.tmpdir(), 'xiaom-new-shell')
const 临时 = path.join(os.tmpdir(), 'xiaom-new-shell-data')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 等到 = async (检查, 次数 = 10, 间隔 = 800) => {
  for (let 序 = 0; 序 < 次数; 序 += 1) {
    if (await 检查()) return true
    await 等(间隔)
  }
  return false
}
let 停定时调度 = null
let 巡检常驻进程号 = 0

for (const 目录 of [输出]) {
  if (fs.existsSync(目录)) fs.rmSync(目录, { recursive: true, force: true })
  fs.mkdirSync(目录, { recursive: true })
}
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
  try {
    const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
    注册IPC()
    const { 绑定主窗口 } = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
    const 窗 = new BrowserWindow({
      show: false,
      width: 1440,
      height: 900,
      webPreferences: {
        preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    绑定主窗口(窗)
    await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
    await 等(4000)

    const 截图 = async (名称) => {
      const 图 = await 窗.webContents.capturePage()
      fs.writeFileSync(path.join(输出, `${名称}.png`), 图.toPNG())
      console.log('截图 ' + 名称)
    }

    await 截图('对话-空态')

    // 工具卡与产物栏：用真实聊天事件通道注入一条工具调用（无模型端点，只验界面）
    const 事件总 = require(path.join(根, 'dist-main', '主进程', '事件总线.js'))
    const 会id = await 窗.webContents.executeJavaScript(`(async () => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').includes('新建对话'))
      按钮 && 按钮.click()
      await new Promise((r) => setTimeout(r, 600))
      const 列表 = await window.小M.会话.列表()
      return 列表[0] ? 列表[0].id : ''
    })()`)
    事件总.广播('聊天:事件', {
      type: '工具开始',
      conversationId: 会id,
      callId: '演示_1',
      tool: 'fetch_url',
      args: '{"url":"https://httpbin.org/delay/2","maxChars":4000}'
    })
    await 等(500)
    事件总.广播('聊天:事件', {
      type: '工具结束',
      conversationId: 会id,
      callId: '演示_1',
      tool: 'fetch_url',
      ok: true,
      result:
        'HTTP 200 · 2.7s\n\n' +
        JSON.stringify({ args: { maxChars: '4000', url: 'https://httpbin.org/delay/2' }, headers: { Host: 'httpbin.org' }, origin: '203.0.113.7', url: 'https://httpbin.org/delay/2' }, null, 2)
    })
    await 等(500)
    await 窗.webContents.executeJavaScript(`(() => {
      const 头 = document.querySelector('.x-工具卡头')
      头 && 头.click()
      return 1
    })()`)
    await 等(300)
    console.log(
      '工具卡检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 卡 = document.querySelectorAll('.x-工具卡')
          const 体 = document.querySelector('.x-工具卡体')
          return 卡.length + ' 张卡，展开=' + Boolean(体) + '，态=' + (卡[0] ? (卡[0].querySelector('.x-工具卡态') || {}).textContent : '无')
        })()`))
    )
    await 截图('对话-工具卡')

    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = document.querySelector('.x-产物入口')
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(300)
    await 窗.webContents.executeJavaScript(`(() => {
      const 项 = document.querySelector('.x-产物项')
      项 && 项.click()
      return 1
    })()`)
    await 等(300)
    console.log(
      '产物检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 栏 = document.querySelector('.x-产物栏')
          const 项 = document.querySelectorAll('.x-产物项')
          return (栏 ? '栏已开' : '栏没开') + '，' + 项.length + ' 项，全文=' + Boolean(document.querySelector('.x-产物全文'))
        })()`))
    )
    await 截图('对话-产物')
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-产物头 .x-按钮')][0]
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(200)

    // 历史工具卡：往当前会话写真实的 assistant(toolCalls) + tool 结果消息，再切走切回触发重载
    const 消息仓 = require(path.join(根, 'dist-main', '主进程', '数据层', '消息仓库.js'))
    消息仓.追加消息({ id: '历史_用户', conversationId: 会id, role: 'user', content: '帮我看一下 README 和工作区里有什么' })
    消息仓.追加消息({
      id: '历史_助手',
      conversationId: 会id,
      role: 'assistant',
      content: '我先读 README，再列一下工作区。',
      toolCalls: [
        { id: '历史_调用1', name: 'read_file', arguments: '{"path":"README.md"}' },
        { id: '历史_调用2', name: 'list_directory', arguments: '{"path":"."}' }
      ]
    })
    消息仓.追加消息({
      conversationId: 会id,
      role: 'tool',
      content: '# 神识\n\n本地单机 AI 助手。',
      toolCallId: '历史_调用1',
      toolName: 'read_file'
    })
    消息仓.追加消息({
      conversationId: 会id,
      role: 'tool',
      content: 'README.md\npackage.json\nsrc/',
      toolCallId: '历史_调用2',
      toolName: 'list_directory'
    })
    await 窗.webContents.executeJavaScript(`(async () => {
      const 项 = [...document.querySelectorAll('.x-会话项')]
      if (项.length > 1) {
        项[1].click()
        await new Promise((r) => setTimeout(r, 400))
      }
      const 第一 = document.querySelector('.x-会话项')
      第一 && 第一.click()
      await new Promise((r) => setTimeout(r, 900))
      return 1
    })()`)
    console.log(
      '历史工具卡检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 组 = document.querySelectorAll('.x-工具组')
          const 卡 = document.querySelectorAll('.x-工具组 .x-工具卡')
          return 组.length + ' 组，' + 卡.length + ' 张卡，' +
            [...卡].map((项) => (项.querySelector('.x-工具卡名') || {}).textContent + ':' + (项.querySelector('.x-工具卡态') || {}).textContent).join(' ')
        })()`))
    )
    await 截图('对话-历史工具卡')

    // 三件高频工具：主进程真实执行，再把真实结果推成对话里的工具卡
    const 注册工具 = require(path.join(根, 'dist-main', '主进程', '工具', '注册.js'))
    const 设置仓 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
    const 进程数据目录 = path.join(临时, '自检')
    const 工作区 = path.join(进程数据目录, '自检工作区')
    fs.mkdirSync(工作区, { recursive: true })
    const 工ctx = {
      conversationId: 会id,
      设置: 设置仓.读取设置(),
      工作目录: 工作区,
      权限: '高权限',
      请求确认: async () => true
    }
    const 三件 = [
      { callId: '演示_写', tool: 'write_file', args: { path: '工具体检.txt', content: '写文件已跑通' } },
      { callId: '演示_命令', tool: 'run_command', args: { command: 'echo 工具链OK', timeoutMs: 30000 } },
      { callId: '演示_通知', tool: 'notify_user', args: { title: '神识自检', body: '写文件与执行命令已跑通' } }
    ]
    for (const 件 of 三件) {
      事件总.广播('聊天:事件', {
        type: '工具开始',
        conversationId: 会id,
        callId: 件.callId,
        tool: 件.tool,
        args: JSON.stringify(件.args)
      })
      const 结果 = await 注册工具.执行工具(件.tool, JSON.stringify(件.args), 工ctx)
      事件总.广播('聊天:事件', {
        type: '工具结束',
        conversationId: 会id,
        callId: 件.callId,
        tool: 件.tool,
        ok: 结果.ok,
        result: 结果.content,
        ms: 20
      })
      console.log(`三工具：${件.tool} ok=${结果.ok} · ${结果.content.slice(0, 80).replace(/\n/g, ' ')}`)
    }
    await 等(600)
    console.log(
      '三工具卡检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 卡 = [...document.querySelectorAll('.x-工具卡')]
          return 卡.map((项) => (项.querySelector('.x-工具卡名') || {}).textContent + ':' + (项.querySelector('.x-工具卡态') || {}).textContent).join(' | ')
        })()`))
    )
    await 窗.webContents.executeJavaScript(`(() => {
      const 卡 = [...document.querySelectorAll('.x-工具卡')].filter((项) =>
        /write_file|run_command|notify_user/.test((项.querySelector('.x-工具卡名') || {}).textContent || '')
      )
      for (const 项 of 卡) {
        const 头 = 项.querySelector('.x-工具卡头')
        头 && 头.click()
      }
      const 末 = 卡[卡.length - 1]
      末 && 末.scrollIntoView({ block: 'center' })
      return 卡.length
    })()`)
    await 等(400)
    await 截图('对话-三工具')

    // 推理条：广播路由/折叠/缓存事件，验证对话里能看见本机推理动作（真实路由由 test-reasoning.js 25/25 验证）
    for (const 说明 of [
      { 标签: '路由', 说明: '轻量路由 → mock-tiny（短问句、无工具意图）' },
      { 标签: '折叠', 说明: '上下文折叠：12 条较早消息 → 约 668 tokens（18432 → 9210 tokens）' },
      { 标签: '缓存', 说明: '折叠缓存命中：复用本机摘要，未重新抽取' }
    ]) {
      事件总.广播('聊天:事件', { type: '推理', conversationId: 会id, ...说明 })
    }
    await 等(300)
    console.log(
      '推理条检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 条 = document.querySelector('.x-推理条')
          const 行 = [...document.querySelectorAll('.x-推理条项')].map((项) => (项.textContent || '').trim())
          return JSON.stringify({ 有: Boolean(条), 行 })
        })()`))
    )
    await 截图('对话-推理')

    // 知识库：直接索引一个临时文件夹（走真实解析与入库），再打开设置看列表
    const 资料 = path.join(进程数据目录, '自检资料夹')
    fs.mkdirSync(资料, { recursive: true })
    fs.writeFileSync(path.join(资料, '神识说明.md'), '# 神识\n\n本地单机 AI 助手，支持工具调用与编排。\n')
    fs.writeFileSync(path.join(资料, '笔记.txt'), '文件夹自动索引会把文本切片后写入知识库。')
    const 索引 = await 窗.webContents.executeJavaScript(`window.小M.知识库.索引文件夹(${JSON.stringify(资料)})`)
    console.log('知识库索引：' + JSON.stringify({ 扫描: 索引.扫描, 入库: 索引.入库, 块数: 索引.块数 }))
    // 载入两个仅供巡检界面的云端模型，让「轻量模型」下拉有真实候选（地址不可达，不做请求）
    const 巡检模型 = await 窗.webContents.executeJavaScript(`(async () => {
      await window.小M.模型库.保存({ 名称: '巡检-主模型', 服务商: '巡检', baseUrl: 'http://127.0.0.1:9/v1', model: 'poc-main', apiKey: 'poc', 启用: true })
      await window.小M.模型库.保存({ 名称: '巡检-轻量', 服务商: '巡检', baseUrl: 'http://127.0.0.1:9/v1', model: 'poc-tiny', apiKey: 'poc', 启用: true })
      const 概览 = await window.小M.模型库.概览()
      return 概览.模型列表.filter((项) => 项.启用).length
    })()`)
    console.log('巡检模型数：' + 巡检模型)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').trim() === '设置')
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(700)
    console.log(
      '知识库列表检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 行 = [...document.querySelectorAll('.x-知识列 .x-知识行')]
          return 行.map((项) => 项.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')
        })()`))
    )
    await 截图('设置-知识库')

    // 推理体验：折叠 / 缓存 / 轻量路由设置区
    await 窗.webContents.executeJavaScript(`(() => {
      const 块 = [...document.querySelectorAll('.x-抽屉 .x-字段名')].find((项) => (项.textContent || '').includes('推理体验'))
      块 && 块.scrollIntoView({ block: 'start' })
      return 1
    })()`)
    await 等(300)
    console.log(
      '推理设置检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 开关 = [...document.querySelectorAll('.x-抽屉 .x-开关行 .x-开关')].map((项) => ({
            名: 项.getAttribute('aria-label'),
            开: 项.getAttribute('data-开')
          }))
          const 轻 = document.querySelector('.x-抽屉 select[aria-label="轻量模型"]')
          return JSON.stringify({ 开关: 开关.filter((项) => ['上下文折叠', '推理缓存', '小模型先答'].includes(项.名)), 轻量模型: 轻 ? 轻.options.length : 0 })
        })()`))
    )
    await 截图('设置-推理')

    // 运行可观测：像真实应用一样启动前台调度，种一条定时任务（不会到期），再看设置里的运行环境卡
    停定时调度 = require(path.join(根, 'dist-main', '主进程', '定时', '定时执行器.js')).启动定时调度()
    await 等(1800)
    const 观测准备 = await 窗.webContents.executeJavaScript(`(async () => {
      const 任务 = await window.小M.定时.保存({
        标题: '巡检·晨间简报', 提示词: '巡检占位，不触发模型', 重复: '每天', 时间: '08:30', 能力: '只读', 启用: true
      })
      await new Promise((r) => setTimeout(r, 1200))
      const [概览, 沙箱] = await Promise.all([window.小M.定时.概览(), window.小M.沙箱.状态()])
      return JSON.stringify({
        任务: 任务.标题,
        下次: 任务.下次运行,
        调度: 概览.调度,
        常驻: 概览.后台执行器 && { 运行中: 概览.后台执行器.运行中, 进程号: 概览.后台执行器.进程号 },
        任务观测: 概览.任务观测,
        沙箱: 沙箱 && { 操作系统沙箱: 沙箱.操作系统沙箱, 启动器已就绪: 沙箱.启动器已就绪, 最近: 沙箱.最近运行 }
      })
    })()`)
    console.log('运行观测准备：' + 观测准备)
    await 窗.webContents.executeJavaScript(`(() => {
      const 刷 = document.querySelector('.x-抽屉 .x-运行卡 .x-按钮')
      刷 && 刷.click()
      return 1
    })()`)
    await 等(800)
    // 真实点一次「启动常驻」：走 IPC，后台拉起 Node 守护，再刷新看运行状态与日志尾部
    const 拉起常驻 = await 窗.webContents.executeJavaScript(`window.小M.定时.启动常驻()`)
    console.log('启动常驻：' + JSON.stringify(拉起常驻))
    await 等(1600)
    const 常驻快照 = await 窗.webContents.executeJavaScript(`(async () => {
      const 概 = await window.小M.定时.概览()
      window.__pocDaemonPid = 概.后台执行器.进程号
      return JSON.stringify({ 运行中: 概.后台执行器.运行中, 进程号: 概.后台执行器.进程号, 日志: 概.后台执行器.日志尾部.slice(-3) })
    })()`)
    巡检常驻进程号 = await 窗.webContents.executeJavaScript(`window.__pocDaemonPid || 0`)
    console.log('常驻快照：' + 常驻快照)
    await 窗.webContents.executeJavaScript(`(() => {
      const 刷 = document.querySelector('.x-抽屉 .x-运行卡 .x-按钮')
      刷 && 刷.click()
      return 1
    })()`)
    await 等(800)
    await 窗.webContents.executeJavaScript(`(() => {
      const 块 = [...document.querySelectorAll('.x-抽屉 .x-字段名')].find((项) => (项.textContent || '').includes('运行环境'))
      块 && 块.scrollIntoView({ block: 'start' })
      return 1
    })()`)
    await 等(400)
    console.log(
      '运行环境卡检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 卡 = [...document.querySelectorAll('.x-抽屉 .x-运行卡')].map((项) => 项.textContent.replace(/\\s+/g, ' ').trim())
          return JSON.stringify({ 卡数: 卡.length, 摘要: 卡.map((项) => 项.slice(0, 120)) })
        })()`))
    )
    await 截图('设置-运行环境')

    // 批 L：从设置里打开任务管理，用界面新建 → 停用 → 启用 → 立即运行失败 → 删除
    const 任务标题 = '巡检·批L任务'
    const 任务提示 = '巡检占位：只验证任务执行失败路径，不请求真实模型'
    await 窗.webContents.executeJavaScript(`(() => {
      const 钮 = [...document.querySelectorAll('.x-抽屉 button')].find((项) => (项.textContent || '').trim() === '管理任务')
      钮 && 钮.click()
      return Boolean(钮)
    })()`)
    await 等(600)
    console.log(
      '任务面板打开：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 板 = document.querySelector('.x-定时面板')
          return JSON.stringify({ 开: Boolean(板), 条目: document.querySelectorAll('.x-定时条目').length })
        })()`))
    )
    await 窗.webContents.executeJavaScript(`(() => {
      const 新 = [...document.querySelectorAll('.x-定时头钮 button')].find((项) => (项.textContent || '').trim() === '新建')
      新 && 新.click()
      return Boolean(新)
    })()`)
    await 等(250)
    const 填表 = await 窗.webContents.executeJavaScript(`(() => {
      const 题 = document.querySelector('.x-定时右 .x-定时字段 input.x-输入小')
      const 词 = document.querySelector('.x-定时右 textarea.x-定时提示词')
      if (!题 || !词) return '缺少标题或提示词输入框'
      const 原 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      原.set.call(题, ${JSON.stringify(任务标题)})
      题.dispatchEvent(new Event('input', { bubbles: true }))
      const 原域 = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
      原域.set.call(词, ${JSON.stringify(任务提示)})
      词.dispatchEvent(new Event('input', { bubbles: true }))
      const 时 = document.querySelector('.x-定时右 input[type="time"]')
      if (时) {
        原.set.call(时, '08:30')
        时.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const 能力 = document.querySelectorAll('.x-定时右 .x-定时字段 select')[1]
      if (能力) {
        能力.value = '对话'
        能力.dispatchEvent(new Event('change', { bubbles: true }))
      }
      return JSON.stringify({ 标题: 题.value, 时间: 时 ? 时.value : '', 能力: 能力 ? 能力.value : '' })
    })()`)
    console.log('填表：' + 填表)
    await 窗.webContents.executeJavaScript(`(() => {
      const 存 = [...document.querySelectorAll('.x-定时脚 button')].find((项) => (项.textContent || '').trim() === '保存')
      存 && 存.click()
      return Boolean(存)
    })()`)
    const 已保存 = await 等到(
      async () =>
        String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时列表') ? document.querySelector('.x-定时列表').textContent : ''`)
        ).includes(任务标题),
      14,
      800
    )
    console.log('界面保存完成：' + 已保存)
    console.log(
      '任务面板状态：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 板 = document.querySelector('.x-定时面板')
          const 选 = document.querySelector('.x-定时条目[data-选="是"]')
          return JSON.stringify({
            条目: document.querySelectorAll('.x-定时条目').length,
            选中: 选 ? 选.textContent.replace(/\\s+/g, ' ').trim() : '',
            提示: (document.querySelector('.x-定时提示') || {}).textContent || '',
            下次: [...document.querySelectorAll('.x-定时条目')].map((项) => 项.textContent.replace(/\\s+/g, ' ').trim())
          })
        })()`))
    )
    await 截图('定时-管理')

    // 编辑：把时间改成 09:45，保存后列表和下次运行都要跟着变
    await 窗.webContents.executeJavaScript(`(() => {
      const 时 = document.querySelector('.x-定时右 input[type="time"]')
      if (!时) return false
      const 原 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      原.set.call(时, '09:45')
      时.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await 窗.webContents.executeJavaScript(`(() => {
      const 存 = [...document.querySelectorAll('.x-定时脚 button')].find((项) => (项.textContent || '').trim() === '保存')
      存 && 存.click()
      return Boolean(存)
    })()`)
    const 编辑保存 = await 等到(
      async () =>
        String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时条目[data-选="是"]') ? document.querySelector('.x-定时条目[data-选="是"]').textContent : ''`)
        ).includes('09:45'),
      14,
      800
    )
    console.log('编辑保存生效：' + 编辑保存)

    // 停用：点条目里的开关，等列表出现「已停用」
    await 窗.webContents.executeJavaScript(`(() => {
      const 关 = document.querySelector('.x-定时条目[data-选="是"] .x-开关')
      关 && 关.click()
      return Boolean(关)
    })()`)
    const 已停用 = await 等到(
      async () =>
        String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时条目[data-选="是"]') ? document.querySelector('.x-定时条目[data-选="是"]').textContent : ''`)
        ).includes('已停用'),
      12,
      700
    )
    console.log('停用生效：' + 已停用)
    await 截图('定时-停用')

    // 重新启用
    await 窗.webContents.executeJavaScript(`(() => {
      const 关 = document.querySelector('.x-定时条目[data-选="是"] .x-开关')
      关 && 关.click()
      return Boolean(关)
    })()`)
    const 已启用 = await 等到(
      async () =>
        String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时条目[data-选="是"]') ? document.querySelector('.x-定时条目[data-选="是"]').textContent : ''`)
        ).includes('下次'),
      12,
      700
    )
    console.log('重新启用：' + 已启用)

    // 立即运行：把临时数据里的模型指向必然拒绝连接的地址，验证失败如实显示
    await 窗.webContents.executeJavaScript(`(async () => {
      const 现 = await window.小M.设置.读取()
      const 新 = await window.小M.设置.保存({
        ...现,
        当前模型运行器: 'openai', 自有网关启用: false,
        baseUrl: 'http://127.0.0.1:9/v1', modelPath: '', model: 'poc-unreachable', apiKey: 'poc'
      })
      return JSON.stringify({ 运行器: 新.当前模型运行器, 地址: 新.baseUrl })
    })()`)
    await 窗.webContents.executeJavaScript(`(() => {
      const 跑 = [...document.querySelectorAll('.x-定时脚 button')].find((项) => (项.textContent || '').trim() === '立即运行')
      跑 && 跑.click()
      return Boolean(跑)
    })()`)
    const 运行失败 = await 等到(
      async () => {
        const 提示 = String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时提示') ? document.querySelector('.x-定时提示').textContent : ''`)
        )
        const 条目 = String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时条目[data-选="是"]') ? document.querySelector('.x-定时条目[data-选="是"]').textContent : ''`)
        )
        return 提示.includes('失败') && 条目.includes('失败')
      },
      18,
      800
    )
    console.log('立即运行失败显示：' + 运行失败)
    console.log(
      '运行后任务：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 选 = document.querySelector('.x-定时条目[data-选="是"]')
          return JSON.stringify({
            条目: 选 ? 选.textContent.replace(/\\s+/g, ' ').trim() : '',
            提示: (document.querySelector('.x-定时提示') || {}).textContent || ''
          })
        })()`))
    )
    await 截图('定时-运行失败')

    // 删除：两次点击确认，列表里必须消失
    await 窗.webContents.executeJavaScript(`(() => {
      const 删 = [...document.querySelectorAll('.x-定时脚 button')].find((项) => (项.textContent || '').trim() === '删除')
      删 && 删.click()
      return Boolean(删)
    })()`)
    await 等(200)
    await 窗.webContents.executeJavaScript(`(() => {
      const 删 = [...document.querySelectorAll('.x-定时脚 button')].find((项) => (项.textContent || '').trim() === '确认删除')
      删 && 删.click()
      return Boolean(删)
    })()`)
    const 已删除 = await 等到(
      async () =>
        !String(
          await 窗.webContents.executeJavaScript(`document.querySelector('.x-定时列表') ? document.querySelector('.x-定时列表').textContent : ''`)
        ).includes(任务标题),
      12,
      700
    )
    console.log('界面删除完成：' + 已删除)
    await 窗.webContents.executeJavaScript(`(() => {
      const 关 = [...document.querySelectorAll('.x-定时头钮 button')].find((项) => (项.textContent || '').trim() === '关闭')
      关 && 关.click()
      return Boolean(关)
    })()`)
    await 等(500)

    // MCP 主机：写入一台本机 mock 服务器（Electron 自带 Node 运行），真实连接后看状态与工具
    const mcp脚本 = path.join(根, 'docs', 'audit', 'mock-mcp-server.js')
    const mcp设置 = await 窗.webContents.executeJavaScript(`(async () => {
      const 现 = await window.小M.设置.读取()
      const 配 = ${JSON.stringify(
        JSON.stringify({
          servers: [
            {
              名称: 'probe',
              传输: 'stdio',
              命令: process.execPath,
              参数: [mcp脚本],
              环境变量: { ELECTRON_RUN_AS_NODE: '1' },
              启用: true
            }
          ]
        })
      )}
      const 新 = await window.小M.设置.保存({
        推理MCP配置: 配,
        推理MCP启用: true,
        开放爪: { ...现.开放爪, 权限: { ...现.开放爪.权限, MCP服务器: true }, 沙盒: { ...现.开放爪.沙盒, 操作系统沙箱: false } }
      })
      const 状态 = await window.小M.MCP.重载()
      return JSON.stringify({ 开: 新.推理MCP启用, 已连接: 状态.已连接, 工具: 状态.工具.map((项) => 项.名称), 错误: 状态.最近错误 })
    })()`)
    console.log('MCP 主机：' + mcp设置)
    // 设置抽屉是在 MCP 配置写入前打开的，关掉重开让它按新配置重新装载列表
    await 窗.webContents.executeJavaScript(`(() => {
      const 关 = document.querySelector('.x-抽屉标题 .x-按钮')
      关 && 关.click()
      return 1
    })()`)
    await 等(300)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-导航按钮')].find((项) => (项.textContent || '').trim() === '设置')
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(900)
    await 等(400)
    await 窗.webContents.executeJavaScript(`(() => {
      const 块 = [...document.querySelectorAll('.x-抽屉 .x-字段名')].find((项) => (项.textContent || '').includes('MCP 主机'))
      块 && 块.scrollIntoView({ block: 'start' })
      return 1
    })()`)
    await 等(400)
    console.log(
      'MCP 面板检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 行 = [...document.querySelectorAll('.x-MCP块')].map((项) => 项.textContent.replace(/\\s+/g, ' ').trim())
          const 工 = [...document.querySelectorAll('.x-MCP工具 .x-徽标')].map((项) => (项.textContent || '').trim())
          return JSON.stringify({ 行, 工 })
        })()`))
    )
    await 截图('设置-MCP')

    // 逐工具授权：用界面下拉把 probe__echo 改成拒绝，再读回设置确认持久化
    await 窗.webContents.executeJavaScript(`(() => {
      const 列 = [...document.querySelectorAll('.x-抽屉 .x-字段名')].find((项) => (项.textContent || '').includes('逐工具授权'))
      列 && 列.scrollIntoView({ block: 'start' })
      return 1
    })()`)
    await 等(300)
    const 授权改 = await 窗.webContents.executeJavaScript(`(async () => {
      const 选 = [...document.querySelectorAll('.x-授权行')].find((项) => (项.querySelector('.x-授权名') || {}).textContent === 'probe__echo')
      const 框 = 选 && 选.querySelector('select')
      if (!框) return '找不到 probe__echo 下拉'
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
      原型.set.call(框, '拒绝')
      框.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 500))
      const 设置 = await window.小M.设置.读取()
      return '设置值=' + 设置.工具授权['probe__echo'] + ' 行=' + 选.textContent.replace(/\\s+/g, ' ').trim()
    })()`)
    console.log('授权界面改写：' + 授权改)
    await 窗.webContents.executeJavaScript(`(() => {
      const 框 = document.querySelector('.x-抽屉 input[placeholder*="筛选工具名"]')
      if (!框) return 0
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      原型.set.call(框, 'probe__')
      框.dispatchEvent(new Event('input', { bubbles: true }))
      return 1
    })()`)
    await 等(300)
    await 截图('设置-授权')

    // 审批条：先「允许这一次」，再同类别点「本会话都允许」，第三次应自动放行且不再弹条
    const 确认管理 = require(path.join(根, 'dist-main', '主进程', '确认管理.js'))
    const 单次结果 = 确认管理.请求确认({
      title: '允许写入工作区文件？',
      detail: '工具 write_file 准备写入 1 个文件，这是本次的唯一副作用。',
      risk: '会覆盖已有内容，原文件会被备份',
      kind: 'file',
      类别: 'write_file',
      路径: ['C:\\Users\\Administrator\\Documents\\小M工作区\\演示.txt']
    })
    await 等(700)
    await 截图('对话-审批')
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-审批钮 .x-按钮')].find((项) => (项.textContent || '').includes('允许这一次'))
      按钮 && 按钮.click()
      return 1
    })()`)
    console.log('审批单次：界面允许这一次后主进程收到=' + (await 单次结果))

    const 会话结果 = 确认管理.请求确认({
      title: '允许写入工作区文件？',
      detail: '同一类操作再来一次，这次选「本会话都允许」。',
      risk: '会覆盖已有内容，原文件会被备份',
      kind: 'file',
      类别: 'write_file',
      路径: ['C:\\Users\\Administrator\\Documents\\小M工作区\\演示2.txt']
    })
    await 等(600)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-审批钮 .x-按钮')].find((项) => (项.textContent || '').includes('本会话'))
      按钮 && 按钮.click()
      return 1
    })()`)
    console.log('审批会话：界面允许本会话后主进程收到=' + (await 会话结果))
    const 自动结果 = 确认管理.请求确认({
      title: '允许写入工作区文件？',
      detail: '第三次不应再弹条。',
      risk: '会覆盖已有内容，原文件会被备份',
      kind: 'file',
      类别: 'write_file',
      路径: ['C:\\Users\\Administrator\\Documents\\小M工作区\\演示3.txt']
    })
    console.log('审批记忆：第三次自动=' + (await 自动结果) + ' 快照=' + JSON.stringify(确认管理.本会话允许快照()))
    await 等(300)

    // 造悬赏与运行记录做视觉样本（只写临时库）：两单已通过、一单驳回、一单待验收
    const 仓 = require(path.join(根, 'dist-main', '主进程', '编排', '仓库.js'))
    const 悬赏模块 = require(path.join(根, 'dist-main', '主进程', '编排', '悬赏.js'))
    const 库 = require(path.join(根, 'dist-main', '主进程', '数据层', '数据库.js')).获取数据库()
    const 造运行 = (id, 节点们, 时长) => {
      const 开始 = Date.now() - 时长
      仓.新建运行({ id, 定义id: '自检闭环', 定义名: '自检闭环', 来源: '自检派单' })
      仓.更新运行(id, {
        状态: '已完成',
        节点结果: 节点们,
        日志: [],
        结束时间: 开始 + 时长
      })
      库.prepare('UPDATE 编排运行 SET 开始时间 = ? WHERE id = ?').run(开始, id)
    }
    const 造单 = (id, 标题, 目标, 运行id) => {
      仓.插入悬赏({ id, 标题, 目标, 验收标准: '能被一条检查验证', 赏格: 3, 赏格依据: '派单预估：图 2 个节点，基础 1 = 3；通过验收后按真实运行复核', 来源: '自检派单' })
      仓.更新悬赏(id, { 状态: '待验收', 运行id, 产物: '方案：先定位断点，再补可见状态。' })
    }
    造运行('demo_run_1', [
      { id: '诊断', 状态: '已完成', 输出: '断点定位完成', 耗时毫秒: 1800 },
      { id: '方案', 状态: '已完成', 输出: '补可见状态', 耗时毫秒: 4200 }
    ], 45_000)
    造单('demo_pass_1', '补齐失败重试的可见状态', '让任务失败时界面能直接看到哪一步断了，而不是只留一条摘要', 'demo_run_1')
    悬赏模块.审批悬赏('demo_pass_1', true)

    造运行('demo_run_2', [
      { id: '诊断', 状态: '已完成', 输出: '慢诊断', 耗时毫秒: 6000 },
      { id: '方案', 状态: '失败', 输出: '', 耗时毫秒: 2000 }
    ], 130_000)
    造单('demo_pass_2', '给悬赏详情补上耗时与失败原因', '在悬赏卡上显示每一步的耗时，失败步展开原始错误', 'demo_run_2')
    悬赏模块.审批悬赏('demo_pass_2', true)

    造运行('demo_run_3', [
      { id: '诊断', 状态: '已完成', 输出: '结论笼统', 耗时毫秒: 1200 }
    ], 30_000)
    造单('demo_reject', '一条会被驳回的单', '这条产物无法验证，演练驳回', 'demo_run_3')
    悬赏模块.审批悬赏('demo_reject', false, '产物没有点名具体文件')

    仓.插入悬赏({
      id: 'demo_bounty',
      标题: '补齐失败重试的可见状态',
      目标: '让任务失败时界面能直接看到哪一步断了，而不是只留一条摘要',
      验收标准: '步骤时间线里失败步标红，并能展开看到原始错误',
      赏格: 3,
      赏格依据: '派单预估：图 2 个节点，基础 1 = 3；通过验收后按真实运行复核',
      来源: '自检派单'
    })
    仓.更新悬赏('demo_bounty', {
      状态: '待验收',
      产物:
        '方案：\n1. 主进程 智能体/账本.ts 里把失败步的错误原文一并写入节点结果，不要只留摘要；\n' +
        '2. 渲染层时间线按 状态=失败 渲染红点，点开后展开 错误 字段；\n' +
        '3. 验证：故意让一个工具节点调用不存在的工具，确认时间线出现红点且能展开错误原文。'
    })

    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-导航按钮')].find((项) => (项.textContent || '').includes('悬赏'))
      if (按钮) 按钮.click()
      return 1
    })()`)
    await 等(900)
    await 截图('悬赏-列表')
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').includes('修为台账'))
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(400)
    console.log(
      '修为检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 境界 = (document.querySelector('.x-境界') || {}).textContent || ''
          const 数 = (document.querySelector('.x-修为数') || {}).textContent || ''
          const 行们 = [...document.querySelectorAll('.x-台账行')].map((项) => 项.textContent.replace(/\\s+/g, ' ').trim())
          return 境界 + ' · ' + 数 + ' · 台账 ' + JSON.stringify(行们)
        })()`))
    )
    await 截图('悬赏-修为')

    // 先把回放验证用的图建好，画布打开时才能从列表里选中它
    await 窗.webContents.executeJavaScript(`window.编排.定义.保存({
      id: '回放验证',
      名称: '回放验证',
      说明: '两个独立的慢工具节点，用来验证并行与回放',
      节点: [
        { id: '慢甲', 名称: '慢甲', 类型: '工具', 依赖: [], 工具: 'fetch_url', 参数: '{"url":"https://httpbin.org/delay/2","maxChars":2000}' },
        { id: '慢乙', 名称: '慢乙', 类型: '工具', 依赖: [], 工具: 'fetch_url', 参数: '{"url":"https://httpbin.org/delay/2","maxChars":2000}' }
      ]
    }).then(() => 1)`)
    await 等(300)

    // 画布：打开 → 选中第二个节点看检查器 → 截图
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').includes('编排画布'))
      if (按钮) 按钮.click()
      return 按钮 ? 1 : 0
    })()`)
    await 等(900)
    // 画布默认选「最近更新」的那张，先切回自检闭环，后续检查都针对它
    await 窗.webContents.executeJavaScript(`(() => {
      const 选择 = document.querySelector('.x-画布头 select')
      if (!选择) return 0
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
      原型.set.call(选择, '自检闭环')
      选择.dispatchEvent(new Event('change', { bubbles: true }))
      return 1
    })()`)
    await 等(700)
    console.log('工具清单：' + (await 窗.webContents.executeJavaScript('window.编排.工具清单().then((项) => 项.map((x) => x.名称).join(","))')))
    const 节点数 = await 窗.webContents.executeJavaScript(`(() => {
      const 节点们 = [...document.querySelectorAll('.x-节点')]
      if (节点们.length > 1) 节点们[1].click()
      return 节点们.length
    })()`)
    console.log('画布节点数：' + 节点数)
    await 等(500)
    await 截图('编排画布')

    // 画布交互：加节点 → Ctrl+Z 撤销 → 改 id 看引用联动
    const 加前 = await 窗.webContents.executeJavaScript(`document.querySelectorAll('.x-节点').length`)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').includes('加节点'))
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(300)
    const 加后 = await 窗.webContents.executeJavaScript(`document.querySelectorAll('.x-节点').length`)
    await 窗.webContents.executeJavaScript(
      `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))`
    )
    await 等(300)
    const 撤后 = await 窗.webContents.executeJavaScript(`document.querySelectorAll('.x-节点').length`)
    console.log(`撤销检查：${加前} → 加节点 ${加后} → Ctrl+Z ${撤后}`)

    const 联动 = await 窗.webContents.executeJavaScript(`(async () => {
      const 节点们 = [...document.querySelectorAll('.x-节点')]
      const 诊断 = 节点们.find((项) => (项.textContent || '').includes('诊断'))
      诊断 && 诊断.click()
      await new Promise((r) => setTimeout(r, 150))
      const id框 = [...document.querySelectorAll('.x-画布右 input')][1]
      if (!id框) return '找不到 id 输入'
      const 旧id = id框.value
      const 新id = '诊断_' + Date.now().toString(36).slice(-4)
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      原型.set.call(id框, 新id)
      id框.dispatchEvent(new Event('input', { bubbles: true }))
      id框.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await new Promise((r) => setTimeout(r, 200))
      const 保存钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').trim() === '保存')
      保存钮 && 保存钮.click()
      await new Promise((r) => setTimeout(r, 600))
      const 定义 = await window.编排.定义.列表()
      const 自检 = 定义.find((项) => 项.id === '自检闭环')
      const 方案 = 自检.节点.find((项) => 项.名称 === '出方案')
      return '旧=' + 旧id + ' 新=' + 新id + ' 依赖=' + JSON.stringify(方案.依赖) +
        ' 旧引用=' + 方案.提示词.includes('{{' + 旧id + '}}') + ' 新引用=' + 方案.提示词.includes('{{' + 新id + '}}')
    })()`)
    console.log('引用联动：' + 联动)
    await 截图('编排画布')

    // 版本历史：保存过一次改动后，应能列出快照
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').includes('版本历史'))
      if (按钮) 按钮.click()
      return 按钮 ? 1 : 0
    })()`)
    await 等(600)
    console.log(
      '版本检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 项 = [...document.querySelectorAll('.x-版本项')]
          return 项.length + ' 份' + (项[0] ? '，最新 ' + (项[0].textContent || '').trim() : '')
        })()`))
    )
    await 截图('编排画布-版本')
    const 回滚检查 = await 窗.webContents.executeJavaScript(`(async () => {
      const 项 = document.querySelector('.x-版本项')
      if (!项) return '没有可点的版本'
      项.click()
      await new Promise((r) => setTimeout(r, 900))
      const 定义 = await window.编排.定义.列表()
      const 自检 = 定义.find((项) => 项.id === '自检闭环')
      return 自检 ? '回滚后节点=' + 自检.节点.map((n) => n.id).join(',') : '定义不见了'
    })()`)
    console.log('回滚检查：' + 回滚检查)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').trim() === '收起')
      if (按钮) 按钮.click()
      return 1
    })()`)
    await 等(200)

    // 运行一次（模型未配置会失败，但可验证状态机与染色）
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => (项.textContent || '').trim() === '运行')
      if (按钮) 按钮.click()
      return 1
    })()`)
    await 等(8000)
    console.log(
      '运行状态：' +
        (await 窗.webContents.executeJavaScript(
          'window.编排.运行.列表(1).then((项) => (项[0] ? 项[0].id + " " + 项[0].状态 + " 节点=" + Object.values(项[0].节点结果).map((n) => n.id + ":" + n.状态).join("/") : "无"))'
        ))
    )
    await 截图('编排画布-运行后')

    // 回放：造一张两个慢工具节点的图，跑一次，把进度拖到中段看节点是否停在「运行中」
    const 回放跑 = await 窗.webContents.executeJavaScript(`(async () => {
      const 运行 = await window.编排.运行.启动('回放验证', '手动', '')
      const 项 = Object.values(运行.节点结果)
      return 运行.id + '|' + 运行.状态 + '|' + 项.map((n) => n.id + ':' + n.状态 + ':' + (n.开始于 ? (n.开始于 - 运行.开始时间) + '-' + (n.结束于 ? n.结束于 - 运行.开始时间 : '?') : '无时间戳')).join(',')
    })()`)
    console.log('回放用运行：' + 回放跑)

    const 回放id = 回放跑.split('|')[0]
    await 窗.webContents.executeJavaScript(`(() => {
      const 选择 = document.querySelector('.x-画布头 select')
      if (!选择) return 0
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
      原型.set.call(选择, '回放验证')
      选择.dispatchEvent(new Event('change', { bubbles: true }))
      return 1
    })()`)
    await 等(700)
    const 回放结果 = await 窗.webContents.executeJavaScript(`(() => {
      const 选 = document.querySelector('.x-回放选')
      if (!选) return '找不到回放选择'
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
      原型.set.call(选, ${JSON.stringify(回放id)})
      选.dispatchEvent(new Event('change', { bubbles: true }))
      return 1
    })()`)
    await 等(400)
    await 窗.webContents.executeJavaScript(`(() => {
      const 滑 = document.querySelector('.x-回放滑')
      if (!滑) return 0
      const 原型 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      原型.set.call(滑, '1200')
      滑.dispatchEvent(new Event('input', { bubbles: true }))
      return 1
    })()`)
    await 等(400)
    console.log(
      '回放检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 秒 = document.querySelector('.x-回放秒')
          const 态 = [...document.querySelectorAll('.x-节点')].map((项) => (项.querySelector('.x-节点号') || {}).textContent + '=' + (项.querySelector('.x-节点态') || {}).textContent)
          return (秒 ? 秒.textContent : '无秒数') + ' ' + 态.join(' ')
        })()`))
    )
    await 截图('编排画布-回放')

    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-导航按钮')].find((项) => (项.textContent || '').trim() === '设置')
      if (按钮) 按钮.click()
      return 1
    })()`)
    await 等(600)
    await 截图('设置-抽屉')

    // MCP 工具卡：界面注入一张真实工具名与返回值的卡（执行链由 test-mcp-tools.js 24/24 验证）
    await 窗.webContents.executeJavaScript(`(() => {
      const 关 = document.querySelector('.x-抽屉标题 .x-按钮')
      关 && 关.click()
      return 1
    })()`)
    await 等(300)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.x-导航按钮')].find((项) => (项.textContent || '').trim() === '对话')
      按钮 && 按钮.click()
      return 1
    })()`)
    await 等(500)
    事件总.广播('聊天:事件', {
      type: '工具开始',
      conversationId: 会id,
      callId: '演示_mcp_1',
      tool: 'probe__add',
      args: '{"a":40,"b":2}'
    })
    await 等(300)
    事件总.广播('聊天:事件', {
      type: '工具结束',
      conversationId: 会id,
      callId: '演示_mcp_1',
      tool: 'probe__add',
      ok: true,
      result: '✅ 42'
    })
    await 等(400)
    console.log(
      'MCP 工具卡检查：' +
        (await 窗.webContents.executeJavaScript(`(() => {
          const 卡 = [...document.querySelectorAll('.x-工具卡')].map((项) => 项.textContent.replace(/\\s+/g, ' ').trim())
          return JSON.stringify(卡.slice(-2))
        })()`))
    )
    await 窗.webContents.executeJavaScript(`(() => {
      const 头们 = [...document.querySelectorAll('.x-工具卡头')]
      const 末 = 头们[头们.length - 1]
      末 && 末.click()
      return 1
    })()`)
    await 等(300)
    await 截图('对话-MCP工具')
  } catch (错误) {
    console.log('巡检出错：' + (错误 && 错误.message ? 错误.message : String(错误)))
  }
  try {
    if (巡检常驻进程号 > 0) process.kill(巡检常驻进程号)
  } catch {
    // 已退出时忽略
  }
  try {
    if (停定时调度) 停定时调度()
  } catch {
    // 已停止时忽略
  }
  try {
    // 巡检拉起的 MCP 子进程要显式收掉，否则退出会挂住
    await require(path.join(根, 'dist-main', '主进程', '推理后端', 'MCP.js')).关闭MCP()
  } catch {
    // 没有连接时忽略
  }
  app.quit()
})








