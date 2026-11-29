/**
 * 阶段 4 清单验收：一次改动同屏看到 diff + 运行树 + 失败测试回灌。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\poc-4-workshop-shot.js
 *
 * 全部走真实链路：
 * 1. 临时数据根复制真实库，另建一个临时编码工作区（不碰源码目录）
 * 2. 真实调用 coding_patch_many 的底层实现，写入一处替换 → 产生真实批量变更集与差异
 * 3. 真实写任务账本事件，其中一步 run_command 失败（模拟失败测试回灌）
 * 4. 离屏窗口点开「运行树」+「改动」，截图并断言两个面板同屏、diff 与失败节点都在
 */
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 输出 = path.join(os.tmpdir(), 'xiaom-ui4-shots')
const 临时 = path.join(os.tmpdir(), 'xiaom-ui4-data')
const 工作区 = path.join(os.tmpdir(), 'xiaom-ui4-workspace')
const 等 = (毫秒) => new Promise((解决) => setTimeout(解决, 毫秒))
const 断言结果 = []
const 断言 = (名称, 通过, 详情 = '') => {
  断言结果.push({ 名称, 通过, 详情 })
  console.log((通过 ? '  PASS ' : '  FAIL ') + 名称 + (详情 ? '  → ' + 详情 : ''))
}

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

    // ---------- 真实批量改动 ----------
    if (fs.existsSync(工作区)) fs.rmSync(工作区, { recursive: true, force: true })
    fs.mkdirSync(工作区, { recursive: true })
    const 目标 = path.join(工作区, '示例.ts')
    fs.writeFileSync(目标, 'export const 版本 = 1\nexport const 名称 = "神识"\n', 'utf8')
    // A2 测试映射需要真实的同名测试文件（它确实 import 了示例.ts）
    fs.writeFileSync(path.join(工作区, '示例.test.ts'), "import { 版本 } from './示例'\n", 'utf8')
    const 设置仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '设置仓库.js'))
    设置仓库.保存设置({ 编码工作区目录: 工作区 })

    const { 编码多文件补丁工具, 读取最近编码批量变更 } = require(path.join(根, 'dist-main', '主进程', '工具', '编码工具.js'))
    const 补丁结果 = await 编码多文件补丁工具(
      {
        files: [
          {
            path: '示例.ts',
            expectedMtime: fs.statSync(目标).mtimeMs,
            replacements: [{ oldText: '版本 = 1', newText: '版本 = 2' }]
          }
        ]
      },
      { 请求确认: async () => true }
    )
    console.log('[补丁] ok=' + 补丁结果.ok + '  ' + String(补丁结果.content || '').split('\n')[0])
    const 变更集 = 读取最近编码批量变更()
    console.log('[变更集] ' + (变更集 ? 变更集.文件.map((项) => 项.相对路径).join(',') : '空'))
    断言('真实补丁写入成功', Boolean(补丁结果.ok), String(补丁结果.content || '').slice(0, 60))
    断言('产生批量变更集', Boolean(变更集 && 变更集.文件.length === 1), 变更集 ? String(变更集.文件.length) : '0')
    断言('差异含新内容', Boolean(变更集 && 变更集.文件[0].差异.includes('版本 = 2')), 变更集 ? 变更集.文件[0].差异.slice(0, 120) : '')
    const 落盘 = fs.readFileSync(目标, 'utf8')
    断言('文件真实落盘', 落盘.includes('版本 = 2'), 落盘.replace(/\n/g, ' | '))

    // ---------- 真实任务账本：读到失败测试 ----------
    const 会话仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '会话仓库.js'))
    const 仓库 = require(path.join(根, 'dist-main', '主进程', '数据层', '任务仓库.js'))
    const 账本 = require(path.join(根, 'dist-main', '主进程', '智能体', '账本.js'))
    const 会话们 = (会话仓库.列出会话() || []).slice(0, 5)
    for (const 会话 of 会话们) {
      const 任务 = 仓库.开始任务({ conversationId: 会话.id, goal: '改一处代码并跑测试' })
      仓库.更新任务计划(任务.id, [
        { 步骤: '读取文件', 状态: 'completed' },
        { 步骤: '精确修改', 状态: 'completed' },
        { 步骤: '跑测试', 状态: 'failed' }
      ])
      账本.追加智能体事件(任务.id, 'run_started', { conversationId: 会话.id })
      账本.追加智能体事件(任务.id, 'plan_updated', { 计划: [{ 步骤: '读取文件', 状态: 'completed' }, { 步骤: '跑测试', 状态: 'failed' }] })
      账本.追加智能体事件(任务.id, 'step_started', { step: 0, kind: 'tool', callId: 'demo-read', tool: 'read_file' })
      账本.追加智能体事件(任务.id, 'tool_call', { step: 0, callId: 'demo-read', tool: 'read_file', 幂等键: 'k-read', 副作用: false })
      账本.追加智能体事件(任务.id, 'tool_result', { step: 0, callId: 'demo-read', tool: 'read_file', ok: true, result: '读到「示例.ts」共 2 行' })
      账本.追加智能体事件(任务.id, 'step_started', { step: 1, kind: 'tool', callId: 'demo-patch', tool: 'coding_patch_many' })
      账本.追加智能体事件(任务.id, 'tool_call', { step: 1, callId: 'demo-patch', tool: 'coding_patch_many', 幂等键: 'k-patch', 副作用: true })
      账本.追加智能体事件(任务.id, 'tool_result', { step: 1, callId: 'demo-patch', tool: 'coding_patch_many', ok: true, result: '已写入 1 个文件、1 处替换', 副作用已确认: true })
      账本.追加智能体事件(任务.id, 'step_started', { step: 2, kind: 'tool', callId: 'demo-test', tool: 'coding_run' })
      账本.追加智能体事件(任务.id, 'tool_call', { step: 2, callId: 'demo-test', tool: 'coding_run', 幂等键: 'k-test', 副作用: true })
      账本.追加智能体事件(任务.id, 'tool_result', { step: 2, callId: 'demo-test', tool: 'coding_run', ok: false, result: '退出码 1：断言 版本 期望 2 实际 3' })
      账本.追加智能体事件(任务.id, 'run_finished', { 状态: '失败' })
    }

    const 窗 = new BrowserWindow({
      show: false,
      width: 1440,
      height: 900,
      webPreferences: {
        preload: path.join(根, 'dist-main', '主进程', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true
      }
    })
    await 窗.loadFile(path.join(根, 'dist-renderer', 'index.html'))
    await 等(5000)

    const 引导 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('button')].find((项) => 项.textContent && 项.textContent.includes('跳过'))
      if (!按钮) return '没有引导'
      按钮.click()
      return '已跳过引导'
    })()`)
    console.log('[引导] ' + 引导)
    // 停靠面板会记忆到 localStorage，测试前先清掉，避免被上次遗留的「已打开」状态影响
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
    await 等(1000)

    const 打开运行树 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('运行树'))
      if (!按钮) return '缺少运行树入口'
      按钮.click()
      return '已打开运行树'
    })()`)
    console.log('[打开运行树] ' + 打开运行树)
    await 等(1200)

    const 打开改动 = await 窗.webContents.executeJavaScript(`(() => {
      const 按钮 = [...document.querySelectorAll('.停靠入口按钮')].find((项) => 项.textContent.includes('改动'))
      if (!按钮) return '缺少改动入口'
      按钮.click()
      return '已打开改动'
    })()`)
    console.log('[打开改动] ' + 打开改动)
    await 等(2500)

    const 展开文件 = await 窗.webContents.executeJavaScript(`(() => {
      const 项 = document.querySelector('.改动项头')
      if (!项) return '没有改动项'
      项.click()
      return '已展开差异'
    })()`)
    console.log('[展开] ' + 展开文件)
    await 等(600)

    const 图 = await 窗.webContents.capturePage()
    const 截图 = path.join(输出, '工作室-同屏.png')
    fs.writeFileSync(截图, 图.toPNG())

    const 信息 = await 窗.webContents.executeJavaScript(`(() => {
      const 段 = [...document.querySelectorAll('.停靠段')]
      const 标题们 = [...document.querySelectorAll('.停靠标题')].map((项) => 项.textContent)
      const 树 = document.querySelector('.运行树')
      const 面板 = document.querySelector('.改动面板')
      const 条 = document.querySelector('.改动确认条')
      const 中列 = document.querySelector('.工作室中列')
      return {
        停靠段数: 段.length,
        段高度: 段.map((项) => Math.round(项.getBoundingClientRect().height)),
        标题们,
        停靠宽: Math.round((document.querySelector('.右侧停靠区') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width),
        中列宽: 中列 ? Math.round(中列.getBoundingClientRect().width) : 0,
        运行树含失败: 树 ? 树.textContent.includes('失败') : false,
        运行树含测试节点: 树 ? 树.textContent.includes('coding_run') : false,
        改动含文件: 面板 ? 面板.textContent.includes('示例.ts') : false,
        改动含差异: 面板 ? 面板.textContent.includes('版本 = 2') : false,
        相关测试文本: (() => {
          const 块 = document.querySelector('.改动测试')
          return 块 ? 块.textContent.slice(0, 120) : ''
        })(),
        确认条文本: 条 ? 条.textContent.slice(0, 80) : ''
      }
    })()`)
    console.log('[同屏信息] ' + JSON.stringify(信息))

    断言('两个停靠面板同屏', 信息.停靠段数 === 2, String(信息.停靠段数))
    断言('面板标题正确', 信息.标题们.includes('运行树') && 信息.标题们.includes('本次改动'), 信息.标题们.join(','))
    断言('中列让出宽度', 信息.中列宽 > 0 && 信息.中列宽 < 1180, String(信息.中列宽))
    断言('运行树有失败节点', 信息.运行树含失败 === true)
    断言('运行树有测试工具节点', 信息.运行树含测试节点 === true)
    断言('改动面板列出文件', 信息.改动含文件 === true)
    断言('改动面板显示差异', 信息.改动含差异 === true)
    断言('权限确认条列出路径', 信息.确认条文本.includes('示例.ts') || 信息.确认条文本.includes('1 个路径'), 信息.确认条文本)
    断言('改动面板给出相关测试', 信息.相关测试文本.includes('示例.test.ts'), 信息.相关测试文本)

    console.log('截图：' + 截图)
    const 失败数 = 断言结果.filter((项) => !项.通过).length
    console.log('\n合计 ' + 断言结果.length + ' 项，通过 ' + (断言结果.length - 失败数) + '，失败 ' + 失败数)
    app.exit(失败数 === 0 ? 0 : 1)
  } catch (错误) {
    console.log('[FATAL] ' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(2)
  }
})
