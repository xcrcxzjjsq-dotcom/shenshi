/**
 * B1 适配器真实沙箱测试：Codex适配器 在 XiaoM.Engine AppContainer 里起 codex，
 * 经神识网关 /v1/responses 接本地 qwen3.5-9b，事件映射进内核账本。
 * 运行：electron.exe poc-b1-adapter.js  （cwd=源码根；网关 harness 需先在 8099 常驻）
 * env：XIAOM_CODEX_BIN 指向 codex.exe；XIAOM_B1_ADAPTER_ROOT 临时根（可选）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const 根 = process.env.XIAOM_B1_ADAPTER_ROOT || path.join(os.tmpdir(), 'xiaom-b1-adapter-' + Date.now())
const 数据根 = path.join(根, 'data')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
if (!process.env.XIAOM_CODEX_BIN) {
  process.env.XIAOM_CODEX_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
}
const 日志 = (...a) => console.log('[adapter]', ...a)

app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件, 读取智能体事件, 读取智能体权限 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { Codex适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/Codex适配器.js'))
    初始化数据库()
    const runId = 'b1-adapter-' + Date.now()
    适配器 = new Codex适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    日志('工作区=' + 工作区)
    const 会话 = await 适配器.启动({
      runId,
      conversationId: 'b1-conv',
      工作区,
      设置,
      网关地址: 'http://127.0.0.1:8099/v1',
      模型: 'qwen3.5-9b-Q4_K_M',
      预算: { maxSteps: 20, maxTokens: 200000, maxMs: 180000 },
      隔离模式: process.env.XIAOM_B1_ISOLATION || 'restricted',
      记事件: (type, payload) => { try { 追加智能体事件(runId, type, payload) } catch (e) { 日志('记事件失败 ' + e.message) } },
      确认处理: async () => true,
      增量: () => {}
    })
    日志('会话信息=' + JSON.stringify(会话))
    const 结果 = await 适配器.回合('在当前目录创建文件 hello.txt，内容写 SHENSHI_B1，然后只回复"完成"两个字。')
    日志('回合结果=' + JSON.stringify(结果))
    await 适配器.停止()

    const 事件 = 读取智能体事件(runId, 400)
    const 权限 = 读取智能体权限(runId, 200)
    日志('事件类型序列=' + 事件.map(e => e.type).join(','))
    日志('事件数=' + 事件.length + ' 权限记录数=' + 权限.length)
    for (const e of 事件) {
      if (['run_started', 'tool_call', 'tool_result', 'checkpoint', 'run_finished', 'error'].includes(e.type)) {
        日志('  [' + e.type + '] ' + JSON.stringify(e.payload).slice(0, 400))
      }
    }
    for (const p of 权限) 日志('  [权限] ' + JSON.stringify({ action: p.action, decision: p.decision, sandbox: p.sandbox }).slice(0, 400))
    日志('工作区文件=' + JSON.stringify(fs.readdirSync(工作区)))
    const hello = path.join(工作区, 'hello.txt')
    if (fs.existsSync(hello)) 日志('hello.txt=' + fs.readFileSync(hello, 'utf8'))
    const 沙箱事实 = 权限.some(p => p.sandbox && p.sandbox.AppContainer === 'XiaoM.Engine')
    日志('B1_RESULT=' + JSON.stringify({
      会话建立: !!会话.线程id,
      进程号: 会话.进程号,
      AppContainer: 会话.AppContainer,
      回合状态: 结果.状态,
      文件创建: fs.existsSync(hello),
      内核事件数: 事件.length,
      沙箱事实落账: 沙箱事实
    }))
    关闭数据库()
    app.quit()
  } catch (错误) {
    日志('B1_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try { if (适配器) await 适配器.停止() } catch {}
    app.exit(1)
  }
})
