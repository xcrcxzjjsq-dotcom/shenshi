/**
 * 阶段 4 验收：离屏渲染真实界面并截图（不占用用户桌面、不弹窗）。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-4-ui-shot.js
 * 做法：临时数据根复制真实库 → 注册全部 IPC → 离屏 BrowserWindow 加载 dist-renderer →
 *      截图默认布局 → 程序点击「运行树」→ 截图停靠后的布局 → 输出可核验的 DOM 尺寸。
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui4-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui4-data')

const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))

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

    // 给最近的几个真实会话各造一条运行记录，保证无论应用默认打开哪个会话，运行树都有内容
    const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
    const 仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '任务仓库.js'))
    const 账本 = require(path.join(根, 'dist-main', '主进程', '智能体', '账本.js'))
    const 会话们 = (会话仓库.列出会话() || []).slice(0, 5)
    console.log('[演示会话] ' + 会话们.length)
    for (const 会话 of 会话们) {
      const 任务 = 仓库.开始任务({ conversationId: 会话.id, goal: '阶段 4 运行树演示' })
      仓库.更新任务计划(任务.id, [
        { 步骤: '读取文件', 状态: 'completed' },
        { 步骤: '写回结果', 状态: 'in_progress' }
      ])
      账本.追加智能体事件(任务.id, 'run_started', { conversationId: 会话.id })
      账本.追加智能体事件(任务.id, 'plan_updated', { 计划: [{ 步骤: '读取文件', 状态: 'completed' }] })
      账本.追加智能体事件(任务.id, 'step_started', { step: 0, kind: 'tool', callId: 'demo-read', tool: 'read_file' })
      账本.追加智能体事件(任务.id, 'tool_call', { step: 0, callId: 'demo-read', tool: 'read_file', 幂等键: 'demo-k1', 副作用: false })
      账本.追加智能体事件(任务.id, 'tool_result', { step: 0, callId: 'demo-read', tool: 'read_file', ok: true, result: '读取到 12KB 文本' })
      账本.追加智能体事件(任务.id, 'step_started', { step: 1, kind: 'tool', callId: 'demo-write', tool: 'write_file' })
      账本.追加智能体事件(任务.id, 'tool_call', { step: 1, callId: 'demo-write', tool: 'write_file', 幂等键: 'demo-k2', 副作用: true })
      账本.追加智能体事件(任务.id, 'tool_result', { step: 1, callId: 'demo-write', tool: 'write_file', ok: true, result: '已写入结果.md', 副作用已确认: true })
      账本.追加智能体事件(任务.id, 'run_finished', { 状态: '成功' })
      console.log('  任务 ' + 任务.id.slice(0, 8) + ' → 会话 ' + (会话.标题 || 会话.id.slice(0, 8)))
    }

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
    await 等(5000)

    // 首次在该数据根打开会弹首启引导；截图前先跳过，避免遮住工作室布局
    const 跳过引导 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (!按钮) return '没有引导'
      按钮.click()
      return '已跳过引导'
    })()`)
    console.log('[引导] ' + 跳过引导)
    // 清掉上次遗留的停靠记忆，保证「默认布局」真的没有停靠区
    await 窗.webContents.executeJavaScript(`(() => {
      window.localStorage.removeItem('神识:停靠面板')
      window.localStorage.setItem('神识:停靠宽', '340')
      return true
    })()`)
    await 窗.reload()
    await 等(4500)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (按钮) 按钮.click()
      return true
    })()`)
    await 等(1200)

    const 图1 = await 窗.webContents.capturePage()
    const 路径1 = path.join(输出, '布局-默认.png')
    fs.writeFileSync(路径1, 图1.toPNG())

    const 默认信息 = await 窗.webContents.executeJavaScript(`(() => {
      const 中列 = document.querySelector('.工作室中列')
      const 入口 = document.querySelector('.标签条停靠入口')
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].map((项) => 项.textContent)
      const 停靠 = document.querySelector('.右侧停靠区')
      const 主区 = document.querySelector('.主区')
      const 首启 = document.querySelector('.首启引导')
      return {
        有工作室中列: Boolean(中列),
        有停靠入口: Boolean(入口),
        入口按钮: 按钮,
        默认无停靠区: !停靠,
        主区宽: 主区 ? Math.round(主区.getBoundingClientRect().width) : 0,
        中列宽: 中列 ? Math.round(中列.getBoundingClientRect().width) : 0,
        首启引导可见: Boolean(首启)
      }
    })()`)
    console.log('[默认布局] ' + JSON.stringify(默认信息))

    const 点击 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('运行树'))
      if (!按钮) return '未找到运行树按钮'
      按钮.click()
      return '已点击运行树'
    })()`)
    console.log('[点击] ' + 点击)
    await 等(2500)

    const 图2 = await 窗.webContents.capturePage()
    const 路径2 = path.join(输出, '布局-运行树.png')
    fs.writeFileSync(路径2, 图2.toPNG())

    const 打开信息 = await 窗.webContents.executeJavaScript(`(() => {
      const 停靠 = document.querySelector('.右侧停靠区')
      const 树 = document.querySelector('.运行树')
      const 空态 = document.querySelector('.运行树空态')
      const 中列 = document.querySelector('.工作室中列')
      const 标题 = document.querySelector('.停靠标题')
      return {
        有停靠区: Boolean(停靠),
        停靠宽: 停靠 ? Math.round(停靠.getBoundingClientRect().width) : 0,
        中列宽: 中列 ? Math.round(中列.getBoundingClientRect().width) : 0,
        面板标题: 标题 ? 标题.textContent : '',
        有运行树: Boolean(树),
        运行树文本: (树 ? 树.textContent : (空态 ? 空态.textContent : '')).slice(0, 160),
        含工具节点: 树 ? [...树.textContent].length > 0 && (树.textContent.includes('read_file') || 树.textContent.includes('write_file')) : false,
        有拖拽手柄: Boolean(document.querySelector('.停靠拖拽手柄'))
      }
    })()`)
    console.log('[运行树布局] ' + JSON.stringify(打开信息))

    // 切到「改动」面板：权限确认条 + 逐文件差异
    const 切改动 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('改动'))
      if (!按钮) return '未找到改动按钮'
      按钮.click()
      return '已点击改动'
    })()`)
    await 等(2200)
    const 图3 = await 窗.webContents.capturePage()
    const 路径3 = path.join(输出, '布局-改动.png')
    fs.writeFileSync(路径3, 图3.toPNG())
    const 改动信息 = await 窗.webContents.executeJavaScript(`(() => {
      const 面板 = document.querySelector('.改动面板')
      const 条 = document.querySelector('.改动确认条')
      const 标题 = document.querySelector('.停靠标题')
      return {
        有改动面板: Boolean(面板),
        有确认条: Boolean(条),
        确认条文本: 条 ? 条.textContent.slice(0, 120) : '',
        面板标题: 标题 ? 标题.textContent : '',
        面板文本: 面板 ? 面板.textContent.slice(0, 160) : ''
      }
    })()`)
    console.log('[改动布局] ' + JSON.stringify(改动信息))

    // 关闭停靠区，验证回收：同列可能有两个面板，逐个关闭后整列移除
    const 关闭 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = document.querySelector('.停靠关闭')
      if (!按钮) return '未找到关闭按钮'
      按钮.click()
      return '已关闭一个'
    })()`)
    await 等(800)
    await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = document.querySelector('.停靠关闭')
      if (按钮) 按钮.click()
      return true
    })()`)
    await 等(800)
    const 关闭信息 = await 窗.webContents.executeJavaScript(`(() => ({
      停靠区已移除: !document.querySelector('.右侧停靠区')
    }))()`)
    console.log('[关闭] ' + 关闭 + ' → ' + JSON.stringify(关闭信息))

    console.log('截图1：' + 路径1)
    console.log('截图2：' + 路径2)
    console.log('截图3：' + 路径3)
    app.exit(0)
  } catch (错误) {
    console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(2)
  }
})
