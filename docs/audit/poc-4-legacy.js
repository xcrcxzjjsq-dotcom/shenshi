/**
 * 阶段 4 遗留 A4/A5/A6/A7 验收（离屏真实渲染 + 真实鼠标输入序列）。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-4-legacy.js
 * A4 窄屏 900px：停靠区改全宽后与聊天区的挤压关系、是否横向溢出
 * A5 拖拽调宽：用 sendInputEvent 发真实 mouseDown/mouseMove/mouseUp，而不是 DOM 伪事件
 * A6 改动面板 2.5s 轮询的两个 IPC 函数真实耗时（各 20 次）
 * A7 同一步多工具（并行）在运行树里的渲染
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui4-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui4-legacy-data')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

let 通过 = 0
let 失败 = 0
const 断言 = (名, 条件, 详情) => {
  if (条件) {
    通过 += 1
    console.log('[PASS] ' + 名)
  } else {
    失败 += 1
    console.log('[FAIL] ' + 名 + (详情 ? ' — ' + 详情 : ''))
  }
}

/** 72% 取整误差：主区宽度里可能还有 1px 边界 */
const 主区宽容差 = (宽) => Math.max(3, Math.round(宽 * 0.02))

if (!fs.existsSync(输出)) fs.mkdirSync(输出, { recursive: true })
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
const 真实数据 = path.join(process.env.APPDATA || '', 'xiaom-desktop', '数据')
if (fs.existsSync(真实数据)) fs.cpSync(真实数据, path.join(临时, '数据'), { recursive: true })
process.env.XM_DATA_ROOT = 临时

