/**
 * B2 会话复用 + 中断 真实测试（阶段 2 验收）。
 * ① 同一会话连续 5 轮复用同一进程（PID 证据）
 * ② 中断当前回合（turn/interrupt），进程保留以便续跑；停止后进程树清空（外部 PowerShell 核验）
 * 运行：electron.exe poc-b2-session.js  （cwd=源码根；网关需先在 8099 常驻）
 */
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const 根 = path.join(os.tmpdir(), 'xiaom-b2-' + Date.now())
const 数据根 = path.join(根, 'data')
const 工作区 = path.join(根, 'workspace')
fs.mkdirSync(数据根, { recursive: true })
fs.mkdirSync(工作区, { recursive: true })
process.env.XM_DATA_ROOT = 数据根
app.setPath('userData', path.join(根, 'electron'))
if (!process.env.XIAOM_CODEX_BIN) {
  process.env.XIAOM_CODEX_BIN = 'C:/Users/Administrator/AppData/Local/DoubaoWork/User Data/sandbox_runtime/bases/fa694f517e5995233c80a9a8db5212c2/node/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'
}
const 日志 = (...a) => console.log('[b2]', ...a)

app.whenReady().then(async () => {
  let 适配器 = null
  try {
    const { 初始化数据库, 关闭数据库 } = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    const { 追加智能体事件 } = require(path.join(process.cwd(), 'dist-main/主进程/智能体/账本.js'))
    const { Codex适配器 } = require(path.join(process.cwd(), 'dist-main/主进程/引擎/Codex适配器.js'))
    初始化数据库()
    const runId = 'b2-' + Date.now()
    适配器 = new Codex适配器()
    const 设置 = { 操作询问级别: '全部', 开放爪: { 权限: { 默认操作: '允许' } } }
    let 中断臂 = false
    let 已触发中断 = false
    const 会话 = await 适配器.启动({
      runId, conversationId: 'b2-conv', 工作区, 设置,
      网关地址: 'http://127.0.0.1:8099/v1', 模型: 'qwen3.5-9b-Q4_K_M',
      预算: { maxSteps: 30, maxTokens: 300000, maxMs: 240000 },
      隔离模式: 'restricted',
      记事件: (type, payload) => {
        try { 追加智能体事件(runId, type, payload) } catch {}
        if (type === 'tool_call' && 中断臂 && !已触发中断) {
          已触发中断 = true
          日志('观察到 tool_call，触发中断 command=' + String(payload.command || '').slice(0, 80))
          setTimeout(() => { void 适配器.中断() }, 1500)
        }
      },
      确认处理: async () => true,
      增量: () => {}
    })
    const 初始PID = 会话.进程号
    日志('会话建立 PID=' + 初始PID + ' 线程=' + 会话.线程id)

    // ① 连续 5 轮复用同一进程
    const PID序列 = [初始PID]
    const 文本序列 = []
    for (let n = 1; n <= 5; n++) {
      const r = await 适配器.回合('只回复一个阿拉伯数字 ' + n + '，不要任何其它字符。')
      const pid = 适配器.会话信息()?.进程号 ?? null
      PID序列.push(pid)
      文本序列.push(r.文本.trim())
      日志('第' + n + '轮 状态=' + r.状态 + ' 文本=' + JSON.stringify(r.文本.trim()) + ' PID=' + pid)
    }
    const PID一致 = PID序列.every(p => p === 初始PID && p != null)

    // ② 中断：让模型跑一个长命令，tool_call 时触发 turn/interrupt
    中断臂 = true
    const 中断回合 = await 适配器.回合('执行命令 ping -n 30 127.0.0.1，等命令结束后只回复"完成"。')
    日志('中断回合 状态=' + 中断回合.状态 + ' 工具步数=' + 中断回合.工具步数 + ' 错误=' + (中断回合.错误 || ''))
    const 中断后PID = 适配器.会话信息()?.进程号 ?? null
    const 进程保留 = 中断后PID === 初始PID
    中断臂 = false

    // 续跑：中断后再起一回合，证明进程/线程保留可用
    const 续跑 = await 适配器.回合('只回复一个阿拉伯数字 9，不要任何其它字符。')
    const 续跑PID = 适配器.会话信息()?.进程号 ?? null
    日志('续跑 状态=' + 续跑.状态 + ' 文本=' + JSON.stringify(续跑.文本.trim()) + ' PID=' + 续跑PID)

    await 适配器.停止()
    日志('B2_RESULT=' + JSON.stringify({
      初始PID, PID序列, PID一致,
      五轮文本: 文本序列,
      中断状态: 中断回合.状态,
      中断后进程保留: 进程保留,
      续跑状态: 续跑.状态,
      续跑PID一致: 续跑PID === 初始PID
    }))
    关闭数据库()
    app.quit()
  } catch (错误) {
    日志('B2_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    try { if (适配器) await 适配器.停止() } catch {}
    app.exit(1)
  }
})