app.whenReady().then(async () => {
  try {
    const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
    注册IPC()
    const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
    const 任务仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '任务仓库.js'))
    const 账本 = require(path.join(根, 'dist-main', '主进程', '智能体', '账本.js'))

    // A7：给最近 3 个会话各造一个「同一步三个工具并行」的任务
    const 会话们 = (会话仓库.列出会话() || []).slice(0, 3)
    for (const 会话 of 会话们) {
      const 任务 = 任务仓库.开始任务({ conversationId: 会话.id, goal: '阶段 4 并发运行树演示' })
      任务仓库.更新任务计划(任务.id, [{ 步骤: '并发读取三处', 状态: 'completed' }])
      账本.追加智能体事件(任务.id, 'run_started', { conversationId: 会话.id })
      const 工具们 = [
        ['p-a', 'read_file', '读取 a.ts'],
        ['p-b', 'search_files', '搜索关键词'],
        ['p-c', 'read_file', '读取 c.ts']
      ]
      for (const [callId, tool, 结果] of 工具们) {
        账本.追加智能体事件(任务.id, 'step_started', { step: 0, kind: 'tool', callId, tool })
        账本.追加智能体事件(任务.id, 'tool_call', { step: 0, callId, tool, 幂等键: 'k-' + callId, 副作用: false })
        账本.追加智能体事件(任务.id, 'tool_result', { step: 0, callId, tool, ok: true, result: 结果, 幂等键: 'k-' + callId, 副作用: false })
      }
      账本.追加智能体事件(任务.id, 'run_finished', { 状态: '成功' })
    }
    console.log('[并发演示] 会话数 ' + 会话们.length)

    // A6：改动面板每 2.5 秒调的两个 IPC 的真实开销（同一数据根、同一设置）
    const 工作区 = require(path.join(根, 'dist-main', '主进程', '编码', '工作区.js'))
    const 编码工具 = require(path.join(根, 'dist-main', '主进程', '工具', '编码工具.js'))
    const 计时 = (函数) => {
      const 样本 = []
      for (let i = 0; i < 20; i += 1) {
        const 起 = process.hrtime.bigint()
        try {
          函数()
        } catch (错误) {
          样本.push(-1)
          continue
        }
        const 止 = process.hrtime.bigint()
        样本.push(Number(止 - 起) / 1e6)
      }
      const 有效 = 样本.filter((项) => 项 >= 0).sort((甲, 乙) => 甲 - 乙)
      return { 中位: 有效.length ? Math.round(有效[Math.floor(有效.length / 2)] * 10) / 10 : -1, 最大: 有效.length ? Math.round(有效[有效.length - 1] * 10) / 10 : -1, 有效: 有效.length }
    }
    const 概览耗时 = 计时(() => 工作区.读取编码概览())
    const 变更耗时 = 计时(() => 编码工具.读取最近编码批量变更())
    console.log('[A6 轮询开销] 编码:概览 ' + JSON.stringify(概览耗时) + ' / 编码:最近变更 ' + JSON.stringify(变更耗时))
    // 每轮 2 次调用，5 分钟 ≈ 240 次
    const 单轮 = Math.max(0, 概览耗时.中位) + Math.max(0, 变更耗时.中位)
    断言('单轮轮询中位耗时 < 60ms（240 轮 < 15s）', 单轮 < 60, `单轮 ${单轮.toFixed(1)}ms`)
    断言('两个 IPC 都真实返回（无异常样本）', 概览耗时.有效 === 20 && 变更耗时.有效 === 20, `${概览耗时.有效}/${变更耗时.有效}`)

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
    await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
    await 等(4500)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (按钮) 按钮.click()
      return true
    })()`)
    await 窗.webContents.executeJavaScript(`(() => {
      window.localStorage.removeItem('神识:停靠面板')
      window.localStorage.setItem('神识:停靠宽', '340')
      return true
    })()`)
    await 窗.reload()
    await 等(4200)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (按钮) 按钮.click()
      return true
    })()`)
    await 等(1000)

    // 打开两个停靠面板（运行树 + 改动），同列堆叠
    const 点击2 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮们 = [...document.querySelectorAll('.停靠入口按钮')]
      const a = 按钮们.find((项) => 项.textContent.includes('运行树'))
      const b = 按钮们.find((项) => 项.textContent.includes('改动'))
      if (a) a.click()
      if (b) b.click()
      return (a ? '运行树' : '无') + '/' + (b ? '改动' : '无')
    })()`)
    console.log('[打开面板] ' + 点击2)
    await 等(2200)

    const 初始 = await 窗.webContents.executeJavaScript(`(() => {
      const 停靠 = document.querySelector('.右侧停靠区')
      const 中列 = document.querySelector('.工作室中列')
      const 主区 = document.querySelector('.主区')
      const 段 = [...document.querySelectorAll('.停靠段')]
      const 手柄 = document.querySelector('.停靠拖拽手柄')
      const r = 手柄 ? 手柄.getBoundingClientRect() : null
      return {
        停靠宽: 停靠 ? Math.round(停靠.getBoundingClientRect().width) : 0,
        中列宽: 中列 ? Math.round(中列.getBoundingClientRect().width) : 0,
        主区宽: 主区 ? Math.round(主区.getBoundingClientRect().width) : 0,
        段数: 段.length,
        段高: 段.map((项) => Math.round(项.getBoundingClientRect().height)),
        手柄x: r ? r.left + r.width / 2 : -1,
        手柄y: r ? r.top + 40 : -1
      }
    })()`)
    console.log('[初始] ' + JSON.stringify(初始))
    断言('两个停靠面板同列堆叠', 初始.段数 === 2, `${初始.段数}`)

    // A5：真实鼠标拖动（不是 DOM dispatchEvent）
    const 起x = Math.round(初始.手柄x)
    const 起y = Math.round(初始.手柄y)
    窗.webContents.sendInputEvent({ type: 'mouseDown', x: 起x, y: 起y, button: 'left', clickCount: 1 })
    await 等(120)
    for (const 距 of [30, 60, 90, 120]) {
      窗.webContents.sendInputEvent({ type: 'mouseMove', x: 起x - 距, y: 起y, button: 'left' })
      await 等(60)
    }
    窗.webContents.sendInputEvent({ type: 'mouseUp', x: 起x - 120, y: 起y, button: 'left', clickCount: 1 })
    await 等(600)

    const 拖后 = await 窗.webContents.executeJavaScript(`(() => {
      const 停靠 = document.querySelector('.右侧停靠区')
      return {
        停靠宽: 停靠 ? Math.round(停靠.getBoundingClientRect().width) : 0,
        记忆宽: window.localStorage.getItem('神识:停靠宽'),
        光标: document.body.style.cursor
      }
    })()`)
    console.log('[拖拽后] ' + JSON.stringify(拖后))
    断言('真实拖拽把停靠区拉宽约 120px', Math.abs(拖后.停靠宽 - 460) <= 6, `${拖后.停靠宽}`)
    断言('拖拽宽度已写入 localStorage', String(拖后.记忆宽) === String(拖后.停靠宽), `${拖后.记忆宽}`)
    断言('拖拽结束光标已复原', !拖后.光标 || 拖后.光标 === '')

    const 图1 = await 窗.webContents.capturePage()
    fs.writeFileSync(path.join(输出, '遗留-拖拽后.png'), 图1.toPNG())

    // A7：刷新后运行树应渲染「同一步三个工具」的三条分支
    await 窗.reload()
    await 等(4200)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (按钮) 按钮.click()
      return true
    })()`)
    await 等(1500)
    // 面板会被 localStorage 恢复；如果运行树已在列里，再点一次会把它收起，所以先看标题
    const 面板现状 = await 窗.webContents.executeJavaScript(`(() => [...document.querySelectorAll('.停靠标题')].map((项) => 项.textContent))()`)
    console.log('[刷新后面板] ' + JSON.stringify(面板现状))
    if (!面板现状.includes('运行树')) {
      await 窗.webContents.executeJavaScript(`(() => {
        const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('运行树'))
        if (按钮) 按钮.click()
        return true
      })()`)
      await 等(2600)
    }
    await 窗.webContents.executeJavaScript(`(() => {
      const 刷新 = document.querySelector('.运行树刷新')
      if (刷新) 刷新.click()
      return true
    })()`)
    await 等(1200)

    const 并发 = await 窗.webContents.executeJavaScript(`(() => {
      const 树 = document.querySelector('.运行树')
      const 文本 = 树 ? 树.textContent : ''
      const 节点们 = [...document.querySelectorAll('.运行树节点, .运行树 .节点, .运行树 li')]
      return {
        有运行树: Boolean(树),
        文本: 文本.slice(0, 200),
        含read_file: 文本.includes('read_file'),
        含search_files: 文本.includes('search_files'),
        三工具都在: 文本.includes('read_file') && 文本.includes('search_files'),
        节点数: 节点们.length,
        成功状态数: [...document.querySelectorAll('.运行树状态.成功')].length,
        摘要圆点: [...document.querySelectorAll('.运行树圆点.成功')].length
      }
    })()`)
    console.log('[A7 并发] ' + JSON.stringify(并发))
    断言('运行树渲染出并发工具分支', 并发.含read_file && 并发.含search_files)
    断言('三条并行分支各自标成功', 并发.成功状态数 >= 4, `${并发.成功状态数}`)

    const 图2 = await 窗.webContents.capturePage()
    fs.writeFileSync(path.join(输出, '遗留-并发运行树.png'), 图2.toPNG())

    // A4：窄屏 900px，停靠区改全宽后的挤压与溢出
    窗.setSize(900, 800)
    await 等(1200)
    const 窄 = await 窗.webContents.executeJavaScript(`(() => {
      const 停靠 = document.querySelector('.右侧停靠区')
      const 中列 = document.querySelector('.工作室中列')
      const 主区 = document.querySelector('.主区')
      const 页 = document.documentElement
      const 滚动 = document.querySelector('.工作室滚动, .对话滚动, .中列滚动')
      return {
        停靠宽: 停靠 ? Math.round(停靠.getBoundingClientRect().width) : 0,
        停靠可见: 停靠 ? 停靠.getBoundingClientRect().width > 0 : false,
        中列宽: 中列 ? Math.round(中列.getBoundingClientRect().width) : 0,
        主区宽: 主区 ? Math.round(主区.getBoundingClientRect().width) : 0,
        页宽: 页.clientWidth,
        横向溢出: 页.scrollWidth - 页.clientWidth,
        外层有横向滚动: 滚动 ? 滚动.scrollWidth > 滚动.clientWidth + 1 : false
      }
    })()`)
    console.log('[A4 窄屏] ' + JSON.stringify(窄))
    断言('窄屏停靠区约占主区 72%', Math.abs(窄.停靠宽 - 窄.主区宽 * 0.72) <= 主区宽容差(窄.主区宽), `停靠 ${窄.停靠宽} / 主区 ${窄.主区宽}`)
    断言('窄屏聊天区仍保留可见宽度', 窄.中列宽 >= Math.round(窄.主区宽 * 0.24), `${窄.中列宽}`)
    断言('窄屏无页面级横向溢出', 窄.横向溢出 <= 1, `${窄.横向溢出}`)

    const 图3 = await 窗.webContents.capturePage()
    fs.writeFileSync(path.join(输出, '遗留-窄屏900.png'), 图3.toPNG())

    console.log('截图：' + path.join(输出, '遗留-拖拽后.png'))
    console.log('截图：' + path.join(输出, '遗留-并发运行树.png'))
    console.log('截图：' + path.join(输出, '遗留-窄屏900.png'))
    console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
    try {
      fs.rmSync(临时, { recursive: true, force: true })
    } catch {}
    app.exit(失败 === 0 ? 0 : 1)
  } catch (错误) {
    console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    console.log(`\n合计 ${通过 + 失败} 项，通过 ${通过}，失败 ${失败}`)
    app.exit(2)
  }
})
